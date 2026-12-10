// Manager approval: staff without a right (e.g. a cashier giving a refund) can still do it
// when a manager enters their PIN on the same device. The client retries the request with
// the approver's id and PIN in headers once the server answers "approval needed".
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { and, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { can, type Permission, type Role } from "../../shared/permissions";
import type { AppEnv } from "../env";
import { verifyPassword } from "./crypto";
import { rateLimit } from "./rate-limit";

export type Approver = { id: string; name: string; approved: boolean };

/** Who used the right: the signed-in user, or the manager who approved with their PIN. */
export async function authorize(c: Context<AppEnv>, perm: Permission): Promise<Approver> {
  const user = c.var.user!;
  if (can(user.role, perm)) return { id: user.id, name: user.name, approved: false };
  const approverId = c.req.header("x-approver");
  const pin = c.req.header("x-approver-pin");
  if (!approverId || !pin) {
    throw new HTTPException(403, { message: "ต้องให้ผู้จัดการอนุมัติ", cause: { approval: perm } });
  }
  const tenantId = c.var.tenant!.id;
  await rateLimit(c.env, `pin:${tenantId}:${approverId}`, 10, 300);
  const approver = await c.var.db.query.users.findFirst({
    where: and(eq(schema.users.id, approverId), eq(schema.users.tenantId, tenantId)),
  });
  if (!approver || !approver.active || !can(approver.role as Role, perm) || !(await verifyPassword(pin, approver.pinHash))) {
    throw new HTTPException(403, { message: "PIN ผู้อนุมัติไม่ถูกต้อง", cause: { approval: perm } });
  }
  return { id: approver.id, name: approver.name, approved: true };
}
