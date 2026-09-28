import { Hono } from "hono";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { closeShiftSchema, openShiftSchema } from "../../shared/schemas";
import type { AppEnv, DB } from "../env";
import { requireActiveTenant, requirePerm, requireTenant, requireUser } from "../middleware";
import { body, ctx, fail, newId } from "../lib/http";
import { auditLog } from "../lib/audit";

type Shift = typeof schema.shifts.$inferSelect;

export async function shiftSummary(db: DB, shift: Shift) {
  const [byMethod, counts] = await db.batch([
    db
      .select({
        method: schema.payments.method,
        amount: sql<number>`coalesce(sum(${schema.payments.amount}), 0)`,
        count: sql<number>`count(*)`,
      })
      .from(schema.payments)
      .innerJoin(schema.orders, eq(schema.orders.id, schema.payments.orderId))
      .where(and(eq(schema.orders.shiftId, shift.id), eq(schema.orders.status, "paid")))
      .groupBy(schema.payments.method),
    db
      .select({
        status: schema.orders.status,
        count: sql<number>`count(*)`,
        total: sql<number>`coalesce(sum(${schema.orders.total}), 0)`,
        discount: sql<number>`coalesce(sum(${schema.orders.discount}), 0)`,
      })
      .from(schema.orders)
      .where(eq(schema.orders.shiftId, shift.id))
      .groupBy(schema.orders.status),
  ]);
  const cashSales = byMethod.find((m) => m.method === "cash")?.amount ?? 0;
  return { byMethod, counts, expectedCash: shift.openingCash + cashSales };
}

export const shiftRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("shift.manage"))

  .get("/current", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const shift = await c.var.db.query.shifts.findFirst({
      where: and(eq(schema.shifts.tenantId, tenantId), eq(schema.shifts.branchId, branchId), isNull(schema.shifts.closedAt)),
    });
    if (!shift) return c.json({ shift: null });
    return c.json({ shift: { ...shift, summary: await shiftSummary(c.var.db, shift) } });
  })

  .get("/", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const rows = await c.var.db
      .select()
      .from(schema.shifts)
      .where(and(eq(schema.shifts.tenantId, tenantId), eq(schema.shifts.branchId, branchId)))
      .orderBy(desc(schema.shifts.openedAt))
      .limit(50);
    return c.json({ shifts: rows });
  })

  .post("/open", requireActiveTenant, async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const input = await body(c, openShiftSchema);
    const open = await c.var.db.query.shifts.findFirst({
      where: and(eq(schema.shifts.tenantId, tenantId), eq(schema.shifts.branchId, branchId), isNull(schema.shifts.closedAt)),
    });
    if (open) return fail(409, "มีกะที่เปิดอยู่แล้ว");
    const id = newId();
    await c.var.db.insert(schema.shifts).values({
      id,
      tenantId,
      branchId,
      openedBy: user.id,
      openedAt: Date.now(),
      openingCash: input.openingCash,
    });
    await auditLog(c.var.db, user, "shift.open", { type: "shift", id }, { openingCash: input.openingCash });
    return c.json({ id }, 201);
  })

  .post("/:id/close", requireActiveTenant, async (c) => {
    const { tenantId, user } = ctx(c);
    const input = await body(c, closeShiftSchema);
    const shift = await c.var.db.query.shifts.findFirst({
      where: and(eq(schema.shifts.id, c.req.param("id")), eq(schema.shifts.tenantId, tenantId)),
    });
    if (!shift) return fail(404, "ไม่พบกะ");
    if (shift.closedAt) return fail(409, "กะนี้ปิดไปแล้ว");
    const summary = await shiftSummary(c.var.db, shift);
    await c.var.db
      .update(schema.shifts)
      .set({
        closedBy: user.id,
        closedAt: Date.now(),
        closingCash: input.closingCash,
        expectedCash: summary.expectedCash,
        note: input.note ?? null,
      })
      .where(eq(schema.shifts.id, shift.id));
    await auditLog(c.var.db, user, "shift.close", { type: "shift", id: shift.id }, {
      closingCash: input.closingCash,
      expectedCash: summary.expectedCash,
    });
    return c.json({ summary, difference: input.closingCash - summary.expectedCash });
  });
