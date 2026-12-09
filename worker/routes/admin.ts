import { Hono } from "hono";
import { z } from "zod";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, like, max, or, sql, sum } from "drizzle-orm";
import { BACKUP_PREFIX, backupDatabase } from "../cron";
import { purgeTenant } from "../lib/tenant-data";
import { webhookStatusKey, type WebhookStatus } from "./line";
import * as schema from "../../db/schema";
import { adminLoginSchema, extendSchema, lineSettingsSchema, planSchema, platformPaymentSchema, reviewSchema, tenantStatusSchema } from "../../shared/schemas";
import { getPlatformLine, pushLine, savePlatformLine } from "../lib/line";
import { isValidPromptPayId } from "../../shared/promptpay";
import { DAY_MS } from "../../shared/time";
import type { AppEnv, DB } from "../env";
import { requireSuperAdmin } from "../middleware";
import { body, fail, newId } from "../lib/http";
import { hashPassword, randomToken, verifyPassword } from "../lib/crypto";
import { buildDemoShop, DEMO_KINDS, DEMO_SPECS, type DemoKind } from "../lib/demo-shops";
import { rateLimit } from "../lib/rate-limit";
import { auditLog } from "../lib/audit";
import { clearSessionCookie, createSession, IMPERSONATION_TTL_MS, setSessionCookie } from "../lib/session";
import { ADMIN_API_PATH, tenantApiPath, tenantAppPath } from "../lib/tenant";
import { REFERRAL_MONTHS, renewalPeriod, rewardReferral } from "../lib/plans";
import { getPlatformPayment, savePlatformPayment } from "../lib/platform-settings";
import { clientIp, DUMMY_HASH } from "./auth";
import { subscriptionCols } from "./billing";
import { fileUrl } from "./settings";

function demoKind(k: string): DemoKind {
  return (DEMO_KINDS as readonly string[]).includes(k) ? (k as DemoKind) : fail(404, "ไม่พบร้านตัวอย่าง");
}

async function loadTenant(db: DB, id: string) {
  const t = await db.query.tenants.findFirst({ where: eq(schema.tenants.id, id) });
  if (!t) return fail(404, "ไม่พบร้านค้า");
  return t;
}

/** Tenant-scoped audit entry written by a platform admin. */
const adminAudit = (db: DB, adminId: string, tenantId: string, action: string, data?: Record<string, unknown>) =>
  auditLog(db, { id: adminId, tenantId, impersonatorId: null }, action, { type: "tenant", id: tenantId }, { ...data, byPlatformAdmin: true });

/** Applies an approved renewal: extends paid_until and moves the plan/status along. */
function applyRenewal(db: DB, tenant: { id: string; status: string }, planId: string, endsAt: number) {
  return db
    .update(schema.tenants)
    .set({ paidUntil: endsAt, planId, status: tenant.status === "suspended" ? "suspended" : "active" })
    .where(eq(schema.tenants.id, tenant.id));
}

/** First paid renewal of a referred shop: a free month for it and for the shop that invited it. */
async function referralBonus(db: DB, adminId: string, tenantId: string) {
  const res = await rewardReferral(db, tenantId);
  if (res) await adminAudit(db, adminId, tenantId, "referral.reward", { referrerId: res.referrerId, months: REFERRAL_MONTHS });
}

const authRoutes = new Hono<AppEnv>()
  .post("/login", async (c) => {
    const input = await body(c, adminLoginSchema);
    await rateLimit(c.env, `admin-login:${clientIp(c.req.raw)}`, 10, 600);
    const user = await c.var.db.query.users.findFirst({
      where: and(eq(schema.users.email, input.email), isNull(schema.users.tenantId), eq(schema.users.role, "superadmin")),
    });
    const ok = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok || !user.active) return fail(401, "อีเมลหรือรหัสผ่านไม่ถูกต้อง");
    const token = await createSession(c.var.db, { userId: user.id, tenantId: null });
    setSessionCookie(c, token, ADMIN_API_PATH);
    await auditLog(c.var.db, { id: user.id, tenantId: null, impersonatorId: null }, "admin.login");
    return c.json({ ok: true });
  })
  .post("/logout", async (c) => {
    const user = c.var.user;
    if (user) await c.var.db.delete(schema.sessions).where(eq(schema.sessions.id, user.sessionId));
    clearSessionCookie(c, ADMIN_API_PATH);
    return c.json({ ok: true });
  })
  .get("/me", (c) => {
    const u = c.var.user;
    return c.json({ user: u?.role === "superadmin" ? { id: u.id, name: u.name, email: u.email } : null });
  });

