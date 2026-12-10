import { Hono } from "hono";
import { and, eq, isNotNull } from "drizzle-orm";
import * as schema from "../../db/schema";
import { loginSchema, pinLoginSchema } from "../../shared/schemas";
import { can, PERMISSIONS } from "../../shared/permissions";
import type { AppEnv } from "../env";
import { requireTenant, requireUser } from "../middleware";
import { verifyPassword } from "../lib/crypto";
import { body, fail } from "../lib/http";
import { clearSessionCookie, createSession, setSessionCookie } from "../lib/session";
import { rateLimit } from "../lib/rate-limit";
import { auditLog } from "../lib/audit";
import { tenantApiPath } from "../lib/tenant";

// Verified against when the user does not exist, so timing does not reveal valid emails.
export const DUMMY_HASH = "pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export const clientIp = (req: Request) => req.headers.get("cf-connecting-ip") ?? "local";

export const authRoutes = new Hono<AppEnv>()
  .use(requireTenant)
  .post("/login", async (c) => {
    const input = await body(c, loginSchema);
    const tenant = c.var.tenant!;
    await rateLimit(c.env, `login:${clientIp(c.req.raw)}`, 20, 600);

    const user = await c.var.db.query.users.findFirst({
      where: and(eq(schema.users.email, input.email), eq(schema.users.tenantId, tenant.id)),
    });
    const ok = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok || !user.active) return fail(401, "อีเมลหรือรหัสผ่านไม่ถูกต้อง");

    const token = await createSession(c.var.db, { userId: user.id, tenantId: user.tenantId });
    setSessionCookie(c, token, tenantApiPath(tenant.slug));
    await auditLog(c.var.db, { id: user.id, tenantId: user.tenantId, impersonatorId: null }, "auth.login");
    return c.json({ ok: true });
  })

  .post("/logout", async (c) => {
    const user = c.var.user;
    if (user) await c.var.db.delete(schema.sessions).where(eq(schema.sessions.id, user.sessionId));
    clearSessionCookie(c, tenantApiPath(c.var.tenant!.slug));
    return c.json({ ok: true });
  })

  .get("/me", async (c) => {
    const user = c.var.user;
    if (!user) return c.json({ user: null });
    return c.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        branchId: user.branchId,
        impersonating: !!user.impersonatorId,
        permissions: PERMISSIONS.filter((p) => can(user.role, p)),
      },
    });
  })

  // Staff who can switch in with a PIN on this (already signed-in) device.
  .get("/staff", requireUser, async (c) => {
    const rows = await c.var.db
      .select({ id: schema.users.id, name: schema.users.name, role: schema.users.role })
      .from(schema.users)
      .where(
        and(
          eq(schema.users.tenantId, c.var.tenant!.id),
          eq(schema.users.active, true),
          isNotNull(schema.users.pinHash),
        ),
      );
    return c.json({ staff: rows });
  })

  // Everyone working in the shop, to pick who performed a service item.
  .get("/team", requireUser, async (c) => {
    const rows = await c.var.db
      .select({ id: schema.users.id, name: schema.users.name, role: schema.users.role })
      .from(schema.users)
      .where(and(eq(schema.users.tenantId, c.var.tenant!.id), eq(schema.users.active, true)));
    return c.json({ team: rows });
  })

  .post("/switch", requireUser, async (c) => {
    const input = await body(c, pinLoginSchema);
    const current = c.var.user!;
    await rateLimit(c.env, `pin:${c.var.tenant!.id}:${input.userId}`, 10, 300);

    const target = await c.var.db.query.users.findFirst({
      where: and(eq(schema.users.id, input.userId), eq(schema.users.tenantId, c.var.tenant!.id)),
    });
    if (!target || !target.active || !(await verifyPassword(input.pin, target.pinHash))) {
      return fail(401, "PIN ไม่ถูกต้อง");
    }

    await c.var.db.delete(schema.sessions).where(eq(schema.sessions.id, current.sessionId));
    const token = await createSession(c.var.db, {
      userId: target.id,
      tenantId: target.tenantId,
      branchId: current.branchId,
    });
    setSessionCookie(c, token, tenantApiPath(c.var.tenant!.slug));
    return c.json({ ok: true });
  });
