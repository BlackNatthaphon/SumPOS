import { createMiddleware } from "hono/factory";
import { getCookie } from "hono/cookie";
import { drizzle } from "drizzle-orm/d1";
import { and, asc, eq, gt } from "drizzle-orm";
import * as schema from "../db/schema";
import { can, type Permission } from "../shared/permissions";
import type { AppEnv } from "./env";
import { sha256 } from "./lib/crypto";
import { fail } from "./lib/http";
import { slugFromPath } from "./lib/tenant";
import { tenantFeatures } from "./lib/plans";
import type { Feature } from "../shared/features";

export const SESSION_COOKIE = "sid";

/** Attaches db, resolves the tenant from the /api/t/{slug} path and the user from the session cookie. */
export const context = createMiddleware<AppEnv>(async (c, next) => {
  const db = drizzle(c.env.DB, { schema });
  c.set("db", db);

  const slug = slugFromPath(new URL(c.req.url).pathname);
  let tenant = null;
  if (slug) {
    const row = await db.query.tenants.findFirst({ where: eq(schema.tenants.slug, slug) });
    if (!row) return fail(404, "ไม่พบร้านค้านี้");
    tenant = { id: row.id, slug: row.slug, name: row.name, status: row.status, planId: row.planId, paidUntil: row.paidUntil, createdAt: row.createdAt };
    // a suspended shop keeps only its public branding endpoint (so the login page can explain)
    if (row.status === "suspended" && !new URL(c.req.url).pathname.endsWith("/public/tenant")) {
      return fail(403, "ร้านค้านี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ให้บริการ");
    }
  }
  c.set("tenant", tenant);

  c.set("user", null);
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    const sessionId = await sha256(token);
    const row = await db
      .select({ session: schema.sessions, user: schema.users })
      .from(schema.sessions)
      .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
      .where(and(eq(schema.sessions.id, sessionId), gt(schema.sessions.expiresAt, Date.now())))
      .get();
    // a session is only valid for the shop it was issued for
    if (row && row.user.active && row.session.tenantId === (tenant?.id ?? null)) {
      // a session whose branch was closed lands on the shop's first open branch
      if (tenant && !row.session.branchId) {
        const first = await db
          .select({ id: schema.branches.id })
          .from(schema.branches)
          .where(and(eq(schema.branches.tenantId, tenant.id), eq(schema.branches.active, true)))
          .orderBy(asc(schema.branches.createdAt))
          .get();
        if (first) {
          row.session.branchId = first.id;
          await db.update(schema.sessions).set({ branchId: first.id }).where(eq(schema.sessions.id, sessionId));
        }
      }
      c.set("user", {
        id: row.user.id,
        tenantId: row.session.tenantId,
        name: row.user.name,
        email: row.user.email,
        role: row.user.role,
        sessionId,
        branchId: row.session.branchId,
        impersonatorId: row.session.impersonatorId,
      });
    }
  }
  await next();
});

/** Rejects cross-origin state-changing requests (CSRF defence on top of SameSite=Lax). */
export const sameOrigin = createMiddleware<AppEnv>(async (c, next) => {
  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    const origin = c.req.header("origin");
    if (origin && new URL(origin).host !== new URL(c.req.url).host) fail(403, "Cross-origin request blocked");
  }
  await next();
});

export const requireTenant = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get("tenant")) fail(404, "ไม่พบร้านค้านี้");
  await next();
});

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get("user")) fail(401, "กรุณาเข้าสู่ระบบ");
  await next();
});

/** Tenant must not be suspended; expired subscriptions become read-only. */
export const requireActiveTenant = createMiddleware<AppEnv>(async (c, next) => {
  const tenant = c.get("tenant");
  if (tenant) {
    if (tenant.status === "suspended") fail(403, "ร้านค้านี้ถูกระงับการใช้งาน");
    const readOnly = c.req.method === "GET" || c.req.method === "HEAD";
    if (!readOnly && tenant.paidUntil < Date.now()) fail(402, "แพ็กเกจหมดอายุ กรุณาต่ออายุ");
  }
  await next();
});

export const requirePerm = (perm: Permission) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get("user");
    if (!user) fail(401, "กรุณาเข้าสู่ระบบ");
    if (!can(user!.role, perm)) fail(403, "ไม่มีสิทธิ์ใช้งานส่วนนี้");
    await next();
  });

/** The shop's plan must include this paid feature (402 tells the UI to offer an upgrade). */
export const requireFeature = (feature: Feature) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const tenant = c.get("tenant");
    if (!tenant || !(await tenantFeatures(c.get("db"), tenant)).has(feature)) fail(402, "แพ็กเกจปัจจุบันยังไม่มีฟีเจอร์นี้ — อัปเกรดแพ็กเกจเพื่อใช้งาน");
    await next();
  });

export const requireSuperAdmin =createMiddleware<AppEnv>(async (c, next) => {
  const user = c.get("user");
  if (!user || user.role !== "superadmin" || c.get("tenant")) fail(403, "Forbidden");
  await next();
});
