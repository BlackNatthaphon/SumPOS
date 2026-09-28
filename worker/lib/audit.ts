import * as schema from "../../db/schema";
import type { DB, SessionUser } from "../env";
import { newId } from "./http";

export function auditLog(
  db: DB,
  user: Pick<SessionUser, "id" | "tenantId" | "impersonatorId"> | null,
  action: string,
  entity?: { type: string; id: string },
  data?: Record<string, unknown>,
) {
  return db.insert(schema.auditLogs).values({
    id: newId(),
    tenantId: user?.tenantId ?? null,
    userId: user?.id ?? null,
    action,
    entity: entity?.type ?? null,
    entityId: entity?.id ?? null,
    data: user?.impersonatorId ? { ...data, impersonatorId: user.impersonatorId } : (data ?? null),
    createdAt: Date.now(),
  });
}
