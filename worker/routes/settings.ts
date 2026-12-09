import { Hono } from "hono";
import { and, count, eq, gt } from "drizzle-orm";
import * as schema from "../../db/schema";
import { lineSettingsSchema, settingsSchema } from "../../shared/schemas";
import { translate } from "../../shared/i18n";
import { pushLine } from "../lib/line";
import { isValidPromptPayId } from "../../shared/promptpay";
import type { AppEnv, DB } from "../env";
import { requirePerm, requireTenant, requireUser } from "../middleware";
import { body, fail } from "../lib/http";
import { auditLog } from "../lib/audit";
import { randomToken } from "../lib/crypto";
import { googleEnabled } from "./google";
import { webhookStatusKey, type WebhookStatus } from "./line";
import { getLinkCode } from "../services/line-bot";
import { addFriendUrl } from "../../shared/line-bot";
import { slipCreds, slipQuota } from "../lib/slip";
import { FREE_PLAN_ID, tenantPlan } from "../lib/plans";
import { z } from "zod";
import { aiEnabled } from "../lib/ai";

const LOGO_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

// A key starting with "/" is a picture shipped with the app (the demo menus), served as a
// static asset; anything else is an upload in the FILES bucket.
export const isBundledFile = (key: string) => key.startsWith("/");
export const fileUrl = (key: string | null) => (key ? (isBundledFile(key) ? key : `/files/${key}`) : null);

export async function getSettings(db: DB, tenantId: string) {
  const row = await db.query.tenantSettings.findFirst({ where: eq(schema.tenantSettings.tenantId, tenantId) });
  if (!row) return fail(404, "Settings not found");
  return row;
}

/** Branding needed before login (login page, theme). */
export const publicRoutes = new Hono<AppEnv>().get("/tenant", async (c) => {
  const tenant = c.var.tenant;
  if (!tenant) return c.json({ tenant: null });
  const s = await getSettings(c.var.db, tenant.id);
  return c.json({
    tenant: {
      slug: tenant.slug,
      shopName: s.shopName,
      logoUrl: fileUrl(s.logoKey),
      primaryColor: s.primaryColor,
      themeMode: s.themeMode,
      language: s.language,
      status: tenant.status,
      paidUntil: tenant.paidUntil,
      // on Pro (paid or trial) — Free shops have no end date to warn about
      onPaidPlan: !!tenant.planId && tenant.planId !== FREE_PLAN_ID,
      googleLogin: googleEnabled(c),
    },
  });
});

