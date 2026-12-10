import { Hono } from "hono";
import type { Context } from "hono";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, lt, ne, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import * as schema from "../../db/schema";
import { expenseSchema, rangeSchema } from "../../shared/schemas";
import { profitAndLoss } from "../../shared/reports";
import { bkkDayStart, bkkRange, DAY_MS } from "../../shared/time";
import type { AppEnv } from "../env";
import { requirePerm, requireTenant, requireUser } from "../middleware";
import { body, ctx, fail, newId } from "../lib/http";
import { auditLog } from "../lib/audit";

const MAX_RANGE_DAYS = 400;
const BKK_OFFSET = 7 * 3600 * 1000;

function range(c: Context<AppEnv>) {
  const parsed = rangeSchema.safeParse({ from: c.req.query("from"), to: c.req.query("to") });
  if (!parsed.success) return fail(422, "ช่วงวันที่ไม่ถูกต้อง");
  const r = bkkRange(parsed.data.from, parsed.data.to);
  if (r.end <= r.start) return fail(422, "วันเริ่มต้องไม่เกินวันสิ้นสุด");
  if (r.end - r.start > MAX_RANGE_DAYS * DAY_MS) return fail(422, `เลือกได้ไม่เกิน ${MAX_RANGE_DAYS} วัน`);
  return r;
}

/** ?branch=all → every branch (owner comparing branches); otherwise the session's branch. */
function branchFilter(c: Context<AppEnv>, branchId: string) {
  const all = c.req.query("branch") === "all";
  return (col: SQLiteColumn) => (all ? undefined : eq(col, branchId));
}

/** SQL for the Bangkok calendar day / hour of an epoch-ms column. */
const bkkDay = (col: unknown) => sql<string>`strftime('%Y-%m-%d', (${col} + ${BKK_OFFSET}) / 1000, 'unixepoch')`;
const bkkHour = (col: unknown) => sql<string>`strftime('%H', (${col} + ${BKK_OFFSET}) / 1000, 'unixepoch')`;
const num = (v: unknown) => Number(v ?? 0);

