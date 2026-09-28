import type { Context } from "hono";
import { setCookie, deleteCookie } from "hono/cookie";
import { and, asc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { AppEnv, DB } from "../env";
import { SESSION_COOKIE } from "../middleware";
import { randomToken, sha256 } from "./crypto";
import { tenantApiPath } from "./tenant";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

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
  opts: { userId: string; tenantId: string | null; branchId?: string | null; impersonatorId?: string | null },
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
    expiresAt: now + SESSION_TTL_MS,
    createdAt: now,
  });
  return token;
}

/** The cookie is scoped to the shop's API path, so each shop keeps its own session. */
export function setSessionCookie(c: Context<AppEnv>, token: string, slug: string) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    secure: new URL(c.req.url).protocol === "https:",
    path: tenantApiPath(slug),
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export function clearSessionCookie(c: Context<AppEnv>, slug: string) {
  deleteCookie(c, SESSION_COOKIE, { path: tenantApiPath(slug) });
}
