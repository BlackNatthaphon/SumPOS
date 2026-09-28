import { Hono } from "hono";
import { z } from "zod";
import { and, asc, eq, gte, inArray, ne } from "drizzle-orm";
import * as schema from "../../db/schema";
import { DAY_MS } from "../../shared/time";
import type { AppEnv } from "../env";
import { requireActiveTenant, requirePerm, requireTenant, requireUser } from "../middleware";
import { body, ctx, fail } from "../lib/http";
import { kitchenStub } from "../kitchen-hub";
import { notifyKitchen } from "../services/orders";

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
    return c.json({ ok: true });
  });
