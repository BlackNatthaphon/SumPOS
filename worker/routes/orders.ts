import { Hono } from "hono";
import { z } from "zod";
import { and, desc, eq, gte, inArray, isNull, like, lt, ne, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import { addItemSchema, createOrderSchema, customerSchema, payOrderSchema, refundSchema, taxInvoiceSchema } from "../../shared/schemas";
import { refundLines } from "../../shared/refund";
import { couponExists, normalizeCode } from "../../shared/promotions";
import { countPromoUse, loadPromotions } from "../services/promotions";
import { runBatch } from "../lib/batch";
import { pushMemberPoints } from "../services/line-bot";
import { newClaimToken } from "../../shared/line-bot";
import { bkkDateKey, bkkDayStart, bkkStartOfDay, DAY_MS } from "../../shared/time";
import type { AppEnv } from "../env";
import { requireActiveTenant, requireFeature, requirePerm, requireTenant, requireUser } from "../middleware";
import { body, ctx, fail, newId } from "../lib/http";
import { nextCounter } from "../lib/counter";
import { auditLog } from "../lib/audit";
import { authorize } from "../lib/approval";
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
    // ?date=YYYY-MM-DD: that day's bills; ?q=: find a bill by receipt or order number
    const date = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query("date") ?? "") ? c.req.query("date")! : null;
    const q = (c.req.query("q") ?? "").trim().toUpperCase().slice(0, 30);
    const since = date ? bkkDayStart(date) : bkkStartOfDay(Date.now());
    const o = schema.orders;
    const rows = await c.var.db
      .select()
      .from(o)
      .where(
        and(
          eq(o.tenantId, tenantId),
          eq(o.branchId, branchId),
          status === "open"
            ? eq(o.status, "open")
            : q
              ? or(like(o.receiptNo, `%${q}%`), eq(o.orderNo, q.replace(/^#/, "")))
              : and(gte(o.createdAt, since), lt(o.createdAt, since + DAY_MS)),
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
    await db.insert(schema.orderItems).values({ id, tenantId, orderId: order.id, ...(await priceItem(db, tenantId, input, order.channelId)), updatedAt: Date.now() });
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

  .post("/:id/items/:itemId/void", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const { reason } = await body(c, reasonSchema);
    const by = await authorize(c, "order.void");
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
    await auditLog(db, c.var.user, "order.item.void", { type: "order", id: order.id }, { item: res[0], reason, ...(by.approved ? { approvedBy: by.id } : {}) });
    notifyKitchen(c, branchId, { type: "items", orderId: order.id });
    return c.json({ ok: true });
  })

  // The staff member who performed a service item; it shows in the staff report.
  .post("/:id/items/:itemId/staff", async (c) => {
    const { tenantId } = ctx(c);
    const { userId } = await body(c, z.object({ userId: z.string().nullable() }));
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    if (order.status === "void") return fail(409, "ออเดอร์นี้ถูกยกเลิกแล้ว");
    if (userId) {
      const staff = await db.query.users.findFirst({ where: and(eq(schema.users.id, userId), eq(schema.users.tenantId, tenantId)) });
      if (!staff) return fail(422, "ไม่พบพนักงาน");
    }
    const res = await db
      .update(schema.orderItems)
      .set({ servedBy: userId, updatedAt: Date.now() })
      .where(and(eq(schema.orderItems.id, c.req.param("itemId")), eq(schema.orderItems.orderId, order.id)))
      .returning({ id: schema.orderItems.id });
    if (!res.length) return fail(404, "ไม่พบรายการ");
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

  .post("/:id/discount", async (c) => {
    const { tenantId } = ctx(c);
    const { amount } = await body(c, z.object({ amount: z.number().int().min(0) }));
    const by = await authorize(c, "order.discount");
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    await db.update(schema.orders).set({ discount: amount, discountBy: amount ? by.id : null }).where(eq(schema.orders.id, order.id));
    const totals = await recalcOrder(db, { ...order, discount: amount });
    await auditLog(db, c.var.user, "order.discount", { type: "order", id: order.id }, { amount: totals.discount, ...(by.approved ? { approvedBy: by.id } : {}) });
    return c.json({ ok: true });
  })

  // ── coupon (null removes it)
  .post("/:id/coupon", requireFeature("promotions"), async (c) => {
    const { tenantId } = ctx(c);
    const { code } = await body(c, z.object({ code: z.string().trim().max(30).nullable() }));
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    const couponCode = code ? normalizeCode(code) : null;
    if (couponCode && !couponExists(await loadPromotions(db, tenantId), couponCode, Date.now())) return fail(422, "ไม่พบคูปองนี้ หรือหมดเวลาใช้แล้ว");
    await db.update(schema.orders).set({ couponCode }).where(eq(schema.orders.id, order.id));
    const totals = await recalcOrder(db, { ...order, couponCode });
    if (couponCode && !totals.promotions.length) {
      // valid code, but the bill does not qualify (minimum spend, items…)
      await db.update(schema.orders).set({ couponCode: null }).where(eq(schema.orders.id, order.id));
      await recalcOrder(db, { ...order, couponCode: null });
      return fail(422, "บิลนี้ยังไม่เข้าเงื่อนไขของคูปอง");
    }
    return c.json({ ok: true });
  })

  // ── split: move some items (or part of a line's qty) to a new bill on the same table
  .post("/:id/split", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const input = await body(c, z.object({ items: z.array(z.object({ itemId: z.string(), qty: z.number().int().min(1).max(999) })).min(1).max(200) }));
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    const rows = await db
      .select()
      .from(schema.orderItems)
      .where(and(eq(schema.orderItems.orderId, order.id), ne(schema.orderItems.kitchenStatus, "void")));
    const picked = input.items.map((p) => {
      const row = rows.find((r) => r.id === p.itemId);
      if (!row || p.qty > row.qty) return fail(422, "รายการที่เลือกไม่ถูกต้อง");
      return { row, qty: p.qty };
    });
    const movedUnits = picked.reduce((s, p) => s + p.qty, 0);
    if (movedUnits >= rows.reduce((s, r) => s + r.qty, 0)) return fail(422, "ต้องเหลือรายการไว้ในบิลเดิมอย่างน้อย 1 รายการ");

    const now = Date.now();
    const seq = await nextCounter(c.env.DB, tenantId, `order:${branchId}:${bkkDateKey(now)}`);
    const newOrderId = newId();
    const statements: BatchItem<"sqlite">[] = [
      db.insert(schema.orders).values({
        id: newOrderId,
        tenantId,
        branchId,
        orderNo: String(seq).padStart(3, "0"),
        channelId: order.channelId,
        channelType: order.channelType,
        tableId: order.tableId,
        customerName: order.customerName,
        externalRef: order.externalRef,
        note: `แยกจากบิล #${order.orderNo}`,
        createdBy: user.id,
        createdAt: now,
      }),
    ];
    for (const { row, qty } of picked) {
      if (qty === row.qty) {
        statements.push(db.update(schema.orderItems).set({ orderId: newOrderId, updatedAt: now }).where(eq(schema.orderItems.id, row.id)));
      } else {
        // part of a line: shrink it and copy the rest over (keeping its kitchen/stock state)
        statements.push(
          db.update(schema.orderItems).set({ qty: row.qty - qty, lineTotal: row.unitPrice * (row.qty - qty), updatedAt: now }).where(eq(schema.orderItems.id, row.id)),
          db.insert(schema.orderItems).values({ ...row, id: newId(), orderId: newOrderId, qty, lineTotal: row.unitPrice * qty, updatedAt: now }),
        );
      }
    }
    statements.push(auditLog(db, user, "order.split", { type: "order", id: order.id }, { newOrderId, units: movedUnits }));
    await runBatch(db, statements);
    await recalcOrder(db, order);
    await recalcOrder(db, (await loadOrder(db, tenantId, newOrderId)));
    notifyKitchen(c, branchId, { type: "orders", orderId: order.id });
    return c.json({ id: newOrderId }, 201);
  })

  // ── merge another open bill (e.g. two tables joined) into this one
  .post("/:id/merge", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const { orderId: fromId } = await body(c, z.object({ orderId: z.string() }));
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    const from = await loadOrder(db, tenantId, fromId);
    assertOpen(from);
    if (from.id === order.id) return fail(422, "เลือกบิลอื่น");
    if (from.branchId !== order.branchId) return fail(422, "รวมบิลได้เฉพาะสาขาเดียวกัน");
    const now = Date.now();
    await db.batch([
      db.update(schema.orderItems).set({ orderId: order.id, updatedAt: now }).where(eq(schema.orderItems.orderId, from.id)),
      // keep the member if only the other bill had one
      ...(!order.customerId && from.customerId ? [db.update(schema.orders).set({ customerId: from.customerId }).where(eq(schema.orders.id, order.id))] : []),
      db.delete(schema.orders).where(and(eq(schema.orders.id, from.id), eq(schema.orders.status, "open"))),
      auditLog(db, user, "order.merge", { type: "order", id: order.id }, { from: from.id, fromNo: from.orderNo, fromTotal: from.total }),
    ]);
    await recalcOrder(db, { ...order, customerId: order.customerId ?? from.customerId });
    notifyKitchen(c, branchId, { type: "orders", orderId: order.id });
    return c.json({ ok: true });
  })

  // ── full tax invoice for a paid bill
  .post("/:id/tax-invoice", requireFeature("tax_invoice"), async (c) => {
    const { tenantId, user } = ctx(c);
    const input = await body(c, taxInvoiceSchema);
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    if (order.status !== "paid") return fail(409, "ออกใบกำกับภาษีได้เฉพาะบิลที่ชำระแล้ว");
    const settings = await getSettings(db, tenantId);
    if (settings.vatMode === "none" || !settings.taxId) return fail(422, "ร้านยังไม่ได้ตั้งค่า VAT และเลขประจำตัวผู้เสียภาษี");
    const existing = await db.query.taxInvoices.findFirst({ where: eq(schema.taxInvoices.orderId, order.id) });
    if (existing) {
      // reprint with corrected buyer details keeps the same number
      await db.update(schema.taxInvoices).set(input).where(eq(schema.taxInvoices.id, existing.id));
      await auditLog(db, user, "tax_invoice.update", { type: "order", id: order.id }, { invoiceNo: existing.invoiceNo });
      return c.json({ invoiceNo: existing.invoiceNo });
    }
    const now = Date.now();
    const month = bkkDateKey(now).slice(2, 6);
    const seq = await nextCounter(c.env.DB, tenantId, `taxinv:${order.branchId}:${month}`);
    const invoiceNo = `INV${month}-${String(seq).padStart(5, "0")}`;
    await db.batch([
      db.insert(schema.taxInvoices).values({ id: newId(), tenantId, branchId: order.branchId, orderId: order.id, invoiceNo, ...input, createdBy: user.id, createdAt: now }),
      auditLog(db, user, "tax_invoice.create", { type: "order", id: order.id }, { invoiceNo, buyerTaxId: input.buyerTaxId }),
    ]);
    return c.json({ invoiceNo }, 201);
  })

  // ── members
  .post("/:id/customer", async (c) => {
    const { tenantId } = ctx(c);
    const input = await body(c, customerSchema.pick({ phone: true, name: true }));
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    const customer = await findOrCreateCustomer(db, tenantId, input.phone, input.name ?? null);
    // switching member drops any points / free items redeemed for the previous one
    await db.update(schema.orders).set({ customerId: customer.id, pointsRedeemed: 0, stampRewardsUsed: 0 }).where(eq(schema.orders.id, order.id));
    await recalcOrder(db, { ...order, customerId: customer.id, pointsRedeemed: 0, stampRewardsUsed: 0 });
    return c.json({ customer });
  })
  .delete("/:id/customer", async (c) => {
    const { tenantId } = ctx(c);
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    await db.update(schema.orders).set({ customerId: null, pointsRedeemed: 0, stampRewardsUsed: 0 }).where(eq(schema.orders.id, order.id));
    await recalcOrder(db, { ...order, customerId: null, pointsRedeemed: 0, stampRewardsUsed: 0 });
    return c.json({ ok: true });
  })
  /** Use free items from the member's stamp card on this bill (0 takes them off again). */
  .post("/:id/stamp-reward", requireFeature("loyalty_plus"), async (c) => {
    const { tenantId } = ctx(c);
    const { count } = await body(c, z.object({ count: z.number().int().min(0).max(50) }));
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    assertOpen(order);
    const settings = await getSettings(db, tenantId);
    if (!settings.stampEnabled) return fail(422, "ร้านยังไม่เปิดบัตรสะสม");
    if (!order.customerId) return fail(422, "กรุณาเลือกสมาชิกก่อน");
    const member = await db.query.customers.findFirst({ where: eq(schema.customers.id, order.customerId) });
    if (!member || count > member.stampRewards) return fail(422, "สิทธิ์ของฟรีไม่พอ");
    const totals = await recalcOrder(db, { ...order, stampRewardsUsed: count });
    if (count > 0 && totals.stampRewardsUsed === 0) return fail(422, "บิลนี้ยังไม่มีรายการที่ใช้สิทธิ์ของฟรีได้");
    return c.json({ used: totals.stampRewardsUsed, discount: totals.stampDiscount });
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

  .post("/:id/pay", requirePerm("order.pay"), async (c) => {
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
    if (totals.pointsRedeemed > 0 || totals.stampRewardsUsed > 0) {
      const member = await db.query.customers.findFirst({ where: eq(schema.customers.id, order.customerId ?? "") });
      if (!member || member.points < totals.pointsRedeemed) return fail(409, "แต้มไม่พอ");
      if (member.stampRewards < totals.stampRewardsUsed) return fail(409, "สิทธิ์ของฟรีไม่พอ");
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

    // the receipt QR: the customer's order page (live status; points to claim if no member)
    const claimToken = newClaimToken();

    const slipRef = input.method === "promptpay" ? (input.slipRef ?? null) : null;
    if (slipRef && (await db.query.payments.findFirst({ where: and(eq(schema.payments.tenantId, tenantId), eq(schema.payments.slipRef, slipRef)) }))) {
      return fail(409, "สลิปนี้ถูกใช้ไปแล้ว");
    }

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
        // unique per shop: the same slip can never pay two bills
        slipRef,
        createdBy: user.id,
        createdAt: now,
      }),
      db
        .update(schema.orders)
        .set({ status: "paid", paidAt: now, receiptNo, shiftId: shift.id, claimToken })
        .where(and(eq(schema.orders.id, order.id), eq(schema.orders.status, "open"))),
    ]);
    const promoUse = countPromoUse(db, totals.promotions);
    if (promoUse) await promoUse;
    // both settings end up here: "pay" deducts everything, "send" catches items sent just now
    alertLowStock(c, await deductOrderStock(db, order, user.id));
    const pointsEarned = await settleLoyalty(db, { ...order, ...totals, stampRewardsUsed: totals.stampRewardsUsed }, now);
    pushMemberPoints(c, order.customerId, pointsEarned);
    notifyKitchen(c, branchId, { type: "orders", orderId: order.id });
    return c.json({ receiptNo, change, pointsEarned });
  })

  /** Return items of a paid bill and give the money back (cash from the drawer, or a transfer). */
  .post("/:id/refund", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const input = await body(c, refundSchema);
    const by = await authorize(c, "order.void");
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    if (order.status !== "paid") return fail(409, "คืนสินค้าได้เฉพาะบิลที่ชำระเงินแล้ว");

    const [items, done, shift] = await db.batch([
      db
        .select({ id: schema.orderItems.id, name: schema.orderItems.name, qty: schema.orderItems.qty, returnedQty: schema.orderItems.returnedQty, lineTotal: schema.orderItems.lineTotal })
        .from(schema.orderItems)
        .where(and(eq(schema.orderItems.orderId, order.id), ne(schema.orderItems.kitchenStatus, "void"))),
      db.select({ amount: sql<number>`coalesce(sum(${schema.refunds.amount}), 0)` }).from(schema.refunds).where(eq(schema.refunds.orderId, order.id)),
      db
        .select({ id: schema.shifts.id })
        .from(schema.shifts)
        .where(and(eq(schema.shifts.tenantId, tenantId), eq(schema.shifts.branchId, branchId), isNull(schema.shifts.closedAt))),
    ]);
    if (input.method === "cash" && !shift[0]) return fail(409, "กรุณาเปิดกะก่อนคืนเงินสด");

    let result;
    try {
      result = refundLines(order, items, input.items, Number(done[0]?.amount ?? 0));
    } catch (e) {
      return fail(422, (e as Error).message);
    }
    if (result.total <= 0) return fail(422, "บิลนี้คืนเงินครบแล้ว");

    const now = Date.now();
    const month = bkkDateKey(now).slice(2, 6);
    const seq = await nextCounter(c.env.DB, tenantId, `refund:${branchId}:${month}`);
    const refundNo = `RF${month}-${String(seq).padStart(5, "0")}`;
    const id = newId();
    const statements: BatchItem<"sqlite">[] = [
      db.insert(schema.refunds).values({
        id,
        tenantId,
        branchId,
        orderId: order.id,
        shiftId: shift[0]?.id ?? null,
        refundNo,
        method: input.method,
        amount: result.total,
        reason: input.reason,
        items: result.lines.map(({ itemId, name, qty, amount }) => ({ itemId, name, qty, amount })),
        restocked: input.restock,
        createdBy: user.id,
        approvedBy: by.approved ? by.id : null,
        createdAt: now,
      }),
      ...result.lines.map((l) =>
        db
          .update(schema.orderItems)
          .set({ returnedQty: sql`${schema.orderItems.returnedQty} + ${l.qty}`, updatedAt: now })
          .where(and(eq(schema.orderItems.id, l.itemId), sql`${schema.orderItems.returnedQty} + ${l.qty} <= ${schema.orderItems.qty}`)),
      ),
      auditLog(db, user, "order.refund", { type: "order", id: order.id }, { refundNo, amount: result.total, reason: input.reason, method: input.method, ...(by.approved ? { approvedBy: by.id } : {}) }),
    ];
    await runBatch(db, statements);
    if (input.restock) {
      const full = result.lines.filter((l) => l.fullyReturned).map((l) => l.itemId);
      if (full.length) await returnOrderStock(db, order, user.id, full);
    }
    notifyShop(c, "void", "คืนสินค้า บิล #{0} คืนเงิน {1} โดย {2}\nเหตุผล: {3}", [order.orderNo, `฿${formatMoney(result.total)}`, user.name, input.reason]);
    return c.json({ id, refundNo, amount: result.total });
  })

  .post("/:id/void", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const { reason } = await body(c, reasonSchema);
    const db = c.var.db;
    const order = await loadOrder(db, tenantId, c.req.param("id"));
    if (order.status === "void") return fail(409, "ออเดอร์นี้ถูกยกเลิกแล้ว");
    if (await c.var.db.query.refunds.findFirst({ where: eq(schema.refunds.orderId, order.id) })) {
      return fail(409, "บิลนี้มีการคืนสินค้าไปแล้ว ใช้ “คืนสินค้า” กับรายการที่เหลือแทนการยกเลิกบิล");
    }

    // Cancelling an open order that never reached the kitchen needs no manager rights.
    const sent = await db
      .select({ id: schema.orderItems.id })
      .from(schema.orderItems)
      .where(and(eq(schema.orderItems.orderId, order.id), inArray(schema.orderItems.kitchenStatus, ["sent", "preparing", "ready", "served"])))
      .limit(1);
    const by = order.status === "paid" || sent.length ? await authorize(c, "order.void") : null;

    const now = Date.now();
    await db.batch([
      db.update(schema.orders).set({ status: "void", voidedBy: by?.id ?? user.id, voidReason: reason }).where(eq(schema.orders.id, order.id)),
      db.update(schema.orderItems).set({ kitchenStatus: "void", updatedAt: now }).where(eq(schema.orderItems.orderId, order.id)),
      auditLog(db, c.var.user, "order.void", { type: "order", id: order.id }, { reason, previousStatus: order.status, total: order.total, ...(by?.approved ? { approvedBy: by.id } : {}) }),
    ]);
    await returnOrderStock(db, order, user.id);
    if (order.status === "paid") {
      await reverseLoyalty(db, order);
      const promoUse = countPromoUse(db, order.promotions, -1);
      if (promoUse) await promoUse;
    }
    notifyKitchen(c, branchId, { type: "orders", orderId: order.id });
    notifyShop(c, "void", "ยกเลิกบิล #{0} ยอด {1} โดย {2}\nเหตุผล: {3}", [order.orderNo, `฿${formatMoney(order.total)}`, user.name, reason]);
    return c.json({ ok: true });
  });
