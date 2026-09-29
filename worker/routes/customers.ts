import { Hono } from "hono";
import { z } from "zod";
import { and, desc, eq, like, or, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { customerSchema, phoneSchema } from "../../shared/schemas";
import type { AppEnv, DB } from "../env";
import { requirePerm, requireTenant, requireUser } from "../middleware";
import { body, fail, newId } from "../lib/http";
import { auditLog } from "../lib/audit";

export async function findOrCreateCustomer(db: DB, tenantId: string, phone: string, name: string | null) {
  const existing = await db.query.customers.findFirst({ where: and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.phone, phone)) });
  if (existing) {
    if (name && !existing.name) await db.update(schema.customers).set({ name }).where(eq(schema.customers.id, existing.id));
    return { ...existing, name: existing.name ?? name };
  }
  const row = { id: newId(), tenantId, phone, name, createdAt: Date.now() };
  // unique (tenant, phone): a concurrent insert of the same phone just returns that row
  await db.insert(schema.customers).values(row).onConflictDoNothing();
  return (await db.query.customers.findFirst({ where: and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.phone, phone)) }))!;
}

export const customerRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("pos"))

  .get("/", async (c) => {
    const q = (c.req.query("q") ?? "").trim();
    const digits = q.replace(/\D/g, "");
    const rows = await c.var.db
      .select()
      .from(schema.customers)
      .where(
        and(
          eq(schema.customers.tenantId, c.var.tenant!.id),
          q ? or(digits ? like(schema.customers.phone, `%${digits}%`) : undefined, like(schema.customers.name, `%${q}%`)) : undefined,
        ),
      )
      .orderBy(desc(sql`coalesce(${schema.customers.lastVisitAt}, ${schema.customers.createdAt})`))
      .limit(100);
    return c.json({ customers: rows });
  })

  .get("/lookup", async (c) => {
    const parsed = phoneSchema.safeParse(c.req.query("phone") ?? "");
    if (!parsed.success) return c.json({ customer: null });
    const row = await c.var.db.query.customers.findFirst({
      where: and(eq(schema.customers.tenantId, c.var.tenant!.id), eq(schema.customers.phone, parsed.data)),
    });
    return c.json({ customer: row ?? null });
  })

  .post("/", async (c) => {
    const input = await body(c, customerSchema);
    const cust = await findOrCreateCustomer(c.var.db, c.var.tenant!.id, input.phone, input.name);
    return c.json({ customer: cust }, 201);
  })

  .put("/:id", async (c) => {
    const input = await body(c, customerSchema);
    const tenantId = c.var.tenant!.id;
    const dup = await c.var.db.query.customers.findFirst({ where: and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.phone, input.phone)) });
    if (dup && dup.id !== c.req.param("id")) return fail(409, "เบอร์นี้เป็นสมาชิกอยู่แล้ว");
    const res = await c.var.db
      .update(schema.customers)
      .set(input)
      .where(and(eq(schema.customers.id, c.req.param("id")), eq(schema.customers.tenantId, tenantId)))
      .returning({ id: schema.customers.id });
    if (!res.length) return fail(404, "ไม่พบสมาชิก");
    return c.json({ ok: true });
  })

  /** PDPA: a member asked to be forgotten. Past bills stay but no longer point to them. */
  .delete("/:id", requirePerm("order.discount"), async (c) => {
    const tenantId = c.var.tenant!.id;
    const id = c.req.param("id");
    const [, deleted] = await c.var.db.batch([
      c.var.db.update(schema.orders).set({ customerId: null }).where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.customerId, id))),
      c.var.db
        .delete(schema.customers)
        .where(and(eq(schema.customers.id, id), eq(schema.customers.tenantId, tenantId)))
        .returning({ id: schema.customers.id }),
      auditLog(c.var.db, c.var.user, "customer.delete", { type: "customer", id }),
    ]);
    if (!deleted.length) return fail(404, "ไม่พบสมาชิก");
    return c.json({ ok: true });
  })

  /** Manual point correction (e.g. a promotion or a mistake). Managers only. */
  .post("/:id/points", requirePerm("order.discount"), async (c) => {
    const { delta, note } = await body(c, z.object({ delta: z.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0), note: z.string().max(200).nullable().default(null) }));
    const res = await c.var.db
      .update(schema.customers)
      .set({ points: sql`max(0, ${schema.customers.points} + ${delta})` })
      .where(and(eq(schema.customers.id, c.req.param("id")), eq(schema.customers.tenantId, c.var.tenant!.id)))
      .returning({ id: schema.customers.id, points: schema.customers.points });
    if (!res.length) return fail(404, "ไม่พบสมาชิก");
    await auditLog(c.var.db, c.var.user, "customer.points", { type: "customer", id: res[0].id }, { delta, note });
    return c.json({ points: res[0].points });
  });
