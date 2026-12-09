// Food courts ("areas"): one set of table QR codes for several shops. A customer orders from
// every shop on one page; each shop's part becomes a normal dine-in order in that shop (its
// own kitchen, its own bill, paid at that shop). Area owners have their own accounts.
import { Hono } from "hono";
import type { Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { and, asc, eq, gte, inArray, ne } from "drizzle-orm";
import * as schema from "../../db/schema";
import {
  areaAcceptSchema,
  areaCreateSchema,
  areaInviteSchema,
  areaOrderSchema,
  areaSignupSchema,
  areaTablesSchema,
  areaTableUpdateSchema,
  areaUpdateSchema,
  loginSchema,
  RESERVED_SLUGS,
} from "../../shared/schemas";
import { bkkDateKey, bkkStartOfDay } from "../../shared/time";
import { translate } from "../../shared/i18n";
import type { AppEnv, DB } from "../env";
import { requirePerm, requireTenant } from "../middleware";
import { body, ctx, fail, newId } from "../lib/http";
import { hashPassword, randomToken, sha256, verifyPassword } from "../lib/crypto";
import { rateLimit } from "../lib/rate-limit";
import { nextCounter } from "../lib/counter";
import { sendShopLine } from "../lib/line";
import { SESSION_TTL_MS } from "../lib/session";
import { loadMenu } from "./menu";
import { fileUrl, getSettings } from "./settings";
import { clientIp, DUMMY_HASH } from "./auth";
import { notifyKitchen, priceItem, recalcOrder } from "../services/orders";
import { deductOrderStock } from "../services/stock";

export const AREA_API_PATH = "/api/area";
const AREA_COOKIE = "aid";


// ───────────── Area owner sessions ─────────────

async function startSession(c: Context<AppEnv>, accountId: string) {
  const token = randomToken();
  const now = Date.now();
  // same table as shop logins; tenant_id stays null and user_id points at area_accounts
  await c.var.db.insert(schema.sessions).values({ id: await sha256(token), userId: accountId, tenantId: null, branchId: null, expiresAt: now + SESSION_TTL_MS, createdAt: now });
  setCookie(c, AREA_COOKIE, token, { httpOnly: true, sameSite: "Lax", secure: new URL(c.req.url).protocol === "https:", path: AREA_API_PATH, maxAge: SESSION_TTL_MS / 1000 });
}

async function currentAccount(c: Context<AppEnv>) {
  const token = getCookie(c, AREA_COOKIE);
  if (!token) return null;
  const sessionId = await sha256(token);
  const row = await c.var.db
    .select({ account: schema.areaAccounts })
    .from(schema.sessions)
    .innerJoin(schema.areaAccounts, eq(schema.areaAccounts.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.id, sessionId), gte(schema.sessions.expiresAt, Date.now())))
    .get();
  return row?.account.active ? { account: row.account, sessionId } : null;
}

const requireAccount = createMiddleware<AppEnv>(async (c, next) => {
  const me = await currentAccount(c);
  if (!me) return fail(401, "กรุณาเข้าสู่ระบบ");
  const { id, name, email } = me.account;
  c.set("areaAccount", { id, name, email, sessionId: me.sessionId });
  await next();
});

const me = (c: Context<AppEnv>) => c.var.areaAccount!;

async function ownedArea(c: Context<AppEnv>) {
  const area = await c.var.db.query.areas.findFirst({ where: and(eq(schema.areas.id, c.req.param("id") ?? ""), eq(schema.areas.ownerId, me(c).id)) });
  return area ?? fail(404, "ไม่พบพื้นที่นี้");
}

async function assertSlugFree(db: DB, slug: string) {
  if (RESERVED_SLUGS.includes(slug)) fail(409, "ชื่อนี้สงวนไว้");
  if (await db.query.areas.findFirst({ where: eq(schema.areas.slug, slug) })) fail(409, "ชื่อ URL นี้ถูกใช้แล้ว");
}

const tableToken = () => randomToken(18);

// ───────────── Area owner console: /api/area ─────────────

