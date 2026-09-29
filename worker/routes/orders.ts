import { Hono } from "hono";
import { z } from "zod";
import { and, desc, eq, gte, inArray, isNull } from "drizzle-orm";
import * as schema from "../../db/schema";
import { addItemSchema, createOrderSchema, customerSchema, payOrderSchema } from "../../shared/schemas";
import { can } from "../../shared/permissions";
import { bkkDateKey, bkkStartOfDay } from "../../shared/time";
import type { AppEnv } from "../env";
import { requireActiveTenant, requirePerm, requireTenant, requireUser } from "../middleware";
import { body, ctx, fail, newId } from "../lib/http";
import { nextCounter } from "../lib/counter";
import { auditLog } from "../lib/audit";
import { alertLowStock, assertOpen, loadOrder, loadOrderDetail, notifyKitchen, priceItem, recalcOrder, sendNewItems } from "../services/orders";
import { deductOrderStock, returnOrderStock } from "../services/stock";
import { reverseLoyalty, settleLoyalty } from "../services/loyalty";
import { findOrCreateCustomer } from "./customers";
import { getSettings } from "./settings";
import { notifyShop } from "../lib/line";
import { formatMoney } from "../../shared/money";

const reasonSchema = z.object({ reason: z.string().trim().min(1).max(200) });