const protectedRoutes = new Hono<AppEnv>()
  .use(requireSuperAdmin)

  .get("/stats", async (c) => {
    const db = c.var.db;
    const now = Date.now();
    const [byStatus, expiringSoon, expired, pending, revenue] = await Promise.all([
      db.select({ status: schema.tenants.status, n: count() }).from(schema.tenants).groupBy(schema.tenants.status),
      db
        .select({ id: schema.tenants.id, slug: schema.tenants.slug, name: schema.tenants.name, status: schema.tenants.status, paidUntil: schema.tenants.paidUntil })
        .from(schema.tenants)
        .where(and(gte(schema.tenants.paidUntil, now), sql`${schema.tenants.paidUntil} < ${now + 7 * DAY_MS}`, sql`${schema.tenants.status} <> 'suspended'`))
        .orderBy(asc(schema.tenants.paidUntil)),
      db.select({ n: count() }).from(schema.tenants).where(and(sql`${schema.tenants.paidUntil} < ${now}`, sql`${schema.tenants.status} <> 'suspended'`)),
      db.select({ n: count() }).from(schema.subscriptions).where(eq(schema.subscriptions.status, "pending")),
      db
        .select({ total: sum(schema.subscriptions.amount) })
        .from(schema.subscriptions)
        .where(and(eq(schema.subscriptions.status, "approved"), gte(schema.subscriptions.reviewedAt, now - 30 * DAY_MS))),
    ]);
    const monthOf = (col: unknown) => sql<string>`strftime('%Y-%m', (${col} + ${7 * 3600 * 1000}) / 1000, 'unixepoch')`;
    const yearAgo = now - 366 * DAY_MS;
    const [mrr, revenueByMonth, signupsByMonth, deleteRequests, backups] = await Promise.all([
      // monthly recurring revenue: list price of every paid, unexpired shop
      db
        .select({ total: sum(schema.plans.priceMonthly), n: count() })
        .from(schema.tenants)
        .innerJoin(schema.plans, eq(schema.plans.id, schema.tenants.planId))
        .where(and(eq(schema.tenants.status, "active"), gte(schema.tenants.paidUntil, now))),
      db
        .select({ month: monthOf(schema.subscriptions.reviewedAt), amount: sum(schema.subscriptions.amount) })
        .from(schema.subscriptions)
        .where(and(eq(schema.subscriptions.status, "approved"), gte(schema.subscriptions.reviewedAt, yearAgo)))
        .groupBy(monthOf(schema.subscriptions.reviewedAt)),
      db
        .select({ month: monthOf(schema.tenants.createdAt), n: count() })
        .from(schema.tenants)
        .where(gte(schema.tenants.createdAt, yearAgo))
        .groupBy(monthOf(schema.tenants.createdAt)),
      db
        .select({ id: schema.tenants.id, slug: schema.tenants.slug, name: schema.tenants.name, deleteRequestedAt: schema.tenants.deleteRequestedAt })
        .from(schema.tenants)
        .where(isNotNull(schema.tenants.deleteRequestedAt)),
      c.env.FILES.list({ prefix: BACKUP_PREFIX }),
    ]);
    const lastBackup = backups.objects.sort((a, b) => b.key.localeCompare(a.key))[0];
    return c.json({
      byStatus,
      expiringSoon,
      expiredCount: expired[0].n,
      pendingCount: pending[0].n,
      revenue30d: Number(revenue[0].total ?? 0),
      mrr: Number(mrr[0]?.total ?? 0),
      payingCount: mrr[0]?.n ?? 0,
      revenueByMonth: revenueByMonth.map((r) => ({ month: r.month, amount: Number(r.amount ?? 0) })),
      signupsByMonth: signupsByMonth.map((r) => ({ month: r.month, n: r.n })),
      deleteRequests,
      lastBackup: lastBackup ? { key: lastBackup.key, size: lastBackup.size, uploaded: lastBackup.uploaded.getTime() } : null,
    });
  })

  // ── database backups (made daily by the cron job)
  .get("/backups", async (c) => {
    const listed = await c.env.FILES.list({ prefix: BACKUP_PREFIX, include: ["customMetadata"] });
    return c.json({
      backups: listed.objects
        .sort((a, b) => b.key.localeCompare(a.key))
        .map((o) => ({ name: o.key.slice(BACKUP_PREFIX.length), size: o.size, uploaded: o.uploaded.getTime(), rows: Number(o.customMetadata?.rows ?? 0) })),
    });
  })
  .post("/backups", async (c) => {
    const res = await backupDatabase(c.env);
    await auditLog(c.var.db, { id: c.var.user!.id, tenantId: null, impersonatorId: null }, "admin.backup", undefined, { key: res.key, bytes: res.bytes });
    return c.json({ name: res.key.slice(BACKUP_PREFIX.length), bytes: res.bytes });
  })
  .get("/backups/:name{[0-9-]+\\.jsonl\\.gz}", async (c) => {
    const obj = await c.env.FILES.get(BACKUP_PREFIX + c.req.param("name"));
    if (!obj) return c.notFound();
    return new Response(obj.body, {
      headers: {
        "content-type": "application/gzip",
        "content-disposition": `attachment; filename="pos-backup-${c.req.param("name")}"`,
        "cache-control": "no-store",
      },
    });
  })

  // ── tenants
  .get("/tenants", async (c) => {
    const db = c.var.db;
    const q = c.req.query("q")?.trim();
    const status = c.req.query("status");
    const since = Date.now() - 30 * DAY_MS;
    const filters = [
      q ? or(like(schema.tenants.name, `%${q}%`), like(schema.tenants.slug, `%${q}%`)) : undefined,
      status === "trial" || status === "active" || status === "suspended" ? eq(schema.tenants.status, status) : undefined,
      status === "expired" ? sql`${schema.tenants.paidUntil} < ${Date.now()}` : undefined,
    ];
    const tenants = await db
      .select({
        id: schema.tenants.id,
        slug: schema.tenants.slug,
        name: schema.tenants.name,
        status: schema.tenants.status,
        planId: schema.tenants.planId,
        paidUntil: schema.tenants.paidUntil,
        createdAt: schema.tenants.createdAt,
      })
      .from(schema.tenants)
      .where(and(...filters))
      .orderBy(desc(schema.tenants.createdAt))
      .limit(500);
    const ids = tenants.map((t) => t.id);
    const [usage, owners, pending] = ids.length
      ? await Promise.all([
          db
            .select({ tenantId: schema.orders.tenantId, orders: count(), sales: sum(schema.orders.total), lastOrderAt: max(schema.orders.createdAt) })
            .from(schema.orders)
            .where(and(inArray(schema.orders.tenantId, ids), eq(schema.orders.status, "paid"), gte(schema.orders.createdAt, since)))
            .groupBy(schema.orders.tenantId),
          db
            .select({ tenantId: schema.users.tenantId, email: schema.users.email })
            .from(schema.users)
            .where(and(inArray(schema.users.tenantId, ids), eq(schema.users.role, "owner")))
            .orderBy(asc(schema.users.createdAt)),
          db
            .select({ tenantId: schema.subscriptions.tenantId })
            .from(schema.subscriptions)
            .where(and(inArray(schema.subscriptions.tenantId, ids), eq(schema.subscriptions.status, "pending"))),
        ])
      : [[], [], []];
    return c.json({
      tenants: tenants.map((t) => {
        const u = usage.find((x) => x.tenantId === t.id);
        return {
          ...t,
          ownerEmail: owners.find((o) => o.tenantId === t.id)?.email ?? null,
          orders30d: u?.orders ?? 0,
          sales30d: Number(u?.sales ?? 0),
          lastOrderAt: u?.lastOrderAt ?? null,
          hasPending: pending.some((p) => p.tenantId === t.id),
        };
      }),
    });
  })

  .get("/tenants/:id", async (c) => {
    const db = c.var.db;
    const tenant = await loadTenant(db, c.req.param("id"));
    const since = Date.now() - 30 * DAY_MS;
    const [settings, users, subs, productCount, usage] = await Promise.all([
      db.query.tenantSettings.findFirst({ where: eq(schema.tenantSettings.tenantId, tenant.id) }),
      db
        .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.users.role, active: schema.users.active })
        .from(schema.users)
        .where(eq(schema.users.tenantId, tenant.id))
        .orderBy(asc(schema.users.createdAt)),
      db.select(subscriptionCols).from(schema.subscriptions).where(eq(schema.subscriptions.tenantId, tenant.id)).orderBy(desc(schema.subscriptions.createdAt)),
      db.select({ n: count() }).from(schema.products).where(eq(schema.products.tenantId, tenant.id)),
      db
        .select({ orders: count(), sales: sum(schema.orders.total), lastOrderAt: max(schema.orders.createdAt) })
        .from(schema.orders)
        .where(and(eq(schema.orders.tenantId, tenant.id), eq(schema.orders.status, "paid"), gte(schema.orders.createdAt, since))),
    ]);
    return c.json({
      tenant: {
        ...tenant,
        logoUrl: fileUrl(settings?.logoKey ?? null),
        phone: settings?.phone ?? null,
        users,
        subscriptions: subs,
        usage: {
          products: productCount[0].n,
          activeUsers: users.filter((u) => u.active).length,
          orders30d: usage[0].orders,
          sales30d: Number(usage[0].sales ?? 0),
          lastOrderAt: usage[0].lastOrderAt,
        },
      },
    });
  })

  /** Manual renewal, e.g. after a bank transfer confirmed outside the app. */
  .post("/tenants/:id/extend", async (c) => {
    const db = c.var.db;
    const input = await body(c, extendSchema);
    const tenant = await loadTenant(db, c.req.param("id"));
    const plan = await db.query.plans.findFirst({ where: eq(schema.plans.id, input.planId) });
    if (!plan) return fail(422, "ไม่พบแพ็กเกจ");
    const now = Date.now();
    const period = renewalPeriod(tenant.paidUntil, input.months, now);
    const admin = c.var.user!;
    await db.batch([
      db.insert(schema.subscriptions).values({
        id: newId(),
        tenantId: tenant.id,
        planId: plan.id,
        months: input.months,
        ...period,
        amount: input.amount,
        status: "approved",
        note: input.note,
        createdBy: admin.id,
        reviewedBy: admin.id,
        reviewedAt: now,
        createdAt: now,
      }),
      applyRenewal(db, tenant, plan.id, period.endsAt),
      adminAudit(db, admin.id, tenant.id, "admin.tenant.extend", { planId: plan.id, months: input.months, amount: input.amount }),
    ]);
    if (input.amount > 0) await referralBonus(db, admin.id, tenant.id);
    return c.json({ paidUntil: period.endsAt });
  })

  .post("/tenants/:id/status", async (c) => {
    const db = c.var.db;
    const { status } = await body(c, tenantStatusSchema);
    const tenant = await loadTenant(db, c.req.param("id"));
    await db.batch([
      db.update(schema.tenants).set({ status }).where(eq(schema.tenants.id, tenant.id)),
      // suspending signs everyone out of the shop
      ...(status === "suspended" ? [db.delete(schema.sessions).where(eq(schema.sessions.tenantId, tenant.id))] : []),
      adminAudit(db, c.var.user!.id, tenant.id, "admin.tenant.status", { from: tenant.status, to: status }),
    ]);
    return c.json({ ok: true });
  })

  .post("/tenants/:id/plan", async (c) => {
    const db = c.var.db;
    const { planId } = await body(c, extendSchema.pick({ planId: true }));
    const tenant = await loadTenant(db, c.req.param("id"));
    const plan = await db.query.plans.findFirst({ where: eq(schema.plans.id, planId) });
    if (!plan) return fail(422, "ไม่พบแพ็กเกจ");
    await db.batch([
      db.update(schema.tenants).set({ planId }).where(eq(schema.tenants.id, tenant.id)),
      adminAudit(db, c.var.user!.id, tenant.id, "admin.tenant.plan", { from: tenant.planId, to: planId }),
    ]);
    return c.json({ ok: true });
  })

  /** PDPA deletion: removes the shop, all of its data and files. Needs the slug typed in. */
  .post("/tenants/:id/purge", async (c) => {
    const db = c.var.db;
    const { confirm } = await body(c, z.object({ confirm: z.string() }));
    const tenant = await loadTenant(db, c.req.param("id"));
    if (confirm.trim().toLowerCase() !== tenant.slug) return fail(422, "พิมพ์ชื่อร้าน (slug) ให้ตรงเพื่อยืนยัน");
    const res = await purgeTenant(db, c.env, tenant.id);
    // kept outside the shop (its own audit rows are gone with it)
    await auditLog(db, { id: c.var.user!.id, tenantId: null, impersonatorId: null }, "admin.tenant.purge", { type: "tenant", id: tenant.id }, {
      slug: tenant.slug,
      name: tenant.name,
      requestedAt: tenant.deleteRequestedAt,
      files: res.files,
    });
    return c.json(res);
  })

  /** Ready-made demo shops for sales demos: which exist, and their shop ids. */
  /** Food courts with their owner and how many shops/tables they have. */
  .get("/areas", async (c) => {
    const db = c.var.db;
    const [areas, shops, tables] = await db.batch([
      db
        .select({ id: schema.areas.id, slug: schema.areas.slug, name: schema.areas.name, active: schema.areas.active, createdAt: schema.areas.createdAt, ownerName: schema.areaAccounts.name, ownerEmail: schema.areaAccounts.email })
        .from(schema.areas)
        .innerJoin(schema.areaAccounts, eq(schema.areaAccounts.id, schema.areas.ownerId))
        .orderBy(desc(schema.areas.createdAt)),
      db.select({ areaId: schema.areaShops.areaId, n: count() }).from(schema.areaShops).where(eq(schema.areaShops.status, "active")).groupBy(schema.areaShops.areaId),
      db.select({ areaId: schema.areaTables.areaId, n: count() }).from(schema.areaTables).groupBy(schema.areaTables.areaId),
    ]);
    const shopN = new Map(shops.map((r) => [r.areaId, r.n]));
    const tableN = new Map(tables.map((r) => [r.areaId, r.n]));
    return c.json({ areas: areas.map((a) => ({ ...a, shops: shopN.get(a.id) ?? 0, tables: tableN.get(a.id) ?? 0 })) });
  })
  .patch("/areas/:id", async (c) => {
    const { active } = await body(c, z.object({ active: z.boolean() }));
    await c.var.db.update(schema.areas).set({ active }).where(eq(schema.areas.id, c.req.param("id")));
    await auditLog(c.var.db, { id: c.var.user!.id, tenantId: null, impersonatorId: null }, active ? "area.enable" : "area.disable", { type: "area", id: c.req.param("id") });
    return c.json({ ok: true });
  })
  .get("/demo-shops", async (c) => {
    const rows = await c.var.db.query.tenants.findMany({
      where: inArray(schema.tenants.slug, DEMO_KINDS.map((k) => DEMO_SPECS[k].slug)),
      columns: { id: true, slug: true, createdAt: true },
    });
    return c.json({
      shops: DEMO_KINDS.map((kind) => {
        const t = rows.find((r) => r.slug === DEMO_SPECS[kind].slug);
        return { kind, slug: DEMO_SPECS[kind].slug, name: DEMO_SPECS[kind].name, id: t?.id ?? null, createdAt: t?.createdAt ?? null };
      }),
    });
  })

  /** Removes a demo shop so it can be built again from scratch (a separate call keeps each under D1's per-request query cap). */
  .delete("/demo-shops/:kind", async (c) => {
    const kind = demoKind(c.req.param("kind"));
    const db = c.var.db;
    const t = await db.query.tenants.findFirst({ where: eq(schema.tenants.slug, DEMO_SPECS[kind].slug) });
    if (t) await purgeTenant(db, c.env, t.id);
    return c.json({ ok: true });
  })

  /** Builds a demo shop with a month of sales; returns the owner login and staff PINs once. */
  .post("/demo-shops/:kind", async (c) => {
    const kind = demoKind(c.req.param("kind"));
    const spec = DEMO_SPECS[kind];
    const db = c.var.db;
    if (await db.query.tenants.findFirst({ where: eq(schema.tenants.slug, spec.slug) })) return fail(409, "มีร้านตัวอย่างนี้อยู่แล้ว — กดรีเซ็ตเพื่อสร้างใหม่");
    const password = randomToken(6);
    const ownerEmail = `owner@${spec.slug}.demo`;
    const pins = [...new Set(spec.staff.map((s) => s.pin))];
    const pinHashes = Object.fromEntries(await Promise.all(pins.map(async (p) => [p, await hashPassword(p)] as const)));
    const build = buildDemoShop(kind, { now: Date.now(), newId, ownerEmail, ownerPasswordHash: await hashPassword(password), pinHashes, seed: Date.now() % 100000 });
    await c.env.DB.batch(build.statements.map((s) => c.env.DB.prepare(s)));
    await auditLog(db, { id: c.var.user!.id, tenantId: null, impersonatorId: null }, "admin.demo.create", { type: "tenant", id: spec.slug }, { orders: build.orders });
    return c.json({ slug: build.slug, name: build.name, orders: build.orders, login: { email: ownerEmail, password }, staff: build.staff }, 201);
  })

  /** Opens the shop as its owner for support. Short-lived, and marked in the audit log. */
  .post("/tenants/:id/impersonate", async (c) => {
    const db = c.var.db;
    const tenant = await loadTenant(db, c.req.param("id"));
    if (tenant.status === "suspended") return fail(409, "ร้านถูกระงับอยู่ — เปิดใช้งานก่อนจึงจะเข้าดูได้");
    const owner = await db.query.users.findFirst({
      where: and(eq(schema.users.tenantId, tenant.id), eq(schema.users.role, "owner"), eq(schema.users.active, true)),
      orderBy: asc(schema.users.createdAt),
    });
    if (!owner) return fail(409, "ร้านนี้ไม่มีเจ้าของที่ใช้งานอยู่");
    const admin = c.var.user!;
    const token = await createSession(db, { userId: owner.id, tenantId: tenant.id, impersonatorId: admin.id, ttlMs: IMPERSONATION_TTL_MS });
    setSessionCookie(c, token, tenantApiPath(tenant.slug), IMPERSONATION_TTL_MS);
    await adminAudit(db, admin.id, tenant.id, "admin.impersonate", { ownerId: owner.id });
    return c.json({ redirect: `${tenantAppPath(tenant.slug)}/admin` });
  })

  // ── renewal requests (payment slips)
  .get("/subscriptions", async (c) => {
    const status = c.req.query("status") === "all" ? undefined : "pending";
    const rows = await c.var.db
      .select({ ...subscriptionCols, tenantId: schema.subscriptions.tenantId, tenantName: schema.tenants.name, tenantSlug: schema.tenants.slug, paidUntil: schema.tenants.paidUntil, hasSlip: sql<number>`${schema.subscriptions.slipKey} is not null` })
      .from(schema.subscriptions)
      .innerJoin(schema.tenants, eq(schema.tenants.id, schema.subscriptions.tenantId))
      .where(status ? eq(schema.subscriptions.status, status) : undefined)
      .orderBy(desc(schema.subscriptions.createdAt))
      .limit(200);
    return c.json({ subscriptions: rows.map((r) => ({ ...r, hasSlip: !!r.hasSlip })) });
  })

  .get("/subscriptions/:id/slip", async (c) => {
    const sub = await c.var.db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.id, c.req.param("id")) });
    if (!sub?.slipKey) return c.notFound();
    const obj = await c.env.FILES.get(sub.slipKey);
    if (!obj) return c.notFound();
    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set("cache-control", "private, max-age=3600");
    headers.set("x-content-type-options", "nosniff");
    return new Response(obj.body, { headers });
  })

  .post("/subscriptions/:id/approve", async (c) => {
    const db = c.var.db;
    const { note } = await body(c, reviewSchema);
    const sub = await db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.id, c.req.param("id")) });
    if (!sub) return fail(404, "ไม่พบรายการ");
    if (sub.status !== "pending") return fail(409, "รายการนี้ถูกตรวจสอบไปแล้ว");
    const tenant = await loadTenant(db, sub.tenantId);
    const now = Date.now();
    const period = renewalPeriod(tenant.paidUntil, sub.months, now);
    const admin = c.var.user!;
    const [updated] = await db.batch([
      db
        .update(schema.subscriptions)
        .set({ status: "approved", ...period, note, reviewedBy: admin.id, reviewedAt: now })
        .where(and(eq(schema.subscriptions.id, sub.id), eq(schema.subscriptions.status, "pending")))
        .returning({ id: schema.subscriptions.id }),
      applyRenewal(db, tenant, sub.planId ?? tenant.planId ?? "", period.endsAt),
      adminAudit(db, admin.id, tenant.id, "admin.renewal.approve", { subscriptionId: sub.id, months: sub.months, amount: sub.amount }),
    ]);
    if (!updated.length) return fail(409, "รายการนี้ถูกตรวจสอบไปแล้ว");
    if (sub.amount > 0) await referralBonus(db, admin.id, tenant.id);
    return c.json({ paidUntil: period.endsAt });
  })

  .post("/subscriptions/:id/reject", async (c) => {
    const db = c.var.db;
    const { note } = await body(c, reviewSchema);
    const admin = c.var.user!;
    const res = await db
      .update(schema.subscriptions)
      .set({ status: "rejected", note, reviewedBy: admin.id, reviewedAt: Date.now() })
      .where(and(eq(schema.subscriptions.id, c.req.param("id")), eq(schema.subscriptions.status, "pending")))
      .returning({ tenantId: schema.subscriptions.tenantId });
    if (!res.length) return fail(409, "รายการนี้ถูกตรวจสอบไปแล้ว");
    await adminAudit(db, admin.id, res[0].tenantId, "admin.renewal.reject", { subscriptionId: c.req.param("id"), note });
    return c.json({ ok: true });
  })

  // ── plans
  .get("/plans", async (c) => {
    const rows = await c.var.db.select().from(schema.plans).orderBy(asc(schema.plans.priceMonthly));
    const usage = await c.var.db.select({ planId: schema.tenants.planId, n: count() }).from(schema.tenants).groupBy(schema.tenants.planId);
    return c.json({ plans: rows.map((p) => ({ ...p, tenantCount: usage.find((u) => u.planId === p.id)?.n ?? 0 })) });
  })
  .post("/plans", async (c) => {
    const input = await body(c, planSchema);
    const exists = await c.var.db.query.plans.findFirst({ where: eq(schema.plans.code, input.code) });
    if (exists) return fail(409, "รหัสแพ็กเกจนี้มีอยู่แล้ว");
    const id = newId();
    await c.var.db.insert(schema.plans).values({ id, ...input });
    return c.json({ id }, 201);
  })
  .put("/plans/:id", async (c) => {
    const input = await body(c, planSchema);
    const id = c.req.param("id");
    const dup = await c.var.db.query.plans.findFirst({ where: eq(schema.plans.code, input.code) });
    if (dup && dup.id !== id) return fail(409, "รหัสแพ็กเกจนี้มีอยู่แล้ว");
    const res = await c.var.db.update(schema.plans).set(input).where(eq(schema.plans.id, id)).returning({ id: schema.plans.id });
    if (!res.length) return fail(404, "ไม่พบแพ็กเกจ");
    return c.json({ ok: true });
  })

  // ── platform owner's LINE (new slips)
  .get("/settings/line", async (c) => {
    const line = await getPlatformLine(c.var.db);
    return c.json({
      hasToken: !!line.token,
      hasSecret: !!line.secret,
      targets: line.targets,
      webhookUrl: `${new URL(c.req.url).origin}/api/platform/line/webhook`,
      webhookStatus: await c.env.KV.get<WebhookStatus>(webhookStatusKey("platform"), "json"),
    });
  })
  .put("/settings/line", async (c) => {
    const input = await body(c, lineSettingsSchema.omit({ events: true }));
    const line = await getPlatformLine(c.var.db);
    await savePlatformLine(c.var.db, {
      token: input.token !== undefined ? input.token : line.token,
      secret: input.secret !== undefined ? input.secret : line.secret,
      targets: input.targets ?? line.targets,
    });
    return c.json({ ok: true });
  })
  .post("/settings/line/test", async (c) => {
    const line = await getPlatformLine(c.var.db);
    if (!line.token) return fail(422, "ยังไม่ได้ใส่ Channel access token");
    if (!line.targets.length) return fail(422, "ยังไม่มีผู้รับ — ส่งข้อความอะไรก็ได้หาบอทใน LINE 1 ครั้ง หรือเชิญบอทเข้ากลุ่ม");
    const res = await pushLine(line.token, line.targets, "[POS Cloud] ทดสอบการแจ้งเตือน ✅");
    if (!res.ok) return fail(422, `LINE ตอบกลับ: ${res.error}`);
    return c.json({ ok: true, sent: res.sent });
  })

  // ── where tenants pay
  .get("/settings/payment", async (c) => c.json({ payment: await getPlatformPayment(c.var.db) }))
  .put("/settings/payment", async (c) => {
    const input = await body(c, platformPaymentSchema);
    if (input.promptpayId && !isValidPromptPayId(input.promptpayId)) return fail(422, "PromptPay ID ไม่ถูกต้อง");
    await savePlatformPayment(c.var.db, input);
    return c.json({ ok: true });
  });

export const adminRoutes = new Hono<AppEnv>().route("/auth", authRoutes).route("/", protectedRoutes);