const consoleRoutes = new Hono<AppEnv>()
  .use(requireAccount)
  .get("/me", async (c) => {
    const areas = await c.var.db.select().from(schema.areas).where(eq(schema.areas.ownerId, me(c).id)).orderBy(asc(schema.areas.createdAt));
    const { id, name, email } = me(c);
    return c.json({ account: { id, name, email }, areas });
  })
  .post("/areas", async (c) => {
    const input = await body(c, areaCreateSchema);
    await assertSlugFree(c.var.db, input.slug);
    const id = newId();
    await c.var.db.insert(schema.areas).values({ id, ownerId: me(c).id, slug: input.slug, name: input.name, createdAt: Date.now() });
    return c.json({ id }, 201);
  })

  /** The area with its shops (and today's sales through the area QR) and its tables. */
  .get("/areas/:id", async (c) => {
    const area = await ownedArea(c);
    const db = c.var.db;
    const [members, tables] = await Promise.all([
      db
        .select({ id: schema.areaShops.id, tenantId: schema.areaShops.tenantId, status: schema.areaShops.status, joinedAt: schema.areaShops.joinedAt, slug: schema.tenants.slug, name: schema.tenantSettings.shopName })
        .from(schema.areaShops)
        .innerJoin(schema.tenants, eq(schema.tenants.id, schema.areaShops.tenantId))
        .innerJoin(schema.tenantSettings, eq(schema.tenantSettings.tenantId, schema.areaShops.tenantId))
        .where(eq(schema.areaShops.areaId, area.id))
        .orderBy(asc(schema.areaShops.sort), asc(schema.areaShops.createdAt)),
      db.select().from(schema.areaTables).where(eq(schema.areaTables.areaId, area.id)).orderBy(asc(schema.areaTables.sort), asc(schema.areaTables.createdAt)),
    ]);
    const today = new Map<string, { orders: number; sales: number }>();
    if (tables.length) {
      const rows = await db
        .select({ tenantId: schema.orders.tenantId, total: schema.orders.total })
        .from(schema.orders)
        .where(and(inArray(schema.orders.areaTableId, tables.map((t) => t.id)), ne(schema.orders.status, "void"), gte(schema.orders.createdAt, bkkStartOfDay(Date.now()))));
      for (const r of rows) {
        const s = today.get(r.tenantId) ?? { orders: 0, sales: 0 };
        s.orders += 1;
        s.sales += r.total;
        today.set(r.tenantId, s);
      }
    }
    return c.json({
      area,
      shops: members.map((m) => ({ ...m, today: today.get(m.tenantId) ?? { orders: 0, sales: 0 } })),
      tables: tables.map(({ createdAt: _c, ...t }) => t),
    });
  })
  .patch("/areas/:id", async (c) => {
    const area = await ownedArea(c);
    const input = await body(c, areaUpdateSchema);
    await c.var.db.update(schema.areas).set(input).where(eq(schema.areas.id, area.id));
    return c.json({ ok: true });
  })

  /** Invites a shop by its web address; the shop accepts in its own settings. */
  .post("/areas/:id/shops", async (c) => {
    const area = await ownedArea(c);
    const { slug } = await body(c, areaInviteSchema);
    const db = c.var.db;
    const tenant = await db.query.tenants.findFirst({ where: eq(schema.tenants.slug, slug) });
    if (!tenant || tenant.status === "suspended") return fail(404, "ไม่พบร้านค้านี้");
    const exists = await db.query.areaShops.findFirst({ where: and(eq(schema.areaShops.areaId, area.id), eq(schema.areaShops.tenantId, tenant.id)) });
    if (exists) return fail(409, "ร้านนี้อยู่ในพื้นที่แล้ว");
    const now = Date.now();
    await db.insert(schema.areaShops).values({ id: newId(), areaId: area.id, tenantId: tenant.id, sort: now % 1_000_000, createdAt: now });
    c.executionCtx.waitUntil(sendShopLine(db, tenant.id, "qr_order", "{0} ชวนร้านเข้าร่วมศูนย์อาหาร — ตอบรับได้ที่ ตั้งค่า > ศูนย์อาหาร", [area.name]).catch(() => false));
    return c.json({ ok: true }, 201);
  })
  .delete("/areas/:id/shops/:shopId", async (c) => {
    const area = await ownedArea(c);
    await c.var.db.delete(schema.areaShops).where(and(eq(schema.areaShops.id, c.req.param("shopId")), eq(schema.areaShops.areaId, area.id)));
    return c.json({ ok: true });
  })

  .post("/areas/:id/tables", async (c) => {
    const area = await ownedArea(c);
    const { names } = await body(c, areaTablesSchema);
    const now = Date.now();
    await c.var.db.insert(schema.areaTables).values(names.map((name, i) => ({ id: newId(), areaId: area.id, name, qrToken: tableToken(), sort: now + i, createdAt: now })));
    return c.json({ ok: true }, 201);
  })
  .patch("/areas/:id/tables/:tableId", async (c) => {
    const area = await ownedArea(c);
    const { regenerate, ...input } = await body(c, areaTableUpdateSchema);
    await c.var.db
      .update(schema.areaTables)
      .set({ ...input, ...(regenerate ? { qrToken: tableToken() } : {}) })
      .where(and(eq(schema.areaTables.id, c.req.param("tableId")), eq(schema.areaTables.areaId, area.id)));
    return c.json({ ok: true });
  })
  .delete("/areas/:id/tables/:tableId", async (c) => {
    const area = await ownedArea(c);
    await c.var.db.delete(schema.areaTables).where(and(eq(schema.areaTables.id, c.req.param("tableId")), eq(schema.areaTables.areaId, area.id)));
    return c.json({ ok: true });
  })
  .post("/logout", async (c) => {
    await c.var.db.delete(schema.sessions).where(eq(schema.sessions.id, me(c).sessionId));
    deleteCookie(c, AREA_COOKIE, { path: AREA_API_PATH });
    return c.json({ ok: true });
  });

