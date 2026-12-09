// Scheduled jobs (Cron Triggers, see wrangler.jsonc):
//   "0 23 * * *"  06:00 Bangkok — database backup to R2 + yesterday's sales summary on LINE
//   "0 2 * * *"   09:00 Bangkok — subscription expiry reminders (shop + platform owner),
//                 LINE win-back and birthday coupons
import { drizzle } from "drizzle-orm/d1";
import { and, desc, eq, gte, isNotNull, lt, ne, sql } from "drizzle-orm";
import * as schema from "../db/schema";
import { translate } from "../shared/i18n";
import { formatMoney } from "../shared/money";
import { bkkIsoDate, bkkStartOfDay, DAY_MS } from "../shared/time";
import type { DB, Env } from "./env";
import { pushLine, sendPlatformLine } from "./lib/line";
import { runMarketing } from "./services/marketing";
import { aiEnabled, salesTips } from "./lib/ai";
import { FREE_PLAN_ID, hasFeature } from "./lib/plans";

export const BACKUP_PREFIX = "backups/";
const KEEP_BACKUP_DAYS = 30;
// sessions are short-lived and would only leak live logins; d1/cf tables belong to the platform
const SKIP_TABLES = new Set(["sessions", "d1_migrations"]);
const PAGE = 1000;

export async function runScheduled(env: Env, cron: string, now = Date.now()) {
  const db = drizzle(env.DB, { schema });
  if (cron === "0 2 * * *") {
    const results = await Promise.allSettled([expiryReminders(db, env, now), runMarketing(db, now)]);
    const failed = results.find((r) => r.status === "rejected");
    if (failed) throw (failed as PromiseRejectedResult).reason;
    return;
  }
  // run both even if one fails; report the first error so the cron shows as failed
  const results = await Promise.allSettled([backupDatabase(env, now), dailySummaries(db, now, env)]);
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw (failed as PromiseRejectedResult).reason;
}

// ───────────── Backup ─────────────

/**
 * Dumps every table as gzipped JSON lines ({"t": table, "r": row}) to R2, one file per day,
 * and prunes files older than 30 days. Restore with scripts/restore-backup.mjs.
 */
export async function backupDatabase(env: Env, now = Date.now()) {
  const { results: tables } = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name",
  ).all<{ name: string }>();

  const gzip = new CompressionStream("gzip");
  const compressed = new Response(gzip.readable).arrayBuffer();
  const writer = gzip.writable.getWriter();
  const enc = new TextEncoder();
  const counts: Record<string, number> = {};

  for (const { name } of tables) {
    if (SKIP_TABLES.has(name)) continue;
    counts[name] = 0;
    let after = Number.MIN_SAFE_INTEGER;
    for (;;) {
      const { results } = await env.DB.prepare(`SELECT rowid AS __rowid, * FROM "${name}" WHERE rowid > ? ORDER BY rowid LIMIT ${PAGE}`)
        .bind(after)
        .all<Record<string, unknown> & { __rowid: number }>();
      if (!results.length) break;
      let chunk = "";
      for (const { __rowid, ...row } of results) {
        chunk += JSON.stringify({ t: name, r: row }) + "\n";
        after = __rowid;
      }
      await writer.write(enc.encode(chunk));
      counts[name] += results.length;
      if (results.length < PAGE) break;
    }
  }
  await writer.close();
  const body = await compressed;

  const key = `${BACKUP_PREFIX}${bkkIsoDate(now)}.jsonl.gz`;
  await env.FILES.put(key, body, {
    httpMetadata: { contentType: "application/gzip" },
    customMetadata: { rows: String(Object.values(counts).reduce((a, b) => a + b, 0)), tables: String(Object.keys(counts).length) },
  });

  const cutoff = bkkIsoDate(now - KEEP_BACKUP_DAYS * DAY_MS);
  const listed = await env.FILES.list({ prefix: BACKUP_PREFIX });
  const old = listed.objects.map((o) => o.key).filter((k) => k.slice(BACKUP_PREFIX.length, BACKUP_PREFIX.length + 10) < cutoff);
  if (old.length) await env.FILES.delete(old);
  return { key, bytes: body.byteLength, counts };
}

// ───────────── Daily sales summary ─────────────

