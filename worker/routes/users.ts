import { Hono } from "hono";
import { and, asc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { userSchema } from "../../shared/schemas";
import type { AppEnv } from "../env";
import { requirePerm, requireTenant, requireUser } from "../middleware";
import { body, fail, newId } from "../lib/http";
import { hashPassword } from "../lib/crypto";
import { auditLog } from "../lib/audit";
import { assertPlanLimit } from "../lib/plans";

const publicCols = {
  id: schema.users.id,
  email: schema.users.email,
  name: schema.users.name,
  role: schema.users.role,
  active: schema.users.active,
  createdAt: schema.users.createdAt,
};

export const userRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("users.manage"))
  .get("/", async (c) => {
    const rows = await c.var.db
      .select({ ...publicCols, hasPin: schema.users.pinHash })
      .from(schema.users)
      .where(eq(schema.users.tenantId, c.var.tenant!.id))
      .orderBy(asc(schema.users.createdAt));
    return c.json({ users: rows.map((u) => ({ ...u, hasPin: !!u.hasPin })) });
  })

  .post("/", async (c) => {
    const input = await body(c, userSchema);
    if (!input.password && !input.pin) fail(422, "ต้องตั้งรหัสผ่านหรือ PIN อย่างน้อยหนึ่งอย่าง");
    const tenantId = c.var.tenant!.id;
    const exists = await c.var.db.query.users.findFirst({
      where: and(eq(schema.users.tenantId, tenantId), eq(schema.users.email, input.email)),
    });
    if (exists) fail(409, "อีเมลนี้มีอยู่แล้ว");
    if (input.active) await assertPlanLimit(c.var.db, c.var.tenant!, "users");
    const id = newId();
    await c.var.db.insert(schema.users).values({
      id,
      tenantId,
      email: input.email,
      name: input.name,
      role: input.role,
      active: input.active,
      passwordHash: input.password ? await hashPassword(input.password) : null,
      pinHash: input.pin ? await hashPassword(input.pin) : null,
      createdAt: Date.now(),
    });
    await auditLog(c.var.db, c.var.user, "user.create", { type: "user", id }, { role: input.role });
    return c.json({ id }, 201);
  })

  .put("/:id", async (c) => {
    const input = await body(c, userSchema);
    const tenantId = c.var.tenant!.id;
    const id = c.req.param("id");
    const target = await c.var.db.query.users.findFirst({
      where: and(eq(schema.users.id, id), eq(schema.users.tenantId, tenantId)),
    });
    if (!target) return fail(404, "ไม่พบผู้ใช้");
    if (id === c.var.user!.id && (input.role !== target.role || !input.active)) {
      fail(422, "ไม่สามารถเปลี่ยนสิทธิ์หรือปิดบัญชีของตัวเองได้");
    }
    if (!target.active && input.active) await assertPlanLimit(c.var.db, c.var.tenant!, "users");
    await c.var.db
      .update(schema.users)
      .set({
        email: input.email,
        name: input.name,
        role: input.role,
        active: input.active,
        ...(input.password ? { passwordHash: await hashPassword(input.password) } : {}),
        ...(input.pin ? { pinHash: await hashPassword(input.pin) } : {}),
      })
      .where(eq(schema.users.id, id));
    if (!input.active) await c.var.db.delete(schema.sessions).where(eq(schema.sessions.userId, id));
    await auditLog(c.var.db, c.var.user, "user.update", { type: "user", id });
    return c.json({ ok: true });
  });