export const areaRoutes = new Hono<AppEnv>()
  .post("/signup", async (c) => {
    const input = await body(c, areaSignupSchema);
    await rateLimit(c.env, `area-signup:${clientIp(c.req.raw)}`, 5, 3600);
    const db = c.var.db;
    if (await db.query.areaAccounts.findFirst({ where: eq(schema.areaAccounts.email, input.email) })) fail(409, "อีเมลนี้มีบัญชีแล้ว — เข้าสู่ระบบแทน");
    await assertSlugFree(db, input.slug);
    const now = Date.now();
    const accountId = newId();
    await db.batch([
      db.insert(schema.areaAccounts).values({ id: accountId, email: input.email, name: input.ownerName, passwordHash: await hashPassword(input.password), createdAt: now }),
      db.insert(schema.areas).values({ id: newId(), ownerId: accountId, slug: input.slug, name: input.name, createdAt: now }),
    ]);
    await startSession(c, accountId);
    return c.json({ ok: true }, 201);
  })
  .post("/login", async (c) => {
    const input = await body(c, loginSchema);
    await rateLimit(c.env, `area-login:${clientIp(c.req.raw)}`, 10, 600);
    const account = await c.var.db.query.areaAccounts.findFirst({ where: eq(schema.areaAccounts.email, input.email) });
    const ok = await verifyPassword(input.password, account?.passwordHash ?? DUMMY_HASH);
    if (!account || !ok || !account.active) return fail(401, "อีเมลหรือรหัสผ่านไม่ถูกต้อง");
    await startSession(c, account.id);
    return c.json({ ok: true });
  })
  .get("/session", async (c) => {
    const me = await currentAccount(c);
    return c.json({ signedIn: !!me });
  })
  .route("/", consoleRoutes);

// ───────────── Customer page: /api/area-public/:slug/t/:token ─────────────

async function areaTableFor(c: Context<AppEnv>) {
  const token = c.req.param("token") ?? "";
  if (token.length < 16) return fail(404, "ไม่พบโต๊ะ");
  const area = await c.var.db.query.areas.findFirst({ where: eq(schema.areas.slug, c.req.param("slug") ?? "") });
  if (!area || !area.active) return fail(404, "ไม่พบพื้นที่นี้");
  const table = await c.var.db.query.areaTables.findFirst({ where: and(eq(schema.areaTables.areaId, area.id), eq(schema.areaTables.qrToken, token), eq(schema.areaTables.active, true)) });
  if (!table) return fail(404, "QR นี้ใช้ไม่ได้แล้ว กรุณาเรียกพนักงาน");
  return { area, table };
}