export const settingsRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser)
  .get("/", async (c) => {
    const full = await getSettings(c.var.db, c.var.tenant!.id);
    const { lineToken, lineSecret, slipokApiKey, ...s } = full;
    const slip = slipCreds(c.env, full);
    const plan = await tenantPlan(c.var.db, c.var.tenant!);
    const hook = await c.env.KV.get<WebhookStatus>(webhookStatusKey(c.var.tenant!.id), "json");
    return c.json({
      settings: {
        ...s,
        logoUrl: fileUrl(s.logoKey),
        // secrets never leave the server; the UI only needs to know whether they're set
        hasLineToken: !!lineToken,
        hasLineSecret: !!lineSecret,
        lineWebhookUrl: `${new URL(c.req.url).origin}/api/t/${c.var.tenant!.slug}/line/webhook`,
        lineWebhookStatus: hook,
        // staff type this into LINE to receive alerts (customers chatting never do)
        lineLinkCode: lineToken ? await getLinkCode(c.env, c.var.tenant!.id) : null,
        lineAddFriendUrl: s.lineBasicId ? addFriendUrl(s.lineBasicId) : null,
        hasSlipokKey: !!slipokApiKey,
        // what the shop's plan includes; locked features show a padlock and an upgrade offer
        plan: { code: plan?.code ?? "free", name: plan?.name ?? "", features: plan?.features ?? [] },
        // features switched on by keys (the shop's own SlipOK, or the platform's) — buttons hidden otherwise
        features: { slipVerify: !!slip, slipSource: slip?.source ?? null, ai: aiEnabled(c.env) },
      },
    });
  })

  /**
   * The shop's own SlipOK account. The key is write-only: omitted = keep, null = remove.
   * New credentials are checked with SlipOK before they are saved.
   */
  .put("/slipok", requirePerm("settings.manage"), async (c) => {
    const input = await body(
      c,
      z.object({
        apiKey: z.string().trim().min(10).max(200).nullable().optional(),
        branchId: z.string().trim().regex(/^[A-Za-z0-9_-]{1,40}$/, "Branch ID ไม่ถูกต้อง").nullable().optional(),
      }),
    );
    const tenantId = c.var.tenant!.id;
    const cur = await getSettings(c.var.db, tenantId);
    const apiKey = input.apiKey === undefined ? cur.slipokApiKey : input.apiKey;
    const branchId = input.branchId === undefined ? cur.slipokBranchId : input.branchId;
    if (apiKey && branchId) {
      const check = await slipQuota({ apiKey, branchId });
      if (!check.ok) return fail(422, check.reason);
    }
    await c.var.db
      .update(schema.tenantSettings)
      .set({ slipokApiKey: apiKey, slipokBranchId: branchId, updatedAt: Date.now() })
      .where(eq(schema.tenantSettings.tenantId, tenantId));
    await auditLog(c.var.db, c.var.user, "settings.slipok", undefined, { connected: !!(apiKey && branchId) });
    return c.json({ ok: true });
  })
  /** Slips left on the SlipOK account in use. */
  .get("/slipok/quota", requirePerm("settings.manage"), async (c) => {
    const creds = slipCreds(c.env, await getSettings(c.var.db, c.var.tenant!.id));
    // the platform's own account and its balance are not the shop's business
    if (!creds || creds.source !== "shop") return c.json({ quota: null });
    const q = await slipQuota(creds);
    return c.json({ quota: q.ok ? q.quota : null, error: q.ok ? null : q.reason });
  })

  /** Getting-started checklist shown on the dashboard until everything is done. */
  .get("/onboarding", async (c) => {
    const db = c.var.db;
    const tenant = c.var.tenant!;
    const s = await getSettings(db, tenant.id);
    // the sample menu carries the signup timestamp; anything newer is the owner's own
    const [ownMenu, staff, sale] = await db.batch([
      db.select({ id: schema.products.id }).from(schema.products).where(and(eq(schema.products.tenantId, tenant.id), gt(schema.products.createdAt, tenant.createdAt))).limit(1),
      db.select({ n: count() }).from(schema.users).where(eq(schema.users.tenantId, tenant.id)),
      db.select({ id: schema.orders.id }).from(schema.orders).where(and(eq(schema.orders.tenantId, tenant.id), eq(schema.orders.status, "paid"))).limit(1),
    ]);
    return c.json({
      steps: {
        info: !!(s.address && s.phone),
        logo: !!s.logoKey,
        promptpay: !!s.promptpayId,
        menu: ownMenu.length > 0,
        staff: staff[0].n > 1,
        line: !!s.lineToken && s.lineTargets.length > 0,
        sale: sale.length > 0,
      },
    });
  })

  .post("/line/code", requirePerm("settings.manage"), async (c) => {
    // a new code; chats already connected stay connected
    return c.json({ code: await getLinkCode(c.env, c.var.tenant!.id, true) });
  })

  .put("/line", requirePerm("settings.manage"), async (c) => {
    const input = await body(c, lineSettingsSchema);
    // the bot's @id makes the "add friend" QR for members
    let basicId: string | null | undefined;
    if (input.token) {
      const res = await fetch("https://api.line.me/v2/bot/info", { headers: { authorization: `Bearer ${input.token}` } }).catch(() => null);
      if (!res?.ok) return fail(422, "Channel access token ไม่ถูกต้อง (LINE ปฏิเสธ)");
      basicId = ((await res.json()) as { basicId?: string }).basicId ?? null;
    } else if (input.token === null) basicId = null;
    await c.var.db
      .update(schema.tenantSettings)
      .set({
        lineEvents: input.events,
        ...(basicId !== undefined ? { lineBasicId: basicId } : {}),
        ...(input.token !== undefined ? { lineToken: input.token } : {}),
        ...(input.secret !== undefined ? { lineSecret: input.secret } : {}),
        ...(input.targets !== undefined ? { lineTargets: input.targets } : {}),
        updatedAt: Date.now(),
      })
      .where(eq(schema.tenantSettings.tenantId, c.var.tenant!.id));
    await auditLog(c.var.db, c.var.user, "settings.line");
    return c.json({ ok: true });
  })

  .post("/line/test", requirePerm("settings.manage"), async (c) => {
    const s = await getSettings(c.var.db, c.var.tenant!.id);
    if (!s.lineToken) return fail(422, "ยังไม่ได้ใส่ Channel access token");
    if (!s.lineTargets.length) return fail(422, "ยังไม่มีผู้รับ — ส่งข้อความอะไรก็ได้หาบอทใน LINE 1 ครั้ง หรือเชิญบอทเข้ากลุ่ม");
    const result = await pushLine(s.lineToken, s.lineTargets, translate(s.language, "ทดสอบการแจ้งเตือนจาก {0} ✅", [s.shopName]));
    if (!result.ok) return fail(422, `LINE ตอบกลับ: ${result.error}`);
    return c.json({ ok: true, sent: result.sent });
  })

  .put("/", requirePerm("settings.manage"), async (c) => {
    const input = await body(c, settingsSchema);
    if (input.promptpayId && !isValidPromptPayId(input.promptpayId)) {
      fail(422, "PromptPay ต้องเป็นเบอร์มือถือ 10 หลัก หรือเลขบัตร/ผู้เสียภาษี 13 หลัก");
    }
    const tenantId = c.var.tenant!.id;
    await c.var.db.batch([
      c.var.db
        .update(schema.tenantSettings)
        .set({ ...input, updatedAt: Date.now() })
        .where(eq(schema.tenantSettings.tenantId, tenantId)),
      c.var.db.update(schema.tenants).set({ name: input.shopName }).where(eq(schema.tenants.id, tenantId)),
      auditLog(c.var.db, c.var.user, "settings.update"),
    ]);
    return c.json({ ok: true });
  })

  .post("/logo", requirePerm("settings.manage"), async (c) => {
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return fail(422, "ไม่พบไฟล์");
    const ext = LOGO_TYPES[file.type];
    if (!ext) return fail(422, "รองรับเฉพาะ PNG, JPG, WEBP");
    if (file.size > MAX_LOGO_BYTES) return fail(422, "ไฟล์ต้องไม่เกิน 2MB");

    const tenantId = c.var.tenant!.id;
    const old = await getSettings(c.var.db, tenantId);
    const key = `t/${tenantId}/logo-${randomToken(8)}.${ext}`;
    await c.env.FILES.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
    await c.var.db
      .update(schema.tenantSettings)
      .set({ logoKey: key, updatedAt: Date.now() })
      .where(eq(schema.tenantSettings.tenantId, tenantId));
    if (old.logoKey) c.executionCtx.waitUntil(c.env.FILES.delete(old.logoKey));
    return c.json({ logoUrl: fileUrl(key) });
  })

  .delete("/logo", requirePerm("settings.manage"), async (c) => {
    const tenantId = c.var.tenant!.id;
    const old = await getSettings(c.var.db, tenantId);
    await c.var.db
      .update(schema.tenantSettings)
      .set({ logoKey: null, updatedAt: Date.now() })
      .where(eq(schema.tenantSettings.tenantId, tenantId));
    if (old.logoKey) await c.env.FILES.delete(old.logoKey);
    return c.json({ ok: true });
  });

/** Public file serving from R2. Keys contain a random suffix, so they are cacheable forever. */
export const fileRoutes = new Hono<AppEnv>().get("/:key{t/.+}", async (c) => {
  const obj = await c.env.FILES.get(c.req.param("key"));
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  headers.set("x-content-type-options", "nosniff");
  return new Response(obj.body, { headers });
});
