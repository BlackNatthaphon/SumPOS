import type { Context } from "hono";
import { and, eq, inArray, ne } from "drizzle-orm";
import * as schema from "../../db/schema";
import { computeTotals } from "../../shared/pricing";
import type { AppEnv, DB } from "../env";
import { fail } from "../lib/http";
import { kitchenStub, type KitchenEvent } from "../kitchen-hub";
import { getSettings } from "../routes/settings";

export type Order = typeof schema.orders.$inferSelect;

export async function loadOrder(db: DB, tenantId: string, orderId: string) {
  const order = await db.query.orders.findFirst({
    where: and(eq(schema.orders.id, orderId), eq(schema.orders.tenantId, tenantId)),
  });
  if (!order) return fail(404, "ไม่พบออเดอร์");
  return order;
}

export async function loadOrderDetail(db: DB, tenantId: string, orderId: string) {
  const order = await loadOrder(db, tenantId, orderId);
  const [items, payments, table, channel] = await db.batch([
    db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId)).orderBy(schema.orderItems.updatedAt),
    db.select().from(schema.payments).where(eq(schema.payments.orderId, orderId)),
    db.select({ name: schema.diningTables.name }).from(schema.diningTables).where(eq(schema.diningTables.id, order.tableId ?? "")),
    db.select().from(schema.channels).where(eq(schema.channels.id, order.channelId)),
  ]);
  return { ...order, tableName: table[0]?.name ?? null, channel: channel[0] ?? null, items, payments };
}

export function assertOpen(order: Order) {
  if (order.status !== "open") fail(409, "ออเดอร์นี้ปิดไปแล้ว");
}

/** Recomputes and stores the order totals from its non-void items. */
export async function recalcOrder(db: DB, order: Order) {
  const [settings, channel, items] = await Promise.all([
    getSettings(db, order.tenantId),
    db.query.channels.findFirst({ where: eq(schema.channels.id, order.channelId) }),
    db
      .select({ lineTotal: schema.orderItems.lineTotal })
      .from(schema.orderItems)
      .where(and(eq(schema.orderItems.orderId, order.id), ne(schema.orderItems.kitchenStatus, "void"))),
  ]);
  const totals = computeTotals({
    lineTotals: items.map((i) => i.lineTotal),
    discount: order.discount,
    channelType: order.channelType,
    vatMode: settings.vatMode,
    vatRate: settings.vatRate,
    serviceChargeRate: settings.serviceChargeRate,
    gpRate: channel?.gpRate ?? 0,
  });
  await db.update(schema.orders).set(totals).where(eq(schema.orders.id, order.id));
  return totals;
}

/** Marks every not-yet-sent item of an order as sent to the kitchen. Returns how many. */
export async function sendNewItems(db: DB, orderId: string) {
  const now = Date.now();
  const rows = await db
    .update(schema.orderItems)
    .set({ kitchenStatus: "sent", sentAt: now, updatedAt: now })
    .where(and(eq(schema.orderItems.orderId, orderId), inArray(schema.orderItems.kitchenStatus, ["new"])))
    .returning({ id: schema.orderItems.id });
  return rows.length;
}

/** Fire-and-forget realtime notification to POS/KDS screens of the branch. */
export function notifyKitchen(c: Context<AppEnv>, branchId: string, event: KitchenEvent) {
  const tenantId = c.var.tenant!.id;
  c.executionCtx.waitUntil(kitchenStub(c.env, tenantId, branchId).broadcast(event).catch(() => {}));
}