export const orderRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requireActiveTenant, requirePerm("pos"))

  .get("/", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const status = c.req.query("status");
    const since = bkkStartOfDay(Date.now());
    const rows = await c.var.db
      .select()
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.tenantId, tenantId),
          eq(schema.orders.branchId, branchId),
          status === "open" ? eq(schema.orders.status, "open") : gte(schema.orders.createdAt, since),
        ),
      )
      .orderBy(desc(schema.orders.createdAt))
      .limit(200);
    return c.json({ orders: rows });
  })

  .get("/:id", async (c) => {
    const { tenantId } = ctx(c);
    return c.json({ order: await loadOrderDetail(c.var.db, tenantId, c.req.param("id")) });
  })

  .post("/", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const input = await body(c, createOrderSchema);
    const db = c.var.db;

    const channel = await db.query.channels.findFirst({
      where: and(eq(schema.channels.id, input.channelId), eq(schema.channels.tenantId, tenantId), eq(schema.channels.active, true)),
    });
    if (!channel) return fail(422, "ช่องทางการขายไม่ถูกต้อง");

    let tableId: string | null = null;
    if (channel.type === "dine_in") {
      if (!input.tableId) return fail(422, "กรุณาเลือกโต๊ะ");
      const table = await db.query.diningTables.findFirst({
        where: and(eq(schema.diningTables.id, input.tableId), eq(schema.diningTables.tenantId, tenantId), eq(schema.diningTables.branchId, branchId)),
      });
      if (!table) return fail(422, "ไม่พบโต๊ะ");
      const busy = await db.query.orders.findFirst({
        where: and(eq(schema.orders.tableId, table.id), eq(schema.orders.status, "open")),
      });
      if (busy) return c.json({ id: busy.id, existing: true });
      tableId = table.id;
    }

    const now = Date.now();
    const seq = await nextCounter(c.env.DB, tenantId, `order:${branchId}:${bkkDateKey(now)}`);
    const id = newId();
    await db.insert(schema.orders).values({
      id,
      tenantId,
      branchId,
      orderNo: String(seq).padStart(3, "0"),
      channelId: channel.id,
      channelType: channel.type,
      tableId,
      customerName: input.customerName,
      externalRef: input.externalRef,
      createdBy: user.id,
      createdAt: now,
    });
    notifyKitchen(c, branchId, { type: "orders", orderId: id });
    return c.json({ id }, 201);
  })

  .post("/:id/items", async (c) => {
    const { tenantId } = ctx(c);
    const input = await body(c, addItemSchema);
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);

    const id = newId();
    await db.insert(schema.orderItems).values({ id, tenantId, orderId: order.id, ...(await priceItem(db, tenantId, input)), updatedAt: Date.now() });
    await recalcOrder(db, order);
    return c.json({ id }, 201);
  })
  // Edit an item that has not been sent to the kitchen yet. qty 0 removes it.
  .patch("/:id/items/:itemId", async (c) => {
    const { tenantId } = ctx(c);
    const input = await body(c, z.object({ qty: z.number().int().min(0).max(999), note: z.string().max(200).nullable().optional() }));
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    const item = await db.query.orderItems.findFirst({
      where: and(eq(schema.orderItems.id, c.req.param("itemId")), eq(schema.orderItems.orderId, order.id)),
    });
    if (!item) return fail(404, "ไม่พบรายการ");
    if (item.kitchenStatus !== "new") return fail(409, "รายการนี้ส่งครัวแล้ว ต้องใช้การยกเลิกรายการ");

    if (input.qty === 0) {
      await db.delete(schema.orderItems).where(eq(schema.orderItems.id, item.id));
    } else {
      await db
        .update(schema.orderItems)
        .set({
          qty: input.qty,
          lineTotal: item.unitPrice * input.qty,
          ...(input.note !== undefined ? { note: input.note } : {}),
          updatedAt: Date.now(),
        })
        .where(eq(schema.orderItems.id, item.id));
    }
    await recalcOrder(db, order);
    return c.json({ ok: true });
  })

  .post("/:id/items/:itemId/void", requirePerm("order.void"), async (c) => {
    const { tenantId, branchId } = ctx(c);
    const { reason } = await body(c, reasonSchema);
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    const res = await db
      .update(schema.orderItems)
      .set({ kitchenStatus: "void", updatedAt: Date.now() })
      .where(and(eq(schema.orderItems.id, c.req.param("itemId")), eq(schema.orderItems.orderId, order.id)))
      .returning({ id: schema.orderItems.id, name: schema.orderItems.name, qty: schema.orderItems.qty });
    if (!res.length) return fail(404, "ไม่พบรายการ");
    await recalcOrder(db, order);
    await returnOrderStock(db, order, c.var.user!.id, [res[0].id]);
    await auditLog(db, c.var.user, "order.item.void", { type: "order", id: order.id }, { item: res[0], reason });
    notifyKitchen(c, branchId, { type: "items", orderId: order.id });
    return c.json({ ok: true });
  })

  .post("/:id/send", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const order = await loadOrder(c.var.db, tenantId, c.req.param("id"));
    assertOpen(order);
    const sent = await sendNewItems(c.var.db, order.id);
    if (sent) {
      const settings = await getSettings(c.var.db, tenantId);
      if (settings.stockDeductOn === "send") alertLowStock(c, await deductOrderStock(c.var.db, order, user.id));
      notifyKitchen(c, branchId, { type: "items", orderId: order.id });
    }
    return c.json({ sent });
  })

  .post("/:id/table", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const { tableId } = await body(c, z.object({ tableId: z.string() }));
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    if (order.channelType !== "dine_in") return fail(422, "ย้ายโต๊ะได้เฉพาะออเดอร์ทานที่ร้าน");
    const table = await db.query.diningTables.findFirst({
      where: and(eq(schema.diningTables.id, tableId), eq(schema.diningTables.tenantId, tenantId), eq(schema.diningTables.branchId, branchId)),
    });
    if (!table) return fail(422, "ไม่พบโต๊ะ");
    const busy = await db.query.orders.findFirst({ where: and(eq(schema.orders.tableId, tableId), eq(schema.orders.status, "open")) });
    if (busy) return fail(409, "โต๊ะนี้มีออเดอร์อยู่แล้ว");
    await db.update(schema.orders).set({ tableId }).where(eq(schema.orders.id, order.id));
    notifyKitchen(c, branchId, { type: "orders", orderId: order.id });
    return c.json({ ok: true });
  })

  .post("/:id/discount", requirePerm("order.discount"), async (c) => {
    const { tenantId } = ctx(c);
    const { amount } = await body(c, z.object({ amount: z.number().int().min(0) }));
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    await db.update(schema.orders).set({ discount: amount }).where(eq(schema.orders.id, order.id));
    const totals = await recalcOrder(db, { ...order, discount: amount });
    await auditLog(db, c.var.user, "order.discount", { type: "order", id: order.id }, { amount: totals.discount });
    return c.json({ ok: true });
  })

  // ── members
  .post("/:id/customer", async (c) => {
    const { tenantId } = ctx(c);
    const input = await body(c, customerSchema.pick({ phone: true, name: true }));
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    const customer = await findOrCreateCustomer(db, tenantId, input.phone, input.name ?? null);
    // switching member drops any points redeemed for the previous one
    await db.update(schema.orders).set({ customerId: customer.id, pointsRedeemed: 0 }).where(eq(schema.orders.id, order.id));
    await recalcOrder(db, { ...order, customerId: customer.id, pointsRedeemed: 0 });
    return c.json({ customer });
  })
  .delete("/:id/customer", async (c) => {
    const { tenantId } = ctx(c);
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    await db.update(schema.orders).set({ customerId: null, pointsRedeemed: 0 }).where(eq(schema.orders.id, order.id));
    await recalcOrder(db, { ...order, customerId: null, pointsRedeemed: 0 });
    return c.json({ ok: true });
  })
  .post("/:id/redeem", async (c) => {
    const { tenantId } = ctx(c);
    const { points } = await body(c, z.object({ points: z.number().int().min(0).max(10_000_000) }));
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    const settings = await getSettings(db, tenantId);
    if (!settings.loyaltyEnabled) return fail(422, "ร้านยังไม่เปิดระบบสะสมแต้ม");
    if (!order.customerId) return fail(422, "กรุณาเลือกสมาชิกก่อน");
    const customer = await db.query.customers.findFirst({ where: eq(schema.customers.id, order.customerId) });
    if (!customer || points > customer.points) return fail(422, "แต้มไม่พอ");
    const totals = await recalcOrder(db, { ...order, pointsRedeemed: points });
    return c.json({ pointsRedeemed: totals.pointsRedeemed, loyaltyDiscount: totals.loyaltyDiscount });
  })

  .post("/:id/pay", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const input = await body(c, payOrderSchema);
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);

    const shift = await db.query.shifts.findFirst({
      where: and(eq(schema.shifts.tenantId, tenantId), eq(schema.shifts.branchId, branchId), isNull(schema.shifts.closedAt)),
    });
    if (!shift) return fail(409, "กรุณาเปิดกะก่อนรับชำระเงิน");

    const totals = await recalcOrder(db, order);
    const itemCount = await db
      .select({ id: schema.orderItems.id })
      .from(schema.orderItems)
      .where(and(eq(schema.orderItems.orderId, order.id), inArray(schema.orderItems.kitchenStatus, ["new", "sent", "preparing", "ready", "served"])))
      .limit(1);
    if (!itemCount.length) return fail(422, "ออเดอร์ยังไม่มีรายการ");

    if (input.method === "delivery" && order.channelType !== "delivery") return fail(422, "ออเดอร์นี้ไม่ใช่ Delivery");
    if (totals.pointsRedeemed > 0) {
      const member = await db.query.customers.findFirst({ where: eq(schema.customers.id, order.customerId ?? "") });
      if (!member || member.points < totals.pointsRedeemed) return fail(409, "แต้มไม่พอ");
    }
    let received: number | null = null;
    let change: number | null = null;
    if (input.method === "cash") {
      received = input.received ?? totals.total;
      if (received < totals.total) return fail(422, "รับเงินไม่พอ");
      change = received - totals.total;
    }

    const now = Date.now();
    const month = bkkDateKey(now).slice(2, 6);
    const seq = await nextCounter(c.env.DB, tenantId, `receipt:${branchId}:${month}`);
    const receiptNo = `R${month}-${String(seq).padStart(5, "0")}`;

    await sendNewItems(db, order.id);
    await db.batch([
      db.insert(schema.payments).values({
        id: newId(),
        tenantId,
        orderId: order.id,
        method: input.method,
        amount: totals.total,
        received,
        change,
        ref: input.ref ?? null,
        createdBy: user.id,
        createdAt: now,
      }),
      db
        .update(schema.orders)
        .set({ status: "paid", paidAt: now, receiptNo, shiftId: shift.id })
        .where(and(eq(schema.orders.id, order.id), eq(schema.orders.status, "open"))),
    ]);
    // both settings end up here: "pay" deducts everything, "send" catches items sent just now
    alertLowStock(c, await deductOrderStock(db, order, user.id));
    const pointsEarned = await settleLoyalty(db, { ...order, ...totals }, now);
    notifyKitchen(c, branchId, { type: "orders", orderId: order.id });
    return c.json({ receiptNo, change, pointsEarned });
  })

  .post("/:id/void", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const { reason } = await body(c, reasonSchema);
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    if (order.status === "void") return fail(409, "ออเดอร์นี้ถูกยกเลิกแล้ว");

    // Cancelling an open order that never reached the kitchen needs no manager rights.
    const sent = await db
      .select({ id: schema.orderItems.id })
      .from(schema.orderItems)
      .where(and(eq(schema.orderItems.orderId, order.id), inArray(schema.orderItems.kitchenStatus, ["sent", "preparing", "ready", "served"])))
      .limit(1);
    if ((order.status === "paid" || sent.length) && !can(user.role, "order.void")) {
      return fail(403, "ต้องใช้สิทธิ์ผู้จัดการในการยกเลิกออเดอร์นี้");
    }

    const now = Date.now();
    await db.batch([
      db.update(schema.orders).set({ status: "void", voidedBy: user.id, voidReason: reason }).where(eq(schema.orders.id, order.id)),
      db.update(schema.orderItems).set({ kitchenStatus: "void", updatedAt: now }).where(eq(schema.orderItems.orderId, order.id)),
      auditLog(db, c.var.user, "order.void", { type: "order", id: order.id }, { reason, previousStatus: order.status, total: order.total }),
    ]);
    await returnOrderStock(db, order, user.id);
    if (order.status === "paid") await reverseLoyalty(db, order);
    notifyKitchen(c, branchId, { type: "orders", orderId: order.id });
    notifyShop(c, "void", "ยกเลิกบิล #{0} ยอด {1} โดย {2}\nเหตุผล: {3}", [order.orderNo, `฿${formatMoney(order.total)}`, user.name, reason]);
    return c.json({ ok: true });
  });