/** Shops that accepted and can take orders, in the area's order. */
async function activeShops(db: DB, areaId: string) {
  const rows = await db
    .select({ tenantId: schema.areaShops.tenantId, branchId: schema.areaShops.branchId, status: schema.tenants.status })
    .from(schema.areaShops)
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.areaShops.tenantId))
    .where(and(eq(schema.areaShops.areaId, areaId), eq(schema.areaShops.status, "active")))
    .orderBy(asc(schema.areaShops.sort), asc(schema.areaShops.createdAt));
  return rows.filter((r): r is typeof r & { branchId: string } => !!r.branchId && r.status !== "suspended");
}

const openAreaOrder = (db: DB, tenantId: string, areaTableId: string) =>
  db.query.orders.findFirst({
    where: and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.areaTableId, areaTableId), eq(schema.orders.status, "open")),
    orderBy: asc(schema.orders.createdAt),
  });

export const areaPublicRoutes = new Hono<AppEnv>()
  /** Every shop's menu plus what this table has ordered from each shop. */
  .get("/:slug/t/:token", async (c) => {
    const { area, table } = await areaTableFor(c);
    const db = c.var.db;
    const shops = await Promise.all(
      (await activeShops(db, area.id)).map(async (s) => {
        const [settings, menu, order] = await Promise.all([getSettings(db, s.tenantId), loadMenu(db, s.tenantId, c.env), openAreaOrder(db, s.tenantId, table.id)]);
        const items = order
          ? await db
              .select({ name: schema.orderItems.name, nameEn: schema.orderItems.nameEn, variantName: schema.orderItems.variantName, variantNameEn: schema.orderItems.variantNameEn, qty: schema.orderItems.qty, lineTotal: schema.orderItems.lineTotal, kitchenStatus: schema.orderItems.kitchenStatus })
              .from(schema.orderItems)
              .where(and(eq(schema.orderItems.orderId, order.id), ne(schema.orderItems.kitchenStatus, "void")))
              .orderBy(asc(schema.orderItems.updatedAt))
          : [];
        return {
          id: s.tenantId,
          name: settings.shopName,
          logoUrl: fileUrl(settings.logoKey),
          primaryColor: settings.primaryColor,
          menu: {
            categories: menu.categories.filter((x) => x.active),
            products: menu.products.filter((p) => p.active).map(({ sku: _sku, ...p }) => p),
            modifierGroups: menu.modifierGroups,
          },
          order: order ? { orderNo: order.orderNo, total: order.total, items } : null,
        };
      }),
    );
    return c.json({ area: { name: area.name }, table: { name: table.name }, shops });
  })

  /** Splits the cart by shop and adds each part to that shop's open order for this table. */
  .post("/:slug/t/:token/items", async (c) => {
    const { area, table } = await areaTableFor(c);
    const { items } = await body(c, areaOrderSchema);
    await rateLimit(c.env, `area-qr:${table.id}`, 15, 60);
    const db = c.var.db;
    const shops = new Map((await activeShops(db, area.id)).map((s) => [s.tenantId, s]));

    // price everything first so a bad line rejects the whole submission
    const byShop = new Map<string, Awaited<ReturnType<typeof priceItem>>[]>();
    for (const { shopId, ...it } of items) {
      if (!shops.has(shopId)) return fail(409, "ร้านนี้ไม่ได้รับออเดอร์ในพื้นที่นี้แล้ว");
      const priced = await priceItem(db, shopId, it);
      byShop.set(shopId, [...(byShop.get(shopId) ?? []), priced]);
    }

    // every shop must be able to take a dine-in order before anything is written
    const plan = [];
    for (const [tenantId, priced] of byShop) {
      const settings = await getSettings(db, tenantId);
      const existing = await openAreaOrder(db, tenantId, table.id);
      const channel = existing
        ? null
        : await db.query.channels.findFirst({
            where: and(eq(schema.channels.tenantId, tenantId), eq(schema.channels.type, "dine_in"), eq(schema.channels.active, true)),
            orderBy: asc(schema.channels.sort),
          });
      if (!existing && !channel) return fail(409, "ร้านยังไม่เปิดช่องทางทานที่ร้าน");
      plan.push({ tenantId, priced, settings, existing, channel });
    }

    const results = [];
    for (const { tenantId, priced, settings, existing, channel } of plan) {
      const shop = shops.get(tenantId)!;
      let order = existing;
      if (!order) {
        const now = Date.now();
        const seq = await nextCounter(c.env.DB, tenantId, `order:${shop.branchId}:${bkkDateKey(now)}`);
        const id = newId();
        await db.insert(schema.orders).values({
          id,
          tenantId,
          branchId: shop.branchId,
          orderNo: String(seq).padStart(3, "0"),
          channelId: channel!.id,
          channelType: "dine_in",
          areaTableId: table.id,
          customerName: `🏬 ${translate(settings.language, "โต๊ะ {0}", [table.name])}`,
          note: area.name,
          createdBy: "qr",
          createdAt: now,
        });
        order = (await db.query.orders.findFirst({ where: eq(schema.orders.id, id) }))!;
      }
      const now = Date.now();
      // a shop that turned its own QR ordering off still gets area orders, confirmed by staff
      const auto = settings.qrMode === "auto";
      await db.insert(schema.orderItems).values(
        priced.map((p) => ({ id: newId(), tenantId, orderId: order.id, ...p, source: "qr" as const, kitchenStatus: auto ? ("sent" as const) : ("new" as const), sentAt: auto ? now : null, updatedAt: now })),
      );
      await recalcOrder(db, order);
      if (auto && settings.stockDeductOn === "send") {
        const crossed = await deductOrderStock(db, order, "qr");
        if (crossed.length) c.executionCtx.waitUntil(sendShopLine(db, tenantId, "low_stock", "วัตถุดิบใกล้หมด: {0}", [crossed.map((x) => x.name).join(", ")]).catch(() => false));
      }
      notifyKitchen(c, shop.branchId, { type: "items", orderId: order.id }, tenantId);
      c.executionCtx.waitUntil(
        sendShopLine(db, tenantId, "qr_order", "ออเดอร์ศูนย์อาหาร {0} โต๊ะ {1}: {2}", [area.name, table.name, priced.map((p) => `${p.name} ×${p.qty}`).join(", ")]).catch(() => false),
      );
      results.push({ shopId: tenantId, orderNo: order.orderNo, sentToKitchen: auto });
    }
    return c.json({ ok: true, orders: results }, 201);
  });

