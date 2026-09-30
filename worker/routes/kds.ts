import { Hono } from "hono";
import { z } from "zod";
import { and, asc, eq, gte, inArray, ne } from "drizzle-orm";
import * as schema from "../../db/schema";
import { DAY_MS } from "../../shared/time";
import type { AppEnv } from "../env";
import { requireActiveTenant, requireFeature, requirePerm, requireTenant, requireUser } from "../middleware";
import { body, ctx, fail } from "../lib/http";
import { kitchenStub } from "../kitchen-hub";
import { notifyKitchen } from "../services/orders";
import { notifyOrderReady } from "../services/line-bot";
import { orderStage } from "../../shared/line-bot";

const ACTIVE = ["sent", "preparing", "ready"] as const;
const statusSchema = z.object({ status: z.enum(["preparing", "ready", "served"]) });

export const kdsRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("kds"))

  // WebSocket for realtime updates (used by both KDS and POS screens).
  .get("/ws", async (c) => {
    const { tenantId, branchId } = ctx(c);
    if (c.req.header("upgrade") !== "websocket") return fail(400, "Expected WebSocket");
    return kitchenStub(c.env, tenantId, branchId).fetch(c.req.raw);
  })

  .get("/", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const station = c.req.query("station");
    const db = c.var.db;
    const rows = await db
      .select({
        item: schema.orderItems,
        orderNo: schema.orders.orderNo,
        channelType: schema.orders.channelType,
        customerName: schema.orders.customerName,
        tableName: schema.diningTables.name,
        channelName: schema.channels.name,
      })
      .from(schema.orderItems)
      .innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId))
      .leftJoin(schema.diningTables, eq(schema.diningTables.id, schema.orders.tableId))
      .leftJoin(schema.channels, eq(schema.channels.id, schema.orders.channelId))
      .where(
        and(
          eq(schema.orderItems.tenantId, tenantId),
          eq(schema.orders.branchId, branchId),
          ne(schema.orders.status, "void"),
          inArray(schema.orderItems.kitchenStatus, [...ACTIVE]),
          gte(schema.orders.createdAt, Date.now() - DAY_MS),
          station === "kitchen" || station === "bar" ? eq(schema.orderItems.station, station) : undefined,
        ),
      )
      .orderBy(asc(schema.orderItems.sentAt));
    return c.json({ items: rows.map(({ item, ...o }) => ({ ...item, ...o })) });
  })

  .post("/items/:id/status", requireActiveTenant, async (c) => {
    const { tenantId, branchId } = ctx(c);
    const { status } = await body(c, statusSchema);
    const res = await c.var.db
      .update(schema.orderItems)
      .set({ kitchenStatus: status, updatedAt: Date.now() })
      .where(
        and(
          eq(schema.orderItems.id, c.req.param("id")),
          eq(schema.orderItems.tenantId, tenantId),
          inArray(schema.orderItems.kitchenStatus, [...ACTIVE]),
        ),
      )
      .returning({ orderId: schema.orderItems.orderId });
    if (!res.length) return fail(404, "ไม่พบรายการ");
    notifyKitchen(c, branchId, { type: "items", orderId: res[0].orderId });
    if (status === "ready") notifyOrderReady(c, res[0].orderId);
    return c.json({ ok: true });
  })

  /** Bump every active item of an order (optionally one station) to a status. */
  .post("/orders/:orderId/status", requireActiveTenant, async (c) => {
    const { tenantId, branchId } = ctx(c);
    const { status } = await body(c, statusSchema);
    const station = c.req.query("station");
    const orderId = c.req.param("orderId");
    await c.var.db
      .update(schema.orderItems)
      .set({ kitchenStatus: status, updatedAt: Date.now() })
      .where(
        and(
          eq(schema.orderItems.orderId, orderId),
          eq(schema.orderItems.tenantId, tenantId),
          inArray(schema.orderItems.kitchenStatus, [...ACTIVE]),
          station === "kitchen" || station === "bar" ? eq(schema.orderItems.station, station) : undefined,
        ),
      );
    notifyKitchen(c, branchId, { type: "items", orderId });
    if (status === "ready") notifyOrderReady(c, orderId);
    return c.json({ ok: true });
  })

  /** Order numbers for the customer-facing queue screen: being made and ready to collect. */
  .get("/queue", requireFeature("queue"), async (c) => {
    const { tenantId, branchId } = ctx(c);
    const rows = await c.var.db
      .select({ orderId: schema.orders.id, orderNo: schema.orders.orderNo, status: schema.orderItems.kitchenStatus, updatedAt: schema.orderItems.updatedAt })
      .from(schema.orderItems)
      .innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId))
      .where(
        and(
          eq(schema.orders.tenantId, tenantId),
          eq(schema.orders.branchId, branchId),
          ne(schema.orders.status, "void"),
          // dine-in food is brought to the table; the queue is for pick-up orders
          ne(schema.orders.channelType, "dine_in"),
          gte(schema.orders.createdAt, Date.now() - DAY_MS),
        ),
      )
      .orderBy(asc(schema.orders.createdAt));
    const byOrder = new Map<string, { orderNo: string; statuses: string[]; at: number }>();
    for (const r of rows) {
      const o = byOrder.get(r.orderId) ?? { orderNo: r.orderNo, statuses: [], at: 0 };
      o.statuses.push(r.status);
      o.at = Math.max(o.at, r.updatedAt);
      byOrder.set(r.orderId, o);
    }
    const list = [...byOrder.values()].map((o) => ({ orderNo: o.orderNo, stage: orderStage(o.statuses), at: o.at }));
    return c.json({
      preparing: list.filter((o) => o.stage === "received" || o.stage === "preparing").map((o) => o.orderNo),
      // most recently ready first
      ready: list.filter((o) => o.stage === "ready").sort((a, b) => b.at - a.at).map((o) => o.orderNo),
    });
  });
