import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { PlatformPayment } from "../../shared/schemas";
import type { DB } from "../env";

const EMPTY_PAYMENT: PlatformPayment = { promptpayId: null, bankName: null, accountName: null, accountNo: null, contact: null, note: null };

export async function getPlatformPayment(db: DB): Promise<PlatformPayment> {
  const row = await db.query.platformSettings.findFirst({ where: eq(schema.platformSettings.key, "payment") });
  return { ...EMPTY_PAYMENT, ...((row?.value as Partial<PlatformPayment>) ?? {}) };
}

export function savePlatformPayment(db: DB, value: PlatformPayment) {
  const now = Date.now();
  return db
    .insert(schema.platformSettings)
    .values({ key: "payment", value, updatedAt: now })
    .onConflictDoUpdate({ target: schema.platformSettings.key, set: { value, updatedAt: now } });
}