export const reportRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("reports.view"))

  .get("/summary", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const inBranch = branchFilter(c, branchId);
    const { start, end } = range(c);
    const db = c.var.db;
    const o = schema.orders;
    const paidInRange = and(eq(o.tenantId, tenantId), inBranch(o.branchId), eq(o.status, "paid"), gte(o.paidAt, start), lt(o.paidAt, end));
    const sm = schema.stockMovements;
    const movesInRange = and(eq(sm.tenantId, tenantId), inBranch(sm.branchId), gte(sm.createdAt, start), lt(sm.createdAt, end));
    const costOut = sql<number>`coalesce(sum(-${sm.qty} * ${sm.unitCost}), 0)`;

    const [totals, voids, byMethod, byChannel, daily, dailyCogs, hourly, byProduct, byCategory, byStaff, cogs, shrinkage, expenseRows, purchases] = await db.batch([
      db
        .select({
          orders: sql<number>`count(*)`,
          sales: sql<number>`coalesce(sum(${o.total}), 0)`,
          subtotal: sql<number>`coalesce(sum(${o.subtotal}), 0)`,
          discount: sql<number>`coalesce(sum(${o.discount}), 0)`,
          promoDiscount: sql<number>`coalesce(sum(${o.promoDiscount}), 0)`,
          loyaltyDiscount: sql<number>`coalesce(sum(${o.loyaltyDiscount}), 0)`,
          serviceCharge: sql<number>`coalesce(sum(${o.serviceCharge}), 0)`,
          vat: sql<number>`coalesce(sum(${o.vat}), 0)`,
          gp: sql<number>`coalesce(sum(${o.gpAmount}), 0)`,
        })
        .from(o)
        .where(paidInRange),
      db
        .select({ count: sql<number>`count(*)`, amount: sql<number>`coalesce(sum(${o.total}), 0)` })
        .from(o)
        .where(and(eq(o.tenantId, tenantId), inBranch(o.branchId), eq(o.status, "void"), gte(o.createdAt, start), lt(o.createdAt, end))),
      db
        .select({ method: schema.payments.method, count: sql<number>`count(*)`, amount: sql<number>`sum(${schema.payments.amount})` })
        .from(schema.payments)
        .innerJoin(o, eq(o.id, schema.payments.orderId))
        .where(paidInRange)
        .groupBy(schema.payments.method),
      db
        .select({ name: schema.channels.name, type: o.channelType, count: sql<number>`count(*)`, amount: sql<number>`sum(${o.total})`, gp: sql<number>`sum(${o.gpAmount})` })
        .from(o)
        .leftJoin(schema.channels, eq(schema.channels.id, o.channelId))
        .where(paidInRange)
        .groupBy(o.channelId)
        .orderBy(desc(sql`sum(${o.total})`)),
      db
        .select({ day: bkkDay(o.paidAt), count: sql<number>`count(*)`, amount: sql<number>`sum(${o.total})`, vat: sql<number>`sum(${o.vat})`, gp: sql<number>`sum(${o.gpAmount})` })
        .from(o)
        .where(paidInRange)
        .groupBy(bkkDay(o.paidAt)),
      db
        .select({ day: bkkDay(sm.createdAt), cost: costOut })
        .from(sm)
        .where(and(movesInRange, inArray(sm.type, ["sale", "sale_return"])))
        .groupBy(bkkDay(sm.createdAt)),
      db
        .select({ hour: bkkHour(o.paidAt), count: sql<number>`count(*)`, amount: sql<number>`sum(${o.total})` })
        .from(o)
        .where(paidInRange)
        .groupBy(bkkHour(o.paidAt)),
      db
        .select({ productId: schema.orderItems.productId, name: schema.orderItems.name, qty: sql<number>`sum(${schema.orderItems.qty})`, amount: sql<number>`sum(${schema.orderItems.lineTotal})` })
        .from(schema.orderItems)
        .innerJoin(o, eq(o.id, schema.orderItems.orderId))
        .where(and(paidInRange, ne(schema.orderItems.kitchenStatus, "void")))
        .groupBy(schema.orderItems.productId)
        .orderBy(desc(sql`sum(${schema.orderItems.lineTotal})`)),
      db
        .select({ name: schema.categories.name, qty: sql<number>`sum(${schema.orderItems.qty})`, amount: sql<number>`sum(${schema.orderItems.lineTotal})` })
        .from(schema.orderItems)
        .innerJoin(o, eq(o.id, schema.orderItems.orderId))
        .leftJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
        .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
        .where(and(paidInRange, ne(schema.orderItems.kitchenStatus, "void")))
        .groupBy(schema.categories.id)
        .orderBy(desc(sql`sum(${schema.orderItems.lineTotal})`)),
      db
        .select({ name: sql<string>`coalesce(${schema.users.name}, '-')`, count: sql<number>`count(*)`, amount: sql<number>`sum(${schema.payments.amount})` })
        .from(schema.payments)
        .innerJoin(o, eq(o.id, schema.payments.orderId))
        .leftJoin(schema.users, eq(schema.users.id, schema.payments.createdBy))
        .where(paidInRange)
        .groupBy(schema.payments.createdBy)
        .orderBy(desc(sql`sum(${schema.payments.amount})`)),
      db.select({ cost: costOut }).from(sm).where(and(movesInRange, inArray(sm.type, ["sale", "sale_return"]))),
      db
        .select({ type: sm.type, cost: costOut })
        .from(sm)
        .where(and(movesInRange, inArray(sm.type, ["waste", "adjust", "count"])))
        .groupBy(sm.type),
      db
        .select({ category: schema.expenses.category, amount: sql<number>`sum(${schema.expenses.amount})`, count: sql<number>`count(*)` })
        .from(schema.expenses)
        .where(and(eq(schema.expenses.tenantId, tenantId), inBranch(schema.expenses.branchId), gte(schema.expenses.date, start), lt(schema.expenses.date, end)))
        .groupBy(schema.expenses.category)
        .orderBy(desc(sql`sum(${schema.expenses.amount})`)),
      db
        .select({ amount: sql<number>`coalesce(sum(${schema.goodsReceipts.total}), 0)`, count: sql<number>`count(*)` })
        .from(schema.goodsReceipts)
        .where(and(eq(schema.goodsReceipts.tenantId, tenantId), inBranch(schema.goodsReceipts.branchId), gte(schema.goodsReceipts.createdAt, start), lt(schema.goodsReceipts.createdAt, end))),
    ]);

    const rf = schema.refunds;
    const [refundRow] = await db
      .select({ count: sql<number>`count(*)`, amount: sql<number>`coalesce(sum(${rf.amount}), 0)` })
      .from(rf)
      .where(and(eq(rf.tenantId, tenantId), inBranch(rf.branchId), gte(rf.createdAt, start), lt(rf.createdAt, end)));
    const refundAmount = num(refundRow.amount);

    // who took the orders (waiters/cashiers): bills, sales, bills they voided, discounts they
    // gave, and the service items they performed
    const oi = schema.orderItems;
    const [takenBy, voidedBy, discountedBy, servedBy, people] = await db.batch([
      db
        .select({ userId: o.createdBy, name: sql<string>`coalesce(${schema.users.name}, '-')`, role: schema.users.role, count: sql<number>`count(*)`, amount: sql<number>`sum(${o.total})` })
        .from(o)
        .leftJoin(schema.users, eq(schema.users.id, o.createdBy))
        .where(paidInRange)
        .groupBy(o.createdBy),
      db
        .select({ userId: o.voidedBy, count: sql<number>`count(*)` })
        .from(o)
        .where(and(eq(o.tenantId, tenantId), inBranch(o.branchId), eq(o.status, "void"), gte(o.createdAt, start), lt(o.createdAt, end)))
        .groupBy(o.voidedBy),
      db
        .select({ userId: o.discountBy, count: sql<number>`count(*)`, amount: sql<number>`sum(${o.discount})` })
        .from(o)
        .where(and(paidInRange, isNotNull(o.discountBy), gt(o.discount, 0)))
        .groupBy(o.discountBy),
      db
        .select({ userId: oi.servedBy, qty: sql<number>`sum(${oi.qty})`, amount: sql<number>`sum(${oi.lineTotal})` })
        .from(oi)
        .innerJoin(o, eq(o.id, oi.orderId))
        .where(and(paidInRange, isNotNull(oi.servedBy), ne(oi.kitchenStatus, "void")))
        .groupBy(oi.servedBy),
      db.select({ id: schema.users.id, name: schema.users.name, role: schema.users.role }).from(schema.users).where(eq(schema.users.tenantId, tenantId)),
    ]);
    // everyone with any activity, also those who opened no bill (a manager who only approved)
    const staffIds = new Set([...takenBy, ...voidedBy, ...discountedBy, ...servedBy].map((x) => x.userId).filter((x): x is string => !!x));

    const byBranch = await db
      .select({ name: schema.branches.name, count: sql<number>`count(*)`, amount: sql<number>`sum(${o.total})` })
      .from(o)
      .leftJoin(schema.branches, eq(schema.branches.id, o.branchId))
      .where(paidInRange)
      .groupBy(o.branchId)
      .orderBy(desc(sql`sum(${o.total})`));

    const t = totals[0];
    const expensesTotal = expenseRows.reduce((s, e) => s + num(e.amount), 0);
    const pnl = profitAndLoss({
      // money given back for returned items comes off the sales
      sales: num(t.sales) - refundAmount,
      vat: num(t.vat),
      gp: num(t.gp),
      cogs: Math.round(num(cogs[0]?.cost)),
      shrinkage: Math.round(shrinkage.reduce((s, x) => s + num(x.cost), 0)),
      expenses: expensesTotal,
    });

    return c.json({
      range: { start, end },
      totals: {
        orders: num(t.orders),
        subtotal: num(t.subtotal),
        discount: num(t.discount),
        promoDiscount: num(t.promoDiscount),
        loyaltyDiscount: num(t.loyaltyDiscount),
        serviceCharge: num(t.serviceCharge),
        voidCount: num(voids[0].count),
        voidAmount: num(voids[0].amount),
        refundCount: num(refundRow.count),
        refundAmount,
      },
      pnl,
      byMethod: byMethod.map((m) => ({ method: m.method, count: num(m.count), amount: num(m.amount) })),
      byBranch: byBranch.map((b) => ({ name: b.name ?? "-", count: num(b.count), amount: num(b.amount) })),
      byChannel: byChannel.map((ch) => ({ name: ch.name ?? ch.type, count: num(ch.count), amount: num(ch.amount), gp: num(ch.gp) })),
      daily: daily.map((d) => ({
        day: d.day,
        count: num(d.count),
        amount: num(d.amount),
        netSales: num(d.amount) - num(d.vat),
        gp: num(d.gp),
        cogs: Math.round(num(dailyCogs.find((x) => x.day === d.day)?.cost)),
      })),
      hourly: hourly.map((h) => ({ hour: Number(h.hour), count: num(h.count), amount: num(h.amount) })),
      byProduct: byProduct.map((p) => ({ productId: p.productId, name: p.name, qty: num(p.qty), amount: num(p.amount) })),
      byCategory: byCategory.map((x) => ({ name: x.name, qty: num(x.qty), amount: num(x.amount) })),
      byStaff: byStaff.map((x) => ({ name: x.name, count: num(x.count), amount: num(x.amount) })),
      staffPerformance: [...staffIds]
        .map((userId) => {
          const p = people.find((u) => u.id === userId);
          const taken = takenBy.find((x) => x.userId === userId);
          const disc = discountedBy.find((x) => x.userId === userId);
          const svc = servedBy.find((x) => x.userId === userId);
          return {
            name: p?.name ?? "-",
            role: p?.role ?? null,
            orders: num(taken?.count),
            sales: num(taken?.amount),
            avgBill: num(taken?.count) ? Math.round(num(taken?.amount) / num(taken?.count)) : 0,
            voids: num(voidedBy.find((v) => v.userId === userId)?.count),
            discounts: num(disc?.count),
            discountAmount: num(disc?.amount),
            serviceQty: num(svc?.qty),
            serviceAmount: num(svc?.amount),
          };
        })
        .sort((a, b) => b.sales - a.sales || b.serviceAmount - a.serviceAmount),
      shrinkage: shrinkage.map((x) => ({ type: x.type, cost: Math.round(num(x.cost)) })),
      expenses: expenseRows.map((e) => ({ category: e.category, amount: num(e.amount), count: num(e.count) })),
      purchases: { amount: num(purchases[0].amount), count: num(purchases[0].count) },
    });
  })

  /**
   * Sales by month (one year) or by year (every year on record): bills, sales, refunds, net,
   * average bill. For the TOR's daily / monthly / yearly sales report.
   */
  .get("/periods", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const inBranch = branchFilter(c, branchId);
    const group = c.req.query("group") === "year" ? "year" : "month";
    const year = Number(c.req.query("year")) || new Date(Date.now() + BKK_OFFSET).getUTCFullYear();
    if (year < 2000 || year > 2100) return fail(422, "ปีไม่ถูกต้อง");
    const db = c.var.db;
    const o = schema.orders;
    const rf = schema.refunds;
    const fmt = group === "year" ? "%Y" : "%Y-%m";
    const key = (col: unknown) => sql<string>`strftime(${fmt}, (${col} + ${BKK_OFFSET}) / 1000, 'unixepoch')`;
    // a month view also reads the year before, to compare with last month / the same month last year
    const start = group === "year" ? 0 : Date.parse(`${year - 1}-01-01T00:00:00+07:00`);
    const end = group === "year" ? Number.MAX_SAFE_INTEGER : Date.parse(`${year + 1}-01-01T00:00:00+07:00`);
    const [sales, refunds, voids] = await db.batch([
      db
        .select({ period: key(o.paidAt), count: sql<number>`count(*)`, amount: sql<number>`sum(${o.total})`, discount: sql<number>`sum(${o.discount} + ${o.promoDiscount} + ${o.loyaltyDiscount} + ${o.stampDiscount})`, vat: sql<number>`sum(${o.vat})` })
        .from(o)
        .where(and(eq(o.tenantId, tenantId), inBranch(o.branchId), eq(o.status, "paid"), gte(o.paidAt, start), lt(o.paidAt, end)))
        .groupBy(key(o.paidAt)),
      db
        .select({ period: key(rf.createdAt), count: sql<number>`count(*)`, amount: sql<number>`sum(${rf.amount})` })
        .from(rf)
        .where(and(eq(rf.tenantId, tenantId), inBranch(rf.branchId), gte(rf.createdAt, start), lt(rf.createdAt, end)))
        .groupBy(key(rf.createdAt)),
      db
        .select({ period: key(o.createdAt), count: sql<number>`count(*)` })
        .from(o)
        .where(and(eq(o.tenantId, tenantId), inBranch(o.branchId), eq(o.status, "void"), gte(o.createdAt, start), lt(o.createdAt, end)))
        .groupBy(key(o.createdAt)),
    ]);
    const periods =
      group === "year"
        ? [...new Set([...sales, ...refunds].map((r) => r.period))].sort()
        : Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
    const netOf = (period: string) =>
      num(sales.find((r) => r.period === period)?.amount) - num(refunds.find((x) => x.period === period)?.amount);
    // the period before ("2026-01" → "2025-12", "2026" → "2025") and the same month a year earlier
    const before = (p: string) => {
      if (p.length === 4) return String(Number(p) - 1);
      const [y, m] = p.split("-").map(Number);
      return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    };
    const yearEarlier = (p: string) => `${Number(p.slice(0, 4)) - 1}${p.slice(4)}`;
    const rows = periods.map((period) => {
      const s = sales.find((r) => r.period === period);
      const r = refunds.find((x) => x.period === period);
      const count = num(s?.count);
      const amount = num(s?.amount);
      const refund = num(r?.amount);
      return {
        period,
        count,
        sales: amount,
        discount: num(s?.discount),
        vat: num(s?.vat),
        refundCount: num(r?.count),
        refunds: refund,
        net: amount - refund,
        avgBill: count ? Math.round(amount / count) : 0,
        voids: num(voids.find((x) => x.period === period)?.count),
        prevNet: netOf(before(period)),
        ...(group === "month" ? { lastYearNet: netOf(yearEarlier(period)) } : {}),
      };
    });
    return c.json({ group, year, rows });
  })

  /**
   * Delivery-app reconciliation: what each app should pay out (sales − GP) per day, with every
   * bill and the app's order number, to tick off against the app's own statement.
   */
  .get("/delivery", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const inBranch = branchFilter(c, branchId);
    const { start, end } = range(c);
    const o = schema.orders;
    const rows = await c.var.db
      .select({
        id: o.id,
        orderNo: o.orderNo,
        receiptNo: o.receiptNo,
        externalRef: o.externalRef,
        customerName: o.customerName,
        paidAt: o.paidAt,
        total: o.total,
        gp: o.gpAmount,
        channelId: o.channelId,
        channel: schema.channels.name,
        gpRate: schema.channels.gpRate,
      })
      .from(o)
      .leftJoin(schema.channels, eq(schema.channels.id, o.channelId))
      .where(and(eq(o.tenantId, tenantId), inBranch(o.branchId), eq(o.status, "paid"), eq(o.channelType, "delivery"), gte(o.paidAt, start), lt(o.paidAt, end)))
      .orderBy(asc(o.paidAt))
      .limit(20000);

    const bkkDate = (ms: number) => new Date(ms + BKK_OFFSET).toISOString().slice(0, 10);
    const channels = new Map<string, { channelId: string; name: string; gpRate: number; count: number; sales: number; gp: number; missingRef: number; days: Map<string, { day: string; count: number; sales: number; gp: number }> }>();
    for (const r of rows) {
      let ch = channels.get(r.channelId);
      if (!ch) {
        ch = { channelId: r.channelId, name: r.channel ?? "-", gpRate: r.gpRate ?? 0, count: 0, sales: 0, gp: 0, missingRef: 0, days: new Map() };
        channels.set(r.channelId, ch);
      }
      ch.count++;
      ch.sales += r.total;
      ch.gp += r.gp;
      if (!r.externalRef) ch.missingRef++;
      const day = bkkDate(r.paidAt ?? 0);
      const d = ch.days.get(day) ?? { day, count: 0, sales: 0, gp: 0 };
      d.count++;
      d.sales += r.total;
      d.gp += r.gp;
      ch.days.set(day, d);
    }
    return c.json({
      channels: [...channels.values()]
        .sort((a, b) => b.sales - a.sales)
        .map(({ days, ...ch }) => ({ ...ch, net: ch.sales - ch.gp, days: [...days.values()].map((d) => ({ ...d, net: d.sales - d.gp })) })),
      orders: rows.map((r) => ({ ...r, net: r.total - r.gp })),
    });
  })

  /** Bill-level rows for export. */
  .get("/orders", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const inBranch = branchFilter(c, branchId);
    const { start, end } = range(c);
    const o = schema.orders;
    const rows = await c.var.db
      .select({
        orderNo: o.orderNo,
        receiptNo: o.receiptNo,
        status: o.status,
        createdAt: o.createdAt,
        paidAt: o.paidAt,
        channel: schema.channels.name,
        table: schema.diningTables.name,
        subtotal: o.subtotal,
        discount: o.discount,
        promoDiscount: o.promoDiscount,
        branch: schema.branches.name,
        serviceCharge: o.serviceCharge,
        vat: o.vat,
        total: o.total,
        gp: o.gpAmount,
        method: sql<string | null>`(select group_concat(${schema.payments.method}) from ${schema.payments} where ${schema.payments.orderId} = ${o.id})`,
        voidReason: o.voidReason,
      })
      .from(o)
      .leftJoin(schema.channels, eq(schema.channels.id, o.channelId))
      .leftJoin(schema.diningTables, eq(schema.diningTables.id, o.tableId))
      .leftJoin(schema.branches, eq(schema.branches.id, o.branchId))
      .where(and(eq(o.tenantId, tenantId), inBranch(o.branchId), inArray(o.status, ["paid", "void"]), gte(o.createdAt, start), lt(o.createdAt, end)))
      .orderBy(asc(o.createdAt))
      .limit(20000);
    return c.json({ orders: rows });
  });

