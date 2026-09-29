import { Hono } from "hono";
import { z } from "zod";
import { and, asc, count, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { branchSchema } from "../../shared/schemas";
import type { AppEnv } from "../env";
import { requirePerm, requireTenant, requireUser } from "../middleware";
import { body, fail, newId } from "../lib/http";
import { auditLog } from "../lib/audit";
import { assertPlanLimit } from "../lib/plans";

export const branchRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser)

  .get("/", async (c) => {
    const rows = await c.var.db
      .select()
      .from(schema.branches)
      .where(eq(schema.branches.tenantId, c.var.tenant!.id))
      .orderBy(asc(schema.branches.createdAt));
    return c.json({ branches: rows, currentId: c.var.user!.branchId });
  })

  /** Moves this session to another branch (POS, KDS, shifts, stock and reports follow it). */
  .post("/switch", async (c) => {
    const { branchId } = await body(c, z.object({ branchId: z.string() }));
    const branch = await c.var.db.query.branches.findFirst({
      where: and(eq(schema.branches.id, branchId), eq(schema.branches.tenantId, c.var.tenant!.id), eq(schema.branches.active, true)),
    });
    if (!branch) return fail(404, "ไม่พบสาขา");
    await c.var.db.update(schema.sessions).set({ branchId }).where(eq(schema.sessions.id, c.var.user!.sessionId));
    return c.json({ ok: true });
  })

  .post("/", requirePerm("settings.manage"), async (c) => {
    const input = await body(c, branchSchema);
    const tenant = c.var.tenant!;
    if (input.active) await assertPlanLimit(c.var.db, tenant, "branches");
    const id = newId();
    const zoneId = newId();
    await c.var.db.batch([
      c.var.db.insert(schema.branches).values({ id, tenantId: tenant.id, ...input, createdAt: Date.now() }),
      // a branch starts with one zone so tables can be added right away
      c.var.db.insert(schema.zones).values({ id: zoneId, tenantId: tenant.id, branchId: id, name: "โซนหลัก" }),
    ]);
    await auditLog(c.var.db, c.var.user, "branch.create", { type: "branch", id }, { name: input.name });
    return c.json({ id }, 201);
  })

  .put("/:id", requirePerm("settings.manage"), async (c) => {
    const input = await body(c, branchSchema);
    const tenant = c.var.tenant!;
    const id = c.req.param("id");
    const branch = await c.var.db.query.branches.findFirst({ where: and(eq(schema.branches.id, id), eq(schema.branches.tenantId, tenant.id)) });
    if (!branch) return fail(404, "ไม่พบสาขา");
    if (!branch.active && input.active) await assertPlanLimit(c.var.db, tenant, "branches");
    if (branch.active && !input.active) {
      const [active] = await c.var.db
        .select({ n: count() })
        .from(schema.branches)
        .where(and(eq(schema.branches.tenantId, tenant.id), eq(schema.branches.active, true)));
      if (active.n <= 1) return fail(422, "ต้องมีสาขาที่เปิดใช้งานอย่างน้อย 1 สาขา");
    }
    await c.var.db.update(schema.branches).set(input).where(eq(schema.branches.id, id));
    // sessions sitting on a closed branch move to the first open one on next switch/login
    if (!input.active) await c.var.db.update(schema.sessions).set({ branchId: null }).where(eq(schema.sessions.branchId, id));
    await auditLog(c.var.db, c.var.user, "branch.update", { type: "branch", id }, { active: input.active });
    return c.json({ ok: true });
  });
