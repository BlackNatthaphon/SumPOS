// Staff clock in / out with their PIN on the shop's POS device, and a monthly hours summary.
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import { and, asc, eq, gte, isNotNull, isNull, lt } from "drizzle-orm";
import * as schema from "../../db/schema";
import { rangeSchema } from "../../shared/schemas";
import { bkkRange } from "../../shared/time";
import type { AppEnv } from "../env";
import { requireFeature, requirePerm, requireTenant, requireUser } from "../middleware";
import { body, ctx, fail, newId } from "../lib/http";
import { verifyPassword } from "../lib/crypto";
import { rateLimit } from "../lib/rate-limit";

// an open shift longer than this is treated as "forgot to clock out"
const MAX_SHIFT_MS = 16 * 3600 * 1000;

function range(c: Context<AppEnv>) {
  const parsed = rangeSchema.safeParse({ from: c.req.query("from"), to: c.req.query("to") });
  if (!parsed.success) return fail(422, "ช่วงวันที่ไม่ถูกต้อง");
  return bkkRange(parsed.data.from, parsed.data.to);
}

export const timeClockRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requireFeature("timeclock"))

  /** Staff who can clock in (have a PIN), and whether each one is on shift now. */
  // any signed-in device of the shop (kitchen staff clock in too)
  .get("/staff", async (c) => {
    const { tenantId } = ctx(c);
    const db = c.var.db;
    const [staff, open] = await Promise.all([
      db
        .select({ id: schema.users.id, name: schema.users.name, role: schema.users.role })
        .from(schema.users)
        .where(and(eq(schema.users.tenantId, tenantId), eq(schema.users.active, true), isNotNull(schema.users.pinHash)))
        .orderBy(asc(schema.users.name)),
      db
        .select({ userId: schema.timeClock.userId, inAt: schema.timeClock.inAt })
        .from(schema.timeClock)
        .where(and(eq(schema.timeClock.tenantId, tenantId), isNull(schema.timeClock.outAt), gte(schema.timeClock.inAt, Date.now() - MAX_SHIFT_MS))),
    ]);
    return c.json({ staff: staff.map((s) => ({ ...s, inAt: open.find((o) => o.userId === s.id)?.inAt ?? null })) });
  })

  /** Clock in, or out if already in. The PIN proves it is really that person. */
  .post("/punch", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const { userId, pin } = await body(c, z.object({ userId: z.string(), pin: z.string().regex(/^\d{4,6}$/) }));
    await rateLimit(c.env, `punch:${tenantId}:${userId}`, 10, 300);
    const db = c.var.db;
    const staff = await db.query.users.findFirst({ where: and(eq(schema.users.id, userId), eq(schema.users.tenantId, tenantId)) });
    if (!staff || !staff.active || !(await verifyPassword(pin, staff.pinHash))) return fail(401, "PIN ไม่ถูกต้อง");
    const now = Date.now();
    const open = await db.query.timeClock.findFirst({
      where: and(eq(schema.timeClock.userId, userId), isNull(schema.timeClock.outAt), gte(schema.timeClock.inAt, now - MAX_SHIFT_MS)),
    });
    if (open) {
      await db.update(schema.timeClock).set({ outAt: now }).where(eq(schema.timeClock.id, open.id));
      return c.json({ action: "out", name: staff.name, at: now, minutes: Math.round((now - open.inAt) / 60000) });
    }
    await db.insert(schema.timeClock).values({ id: newId(), tenantId, branchId, userId, inAt: now });
    return c.json({ action: "in", name: staff.name, at: now, minutes: 0 });
  })

  /** Every punch in a date range, plus hours per person. */
  .get("/", requirePerm("users.manage"), async (c) => {
    const { tenantId } = ctx(c);
    const { start, end } = range(c);
    const rows = await c.var.db
      .select({ id: schema.timeClock.id, userId: schema.timeClock.userId, name: schema.users.name, inAt: schema.timeClock.inAt, outAt: schema.timeClock.outAt, branch: schema.branches.name })
      .from(schema.timeClock)
      .innerJoin(schema.users, eq(schema.users.id, schema.timeClock.userId))
      .leftJoin(schema.branches, eq(schema.branches.id, schema.timeClock.branchId))
      .where(and(eq(schema.timeClock.tenantId, tenantId), gte(schema.timeClock.inAt, start), lt(schema.timeClock.inAt, end)))
      .orderBy(asc(schema.timeClock.inAt));
    const summary = new Map<string, { userId: string; name: string; minutes: number; shifts: number; missingOut: number }>();
    for (const r of rows) {
      const s = summary.get(r.userId) ?? { userId: r.userId, name: r.name, minutes: 0, shifts: 0, missingOut: 0 };
      s.shifts++;
      if (r.outAt) s.minutes += Math.round((r.outAt - r.inAt) / 60000);
      else if (Date.now() - r.inAt > MAX_SHIFT_MS) s.missingOut++;
      summary.set(r.userId, s);
    }
    return c.json({ entries: rows, summary: [...summary.values()].sort((a, b) => b.minutes - a.minutes) });
  })

  /** Manager fixes a punch (e.g. forgot to clock out). */
  .put("/:id", requirePerm("users.manage"), async (c) => {
    const { tenantId } = ctx(c);
    const { inAt, outAt } = await body(c, z.object({ inAt: z.number().int(), outAt: z.number().int().nullable() }));
    if (outAt !== null && outAt <= inAt) return fail(422, "เวลาออกต้องหลังเวลาเข้า");
    const res = await c.var.db
      .update(schema.timeClock)
      .set({ inAt, outAt })
      .where(and(eq(schema.timeClock.id, c.req.param("id")), eq(schema.timeClock.tenantId, tenantId)))
      .returning({ id: schema.timeClock.id });
    if (!res.length) return fail(404, "ไม่พบรายการ");
    return c.json({ ok: true });
  });
