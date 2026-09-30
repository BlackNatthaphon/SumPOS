import { Hono } from "hono";
import { and, asc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { promotionSchema } from "../../shared/schemas";
import type { AppEnv } from "../env";
import { requireFeature, requirePerm, requireTenant, requireUser } from "../middleware";
import { body, fail, newId } from "../lib/http";
import { auditLog } from "../lib/audit";

export const promotionRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("menu.manage"), requireFeature("promotions"))
  .get("/", async (c) => {
    const rows = await c.var.db
      .select()
      .from(schema.promotions)
      .where(eq(schema.promotions.tenantId, c.var.tenant!.id))
      .orderBy(asc(schema.promotions.sort), asc(schema.promotions.createdAt));
    return c.json({ promotions: rows });
  })
  .post("/", async (c) => {
    const input = await body(c, promotionSchema);
    const tenantId = c.var.tenant!.id;
    await assertCodeFree(c.var.db, tenantId, input.code, null);
    const id = newId();
    await c.var.db.insert(schema.promotions).values({ id, tenantId, ...input, createdAt: Date.now() });
    await auditLog(c.var.db, c.var.user, "promotion.create", { type: "promotion", id }, { name: input.name });
    return c.json({ id }, 201);
  })
  .put("/:id", async (c) => {
    const input = await body(c, promotionSchema);
    const tenantId = c.var.tenant!.id;
    const id = c.req.param("id");
    await assertCodeFree(c.var.db, tenantId, input.code, id);
    const res = await c.var.db
      .update(schema.promotions)
      .set(input)
      .where(and(eq(schema.promotions.id, id), eq(schema.promotions.tenantId, tenantId)))
      .returning({ id: schema.promotions.id });
    if (!res.length) return fail(404, "ไม่พบโปรโมชัน");
    await auditLog(c.var.db, c.var.user, "promotion.update", { type: "promotion", id }, { name: input.name });
    return c.json({ ok: true });
  })
  .delete("/:id", async (c) => {
    const res = await c.var.db
      .delete(schema.promotions)
      .where(and(eq(schema.promotions.id, c.req.param("id")), eq(schema.promotions.tenantId, c.var.tenant!.id)))
      .returning({ id: schema.promotions.id, name: schema.promotions.name });
    if (!res.length) return fail(404, "ไม่พบโปรโมชัน");
    await auditLog(c.var.db, c.var.user, "promotion.delete", { type: "promotion", id: res[0].id }, { name: res[0].name });
    return c.json({ ok: true });
  });

async function assertCodeFree(db: AppEnv["Variables"]["db"], tenantId: string, code: string | null, selfId: string | null) {
  if (!code) return;
  const dup = await db.query.promotions.findFirst({ where: and(eq(schema.promotions.tenantId, tenantId), eq(schema.promotions.code, code)) });
  if (dup && dup.id !== selfId) fail(409, "โค้ดคูปองนี้มีอยู่แล้ว");
}