export const expenseRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("reports.view"))
  .get("/", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const inBranch = branchFilter(c, branchId);
    const { start, end } = range(c);
    const rows = await c.var.db
      .select({ expense: schema.expenses, userName: schema.users.name })
      .from(schema.expenses)
      .leftJoin(schema.users, eq(schema.users.id, schema.expenses.createdBy))
      .where(and(eq(schema.expenses.tenantId, tenantId), inBranch(schema.expenses.branchId), gte(schema.expenses.date, start), lt(schema.expenses.date, end)))
      .orderBy(desc(schema.expenses.date), desc(schema.expenses.createdAt));
    return c.json({ expenses: rows.map((r) => ({ ...r.expense, userName: r.userName })) });
  })
  .post("/", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const { date, ...input } = await body(c, expenseSchema);
    const id = newId();
    await c.var.db.insert(schema.expenses).values({ id, tenantId, branchId, ...input, date: bkkDayStart(date), createdBy: user.id, createdAt: Date.now() });
    await auditLog(c.var.db, user, "expense.create", { type: "expense", id }, { amount: input.amount, category: input.category });
    return c.json({ id }, 201);
  })
  .put("/:id", async (c) => {
    const { tenantId, user } = ctx(c);
    const { date, ...input } = await body(c, expenseSchema);
    const res = await c.var.db
      .update(schema.expenses)
      .set({ ...input, date: bkkDayStart(date) })
      .where(and(eq(schema.expenses.id, c.req.param("id")), eq(schema.expenses.tenantId, tenantId)))
      .returning({ id: schema.expenses.id });
    if (!res.length) return fail(404, "ไม่พบรายการ");
    await auditLog(c.var.db, user, "expense.update", { type: "expense", id: res[0].id }, { amount: input.amount });
    return c.json({ ok: true });
  })
  .delete("/:id", async (c) => {
    const { tenantId, user } = ctx(c);
    const res = await c.var.db
      .delete(schema.expenses)
      .where(and(eq(schema.expenses.id, c.req.param("id")), eq(schema.expenses.tenantId, tenantId)))
      .returning({ id: schema.expenses.id, amount: schema.expenses.amount });
    if (!res.length) return fail(404, "ไม่พบรายการ");
    await auditLog(c.var.db, user, "expense.delete", { type: "expense", id: res[0].id }, { amount: res[0].amount });
    return c.json({ ok: true });
  });