async function dailySummaries(db: DB, now: number, env: Env) {
  const end = bkkStartOfDay(now);
  const start = end - DAY_MS;
  const shops = await db
    .select({ id: schema.tenants.id, status: schema.tenants.status, paidUntil: schema.tenants.paidUntil, s: schema.tenantSettings })
    .from(schema.tenants)
    .innerJoin(schema.tenantSettings, eq(schema.tenantSettings.tenantId, schema.tenants.id))
    .where(and(isNotNull(schema.tenantSettings.lineToken), ne(schema.tenants.status, "suspended")));

  for (const shop of shops) {
    const s = shop.s;
    if (!s.lineToken || !s.lineTargets.length || !s.lineEvents.includes("daily_summary")) continue;
    try {
      let text = await summaryText(db, shop.id, s.language, start, end);
      if (!text) continue;
      if (s.aiTipsEnabled && aiEnabled(env) && (await hasFeature(db, shop.id, "ai"))) {
        // a failed AI call never holds back the summary itself
        const tips = await salesTips(env, s.language, await tipsFacts(db, shop.id, end)).catch((e) => (console.warn("AI tips failed", shop.id, e), ""));
        if (tips) text += `\n💡 ${translate(s.language, "คำแนะนำจาก AI")}\n${tips}`;
      }
      const res = await pushLine(s.lineToken, s.lineTargets, `[${s.shopName}] ${text}`);
      if (res.error) console.warn("daily summary LINE failed", shop.id, res.error);
    } catch (e) {
      console.warn("daily summary failed", shop.id, e);
    }
  }
}

/** Yesterday's sales per branch, split by payment method, plus best sellers. Null when nothing sold. */
export async function summaryText(db: DB, tenantId: string, lang: "th" | "en", start: number, end: number) {
  const o = schema.orders;
  const paid = and(eq(o.tenantId, tenantId), eq(o.status, "paid"), gte(o.paidAt, start), lt(o.paidAt, end));
  const [byBranch, byMethod, top] = await db.batch([
    db
      .select({ name: schema.branches.name, n: sql<number>`count(*)`, total: sql<number>`sum(${o.total})` })
      .from(o)
      .leftJoin(schema.branches, eq(schema.branches.id, o.branchId))
      .where(paid)
      .groupBy(o.branchId),
    db
      .select({ method: schema.payments.method, amount: sql<number>`sum(${schema.payments.amount})` })
      .from(schema.payments)
      .innerJoin(o, eq(o.id, schema.payments.orderId))
      .where(paid)
      .groupBy(schema.payments.method),
    db
      .select({ name: schema.orderItems.name, qty: sql<number>`sum(${schema.orderItems.qty})` })
      .from(schema.orderItems)
      .innerJoin(o, eq(o.id, schema.orderItems.orderId))
      .where(and(paid, ne(schema.orderItems.kitchenStatus, "void")))
      .groupBy(schema.orderItems.productId)
      .orderBy(desc(sql`sum(${schema.orderItems.qty})`))
      .limit(3),
  ]);
  if (!byBranch.length) return null;
  const L = (text: string, ...args: unknown[]) => translate(lang, text, args);
  const baht = (v: unknown) => `฿${formatMoney(Number(v ?? 0))}`;
  const total = byBranch.reduce((a, b) => a + Number(b.total ?? 0), 0);
  const bills = byBranch.reduce((a, b) => a + Number(b.n), 0);
  const methodLabel: Record<string, string> = { cash: L("เงินสด"), promptpay: "PromptPay", delivery: "Delivery" };
  const lines = [
    L("สรุปยอดขาย {0}", bkkIsoDate(start)),
    L("รวม {0} ({1} บิล)", baht(total), bills),
    ...(byBranch.length > 1 ? byBranch.map((b) => `• ${b.name ?? "-"}: ${baht(b.total)} (${b.n})`) : []),
    byMethod.map((m) => `${methodLabel[m.method] ?? m.method} ${baht(m.amount)}`).join(" · "),
    ...(top.length ? [L("ขายดี: {0}", top.map((x) => `${x.name} ×${x.qty}`).join(", "))] : []),
  ];
  return lines.join("\n");
}