// ───────────── Shop side: /api/t/:slug/areas ─────────────

export const shopAreaRoutes = new Hono<AppEnv>()
  .use(requireTenant, requirePerm("settings.manage"))
  .get("/", async (c) => {
    const { tenantId } = ctx(c);
    const rows = await c.var.db
      .select({ id: schema.areaShops.id, status: schema.areaShops.status, branchId: schema.areaShops.branchId, areaName: schema.areas.name, areaSlug: schema.areas.slug, ownerName: schema.areaAccounts.name })
      .from(schema.areaShops)
      .innerJoin(schema.areas, eq(schema.areas.id, schema.areaShops.areaId))
      .innerJoin(schema.areaAccounts, eq(schema.areaAccounts.id, schema.areas.ownerId))
      .where(eq(schema.areaShops.tenantId, tenantId))
      .orderBy(asc(schema.areaShops.createdAt));
    return c.json({ areas: rows });
  })
  .post("/:id/accept", async (c) => {
    const { tenantId } = ctx(c);
    const { branchId } = await body(c, areaAcceptSchema);
    const branch = await c.var.db.query.branches.findFirst({ where: and(eq(schema.branches.id, branchId), eq(schema.branches.tenantId, tenantId), eq(schema.branches.active, true)) });
    if (!branch) return fail(404, "ไม่พบสาขา");
    await c.var.db
      .update(schema.areaShops)
      .set({ status: "active", branchId, joinedAt: Date.now() })
      .where(and(eq(schema.areaShops.id, c.req.param("id")), eq(schema.areaShops.tenantId, tenantId)));
    return c.json({ ok: true });
  })
  .delete("/:id", async (c) => {
    const { tenantId } = ctx(c);
    await c.var.db.delete(schema.areaShops).where(and(eq(schema.areaShops.id, c.req.param("id")), eq(schema.areaShops.tenantId, tenantId)));
    return c.json({ ok: true });
  });
