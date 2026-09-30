import { Hono } from "hono";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { channelPricesSchema, channelSchema, tableSchema, zoneSchema } from "../../shared/schemas";
import { runBatch } from "../lib/batch";
import type { AppEnv } from "../env";
import { requirePerm, requireTenant, requireUser } from "../middleware";
import { body, ctx, fail, newId } from "../lib/http";
import { randomToken } from "../lib/crypto";

export const floorRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser)
  /** Zones and tables of the current branch, each table with its open order (if any). */
  .get("/", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const db = c.var.db;
    const [zones, tables, open] = await db.batch([
      db.select().from(schema.zones).where(and(eq(schema.zones.tenantId, tenantId), eq(schema.zones.branchId, branchId))).orderBy(asc(schema.zones.sort)),
      db.select().from(schema.diningTables).where(and(eq(schema.diningTables.tenantId, tenantId), eq(schema.diningTables.branchId, branchId))).orderBy(asc(schema.diningTables.sort)),
      db
        .select({ id: schema.orders.id, tableId: schema.orders.tableId, orderNo: schema.orders.orderNo, total: schema.orders.total, createdAt: schema.orders.createdAt })
        .from(schema.orders)
        .where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.branchId, branchId), eq(schema.orders.status, "open"))),
    ]);
    // QR items still waiting for staff to confirm ("confirm" mode)
    const pending = open.length
      ? await db
          .select({ orderId: schema.orderItems.orderId, n: sql<number>`count(*)` })
          .from(schema.orderItems)
          .where(and(inArray(schema.orderItems.orderId, open.map((o) => o.id)), eq(schema.orderItems.source, "qr"), eq(schema.orderItems.kitchenStatus, "new")))
          .groupBy(schema.orderItems.orderId)
      : [];
    return c.json({
      zones,
      tables: tables.map((t) => {
        // a split bill leaves several open bills on one table
        const bills = open
          .filter((x) => x.tableId === t.id)
          .sort((a, b) => a.createdAt - b.createdAt)
          .map((o) => ({ ...o, pendingQr: Number(pending.find((p) => p.orderId === o.id)?.n ?? 0) }));
        return { ...t, openOrder: bills[0] ?? null, openOrders: bills };
      }),
    });
  })

  .post("/zones", requirePerm("tables.manage"), async (c) => {
    const { tenantId, branchId } = ctx(c);
    const input = await body(c, zoneSchema);
    const id = newId();
    await c.var.db.insert(schema.zones).values({ id, tenantId, branchId, ...input });
    return c.json({ id }, 201);
  })
  .put("/zones/:id", requirePerm("tables.manage"), async (c) => {
    const { tenantId } = ctx(c);
    const input = await body(c, zoneSchema);
    const res = await c.var.db
      .update(schema.zones)
      .set(input)
      .where(and(eq(schema.zones.id, c.req.param("id")), eq(schema.zones.tenantId, tenantId)))
      .returning({ id: schema.zones.id });
    if (!res.length) fail(404, "ไม่พบโซน");
    return c.json({ ok: true });
  })
  .delete("/zones/:id", requirePerm("tables.manage"), async (c) => {
    const { tenantId } = ctx(c);
    const id = c.req.param("id");
    await c.var.db.batch([
      c.var.db.update(schema.diningTables).set({ zoneId: null }).where(and(eq(schema.diningTables.tenantId, tenantId), eq(schema.diningTables.zoneId, id))),
      c.var.db.delete(schema.zones).where(and(eq(schema.zones.id, id), eq(schema.zones.tenantId, tenantId))),
    ]);
    return c.json({ ok: true });
  })

  .post("/tables", requirePerm("tables.manage"), async (c) => {
    const { tenantId, branchId } = ctx(c);
    const input = await body(c, tableSchema);
    const id = newId();
    await c.var.db.insert(schema.diningTables).values({ id, tenantId, branchId, ...input });
    return c.json({ id }, 201);
  })
  .put("/tables/:id", requirePerm("tables.manage"), async (c) => {
    const { tenantId } = ctx(c);
    const input = await body(c, tableSchema);
    const res = await c.var.db
      .update(schema.diningTables)
      .set(input)
      .where(and(eq(schema.diningTables.id, c.req.param("id")), eq(schema.diningTables.tenantId, tenantId)))
      .returning({ id: schema.diningTables.id });
    if (!res.length) fail(404, "ไม่พบโต๊ะ");
    return c.json({ ok: true });
  })
  /** Creates (or replaces, invalidating printed codes) the table's QR ordering token. */
  .post("/tables/:id/qr", requirePerm("tables.manage"), async (c) => {
    const { tenantId } = ctx(c);
    const token = randomToken(18);
    const res = await c.var.db
      .update(schema.diningTables)
      .set({ qrToken: token })
      .where(and(eq(schema.diningTables.id, c.req.param("id")), eq(schema.diningTables.tenantId, tenantId)))
      .returning({ id: schema.diningTables.id });
    if (!res.length) return fail(404, "ไม่พบโต๊ะ");
    return c.json({ qrToken: token });
  })
  .delete("/tables/:id", requirePerm("tables.manage"), async (c) => {
    const { tenantId } = ctx(c);
    await c.var.db
      .delete(schema.diningTables)
      .where(and(eq(schema.diningTables.id, c.req.param("id")), eq(schema.diningTables.tenantId, tenantId)));
    return c.json({ ok: true });
  });