/** Last 7 days in plain text for the AI: sales per weekday, best/worst sellers, low stock. */
async function tipsFacts(db: DB, tenantId: string, end: number) {
  const start = end - 7 * DAY_MS;
  const o = schema.orders;
  const paid = and(eq(o.tenantId, tenantId), eq(o.status, "paid"), gte(o.paidAt, start), lt(o.paidAt, end));
  const bkkDay = sql<string>`strftime('%Y-%m-%d %w', (${o.paidAt} + ${7 * 3600 * 1000}) / 1000, 'unixepoch')`;
  const bkkHour = sql<string>`strftime('%H', (${o.paidAt} + ${7 * 3600 * 1000}) / 1000, 'unixepoch')`;
  const [days, hours, items, low] = await db.batch([
    db.select({ day: bkkDay, n: sql<number>`count(*)`, total: sql<number>`sum(${o.total})` }).from(o).where(paid).groupBy(bkkDay),
    db.select({ hour: bkkHour, n: sql<number>`count(*)` }).from(o).where(paid).groupBy(bkkHour),
    db
      .select({ name: schema.orderItems.name, qty: sql<number>`sum(${schema.orderItems.qty})`, amount: sql<number>`sum(${schema.orderItems.lineTotal})` })
      .from(schema.orderItems)
      .innerJoin(o, eq(o.id, schema.orderItems.orderId))
      .where(and(paid, ne(schema.orderItems.kitchenStatus, "void")))
      .groupBy(schema.orderItems.productId)
      .orderBy(desc(sql`sum(${schema.orderItems.qty})`)),
    db
      .select({ name: schema.ingredients.name, qty: schema.stockLevels.qty, min: schema.ingredients.minLevel, unit: schema.ingredients.unit })
      .from(schema.ingredients)
      .innerJoin(schema.stockLevels, eq(schema.stockLevels.ingredientId, schema.ingredients.id))
      .where(and(eq(schema.ingredients.tenantId, tenantId), sql`${schema.stockLevels.qty} <= ${schema.ingredients.minLevel} * 1.5`, sql`${schema.ingredients.minLevel} > 0`)),
  ]);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const baht = (s: unknown) => Math.round(Number(s ?? 0) / 100);
  return [
    "Sales per day (date weekday: bills, baht): " + days.map((d) => `${d.day.slice(5, 10)} ${weekday[Number(d.day.slice(11))]}: ${d.n}, ${baht(d.total)}`).join("; "),
    "Bills per hour: " + hours.map((h) => `${h.hour}h ${h.n}`).join(", "),
    "Top items (qty, baht): " + items.slice(0, 5).map((i) => `${i.name} ${i.qty}, ${baht(i.amount)}`).join("; "),
    "Slowest items: " + items.slice(-3).map((i) => `${i.name} ${i.qty}`).join("; "),
    low.length ? "Stock near/below minimum: " + low.map((l) => `${l.name} ${Math.round(l.qty)}/${l.min} ${l.unit}`).join("; ") : "Stock: fine",
  ].join("\n");
}

// ───────────── Expiry reminders ─────────────

const REMIND_DAYS = [7, 3, 1, 0];

export async function expiryReminders(db: DB, env: Env, now: number) {
  const t = schema.tenants;
  const rows = await db
    .select({ id: t.id, slug: t.slug, name: t.name, status: t.status, paidUntil: t.paidUntil, s: schema.tenantSettings })
    .from(t)
    .innerJoin(schema.tenantSettings, eq(schema.tenantSettings.tenantId, t.id))
    // only Pro shops have a period that ends; Free never does
    .where(and(ne(t.status, "suspended"), ne(t.planId, FREE_PLAN_ID), gte(t.paidUntil, now - DAY_MS), lt(t.paidUntil, now + 8 * DAY_MS)));

  const due = rows
    .map((r) => ({ ...r, daysLeft: Math.max(0, Math.ceil((r.paidUntil - now) / DAY_MS)) }))
    .filter((r) => REMIND_DAYS.includes(r.daysLeft));
  const origin = env.APP_ORIGIN ?? "https://sum-pos.blacktech.digital";

  for (const r of due) {
    const s = r.s;
    if (!s.lineToken || !s.lineTargets.length) continue;
    const L = (text: string, ...args: unknown[]) => translate(s.language, text, args);
    const link = `${origin}/s/${r.slug}/admin/billing`;
    const what = r.status === "trial" ? L("ช่วงทดลองใช้ Pro") : L("แพ็กเกจ Pro");
    const text =
      r.paidUntil <= now
        ? L("{0}ของร้านหมดแล้ว — ร้านยังขายได้ตามปกติด้วยแพ็กเกจฟรี แต่ฟีเจอร์ Pro ถูกปิด สมัคร Pro ได้ที่ {1}", what, link)
        : L("{0}ของร้านจะหมดในอีก {1} วัน ({2}) — หลังจากนั้นร้านใช้แพ็กเกจฟรีต่อได้ ต่ออายุ Pro ได้ที่ {3}", what, r.daysLeft, bkkIsoDate(r.paidUntil), link);
    const res = await pushLine(s.lineToken, s.lineTargets, `[${s.shopName}] ${text}`).catch(() => null);
    if (res?.error) console.warn("expiry LINE failed", r.id, res.error);
  }

  if (due.length) {
    await sendPlatformLine(db, "ร้านใกล้หมดอายุ / หมดวันนี้:\n{0}", [
      due.map((r) => `• ${r.name} (/s/${r.slug}) ${r.paidUntil <= now ? "หมดแล้ว" : `อีก ${r.daysLeft} วัน`}`).join("\n"),
    ]);
  }
  return due.length;
}
