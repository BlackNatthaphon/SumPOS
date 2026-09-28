import { HTTPException } from "hono/http-exception";
import type { Context } from "hono";
import type { z } from "zod";
import type { AppEnv, SessionUser, TenantCtx } from "../env";

export const fail = (status: 400 | 401 | 402 | 403 | 404 | 409 | 422 | 429, message: string): never => {
  throw new HTTPException(status, { message });
};

export async function body<T extends z.ZodType>(c: Context<AppEnv>, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(400, "Invalid JSON body");
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    return fail(422, `${issue.path.join(".") || "body"}: ${issue.message}`);
  }
  return result.data;
}

/** Tenant + user for a tenant-scoped, authenticated route (guarded by requireTenantUser). */
export function ctx(c: Context<AppEnv>): { tenant: TenantCtx; user: SessionUser; tenantId: string; branchId: string } {
  const tenant = c.get("tenant");
  const user = c.get("user");
  if (!tenant || !user) return fail(401, "Unauthorized");
  if (!user.branchId) return fail(409, "ยังไม่ได้เลือกสาขา");
  return { tenant, user, tenantId: tenant.id, branchId: user.branchId };
}

export const newId = () => crypto.randomUUID();