export const channelRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser)
  .get("/", async (c) => {
    const tenantId = c.var.tenant!.id;
    const [rows, prices] = await c.var.db.batch([
      c.var.db.select().from(schema.channels).where(eq(schema.channels.tenantId, tenantId)).orderBy(asc(schema.channels.sort)),
      c.var.db.select().from(schema.channelPrices).where(eq(schema.channelPrices.tenantId, tenantId)),
    ]);
    // cached on the device, so quick sale prices delivery orders the same way offline
    return c.json({
      channels: rows.map((ch) => ({
        ...ch,
        prices: Object.fromEntries(prices.filter((p) => p.channelId === ch.id).map((p) => [p.productId, p.price])),
      })),
    });
  })
  /** Replaces the channel's set prices per dish (dishes left out follow the markup). */
  .put("/:id/prices", requirePerm("settings.manage"), async (c) => {
    const { prices } = await body(c, channelPricesSchema);
    const tenantId = c.var.tenant!.id;
    const id = c.req.param("id");
    const db = c.var.db;
    const channel = await db.query.channels.findFirst({ where: and(eq(schema.channels.id, id), eq(schema.channels.tenantId, tenantId)) });
    if (!channel) return fail(404, "ไม่พบช่องทาง");
    const ids = [...new Set(prices.map((p) => p.productId))];
    if (ids.length) {
      const owned = await db.select({ id: schema.products.id }).from(schema.products).where(and(eq(schema.products.tenantId, tenantId), inArray(schema.products.id, ids)));
      if (owned.length !== ids.length) return fail(422, "เมนูไม่ถูกต้อง");
    }
    const unique = [...new Map(prices.map((p) => [p.productId, p.price])).entries()];
    const inserts = [];
    for (let i = 0; i < unique.length; i += 20) {
      inserts.push(db.insert(schema.channelPrices).values(unique.slice(i, i + 20).map(([productId, price]) => ({ tenantId, channelId: id, productId, price }))));
    }
    await runBatch(db, [db.delete(schema.channelPrices).where(eq(schema.channelPrices.channelId, id)), ...inserts]);
    return c.json({ ok: true });
  })
  .post("/", requirePerm("settings.manage"), async (c) => {
    const input = await body(c, channelSchema);
    const id = newId();
    await c.var.db.insert(schema.channels).values({ id, tenantId: c.var.tenant!.id, ...input });
    return c.json({ id }, 201);
  })
  .put("/:id", requirePerm("settings.manage"), async (c) => {
    const input = await body(c, channelSchema);
    const res = await c.var.db
      .update(schema.channels)
      .set(input)
      .where(and(eq(schema.channels.id, c.req.param("id")), eq(schema.channels.tenantId, c.var.tenant!.id)))
      .returning({ id: schema.channels.id });
    if (!res.length) fail(404, "ไม่พบช่องทาง");
    return c.json({ ok: true });
  });
