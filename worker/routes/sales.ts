import { Hono } from "hono";
import { and, eq, isNull } from "drizzle-orm";
import * as schema from "../../db/schema";
import { saleProblem, saleSchema } from "../../shared/sale";
import { bkkDateKey, DAY_MS } from "../../shared/time";
import type { AppEnv } from "../env";
import { requirePerm, requireTenant, requireUser } from "../middleware";
import { body, ctx, fail, newId } from "../lib/http";
import { nextCounter } from "../lib/counter";
import { auditLog } from "../lib/audit";
import { alertLowStock, notifyKitchen } from "../services/orders";
import { deductOrderStock } from "../services/stock";

const MAX_AGE_MS = 30 * DAY_MS;
const CLOCK_SKEW_MS = 10 * 60 * 1000;

/**
 * Device-built quick sales (online or queued offline). Not behind requireActiveTenant:
 * a sale made while the subscription was valid must still sync after it lapses.
 */
export const salesRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("pos"))

  .post("/", async (c) => {
    const { tenant, tenantId, branchId, user } = ctx(c);
    const sale = await body(c, saleSchema);
    const db = c.var.db;

    // idempotent: the device retries until it gets a 2xx
    const existing = await db.query.orders.findFirst({ where: eq(schema.orders.id, sale.id) });
    if (existing) {
      if (existing.tenantId !== tenantId) return fail(409, "รหัสบิลซ้ำ");
      return c.json({ id: existing.id, receiptNo: existing.receiptNo, duplicate: true });
    }

    const problem = saleProblem(sale);
    if (problem) return fail(422, problem);
    const now = Date.now();
    if (sale.paidAt > now + CLOCK_SKEW_MS || sale.paidAt < now - MAX_AGE_MS || sale.createdAt > sale.paidAt) {
      return fail(422, "เวลาของบิลไม่ถูกต้อง (ตรวจนาฬิกาเครื่อง)");
    }
    if (sale.paidAt > tenant.paidUntil + CLOCK_SKEW_MS) return fail(402, "แพ็กเกจหมดอายุ กรุณาต่ออายุ");

    const channel = await db.query.channels.findFirst({ where: and(eq(schema.channels.id, sale.channelId), eq(schema.channels.tenantId, tenantId)) });
    if (!channel) return fail(422, "ช่องทางการขายไม่ถูกต้อง");
    if (sale.payment.method === "delivery" && channel.type !== "delivery") return fail(422, "ออเดอร์นี้ไม่ใช่ Delivery");
    let tableId: string | null = null;
    if (sale.tableId) {
      const t = await db.query.diningTables.findFirst({ where: and(eq(schema.diningTables.id, sale.tableId), eq(schema.diningTables.tenantId, tenantId)) });
      tableId = t?.id ?? null;
    }

    // attach to the shift the device had open, if still open; otherwise the branch's open shift
    const openShift = (id: string | null) =>
      db.query.shifts.findFirst({
        where: and(eq(schema.shifts.tenantId, tenantId), eq(schema.shifts.branchId, branchId), isNull(schema.shifts.closedAt), id ? eq(schema.shifts.id, id) : undefined),
      });
    const shift = (sale.shiftId ? await openShift(sale.shiftId) : null) ?? (await openShift(null));

    const month = bkkDateKey(sale.paidAt).slice(2, 6);
    const seq = await nextCounter(c.env.DB, tenantId, `receipt:${branchId}:${month}`);
    const receiptNo = `R${month}-${String(seq).padStart(5, "0")}`;
    // live sales go to the kitchen; ones synced later were already made while offline
    const kitchenStatus: "sent" | "served" = sale.live ? "sent" : "served";

    await db.batch([
      db.insert(schema.orders).values({
        id: sale.id,
        tenantId,
        branchId,
        orderNo: sale.orderNo,
        receiptNo,
        channelId: channel.id,
        channelType: channel.type,
        tableId: channel.type === "dine_in" ? tableId : null,
        shiftId: shift?.id ?? null,
        status: "paid",
        customerName: sale.customerName,
        externalRef: sale.externalRef,
        note: sale.live ? null : "ขายระหว่างออฟไลน์",
        subtotal: sale.subtotal,
        discount: sale.discount,
        serviceCharge: sale.serviceCharge,
        vat: sale.vat,
        total: sale.total,
        gpAmount: sale.gpAmount,
        createdBy: user.id,
        createdAt: sale.createdAt,
        paidAt: sale.paidAt,
      }),
      db.insert(schema.orderItems).values(
        sale.items.map((i) => ({
          id: newId(),
          tenantId,
          orderId: sale.id,
          productId: i.productId,
          variantId: i.variantId,
          name: i.name,
          variantName: i.variantName,
          modifiers: i.modifiers,
          unitPrice: i.unitPrice,
          qty: i.qty,
          lineTotal: i.lineTotal,
          note: i.note,
          station: i.station,
          kitchenStatus,
          sentAt: sale.paidAt,
          updatedAt: now,
        })),
      ),
      db.insert(schema.payments).values({
        id: newId(),
        tenantId,
        orderId: sale.id,
        method: sale.payment.method,
        amount: sale.total,
        received: sale.payment.received,
        change: sale.payment.change,
        ref: sale.payment.ref,
        createdBy: user.id,
        createdAt: sale.paidAt,
      }),
    ]);
    alertLowStock(c, await deductOrderStock(db, { id: sale.id, tenantId, branchId }, user.id));
    if (!sale.live) {
      await auditLog(db, user, "order.offline_sync", { type: "order", id: sale.id }, { total: sale.total, paidAt: sale.paidAt, delayMs: now - sale.paidAt });
    }
    notifyKitchen(c, branchId, { type: "orders", orderId: sale.id });
    return c.json({ id: sale.id, receiptNo }, 201);
  });
