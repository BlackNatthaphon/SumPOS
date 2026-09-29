import type { Context } from "hono";
import { setCookie, deleteCookie } from "hono/cookie";
import { and, asc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { AppEnv, DB } from "../env";
import { SESSION_COOKIE } from "../middleware";
import { randomToken, sha256 } from "./crypto";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const IMPERSONATION_TTL_MS = 2 * 60 * 60 * 1000;

export async function defaultBranchId(db: DB, tenantId: string) {
  const branch = await db
    .select({ id: schema.branches.id })
    .from(schema.branches)
    .where(and(eq(schema.branches.tenantId, tenantId), eq(schema.branches.active, true)))
    .orderBy(asc(schema.branches.createdAt))
    .get();
  return branch?.id ?? null;
}

/** Creates a session row and returns the raw token (only its hash is stored). */
export async function createSession(
  db: DB,
  opts: { userId: string; tenantId: string | null; branchId?: string | null; impersonatorId?: string | null; ttlMs?: number },
) {
  const token = randomToken();
  const now = Date.now();
  const branchId = opts.branchId ?? (opts.tenantId ? await defaultBranchId(db, opts.tenantId) : null);
  await db.insert(schema.sessions).values({
    id: await sha256(token),
    userId: opts.userId,
    tenantId: opts.tenantId,
    branchId,
    impersonatorId: opts.impersonatorId ?? null,
    expiresAt: now + (opts.ttlMs ?? SESSION_TTL_MS),
    createdAt: now,
  });
  return token;
}

/**
 * The cookie is scoped to one API path (a shop's /api/t/{slug}, or /api/admin), so every
 * shop and the platform admin keep independent sessions in the same browser.
 */
export function setSessionCookie(c: Context<AppEnv>, token: string, path: string, ttlMs = SESSION_TTL_MS) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    secure: new URL(c.req.url).protocol === "https:",
    path,
    maxAge: ttlMs / 1000,
  });
}

export function clearSessionCookie(c: Context<AppEnv>, path: string) {
  deleteCookie(c, SESSION_COOKIE, { path });
}
