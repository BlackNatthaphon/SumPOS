import { and, eq, inArray, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { AppliedPromo, Promo } from "../../shared/promotions";
import type { DB } from "../env";
import { hasFeature } from "../lib/plans";

/** Active promotions of a shop, in the shape the shared engine expects. */
export async function loadPromotions(db: DB, tenantId: string): Promise<Promo[]> {
  // a plan without promotions applies none (they stay saved for an upgrade)
  if (!(await hasFeature(db, tenantId, "promotions"))) return [];
  return db
    .select()
    .from(schema.promotions)
    .where(and(eq(schema.promotions.tenantId, tenantId), eq(schema.promotions.active, true)));
}

/** Counts a use of each applied promotion (sign -1 gives it back when a paid bill is voided). */
export function countPromoUse(db: DB, applied: AppliedPromo[], sign: 1 | -1 = 1) {
  if (!applied.length) return null;
  const p = schema.promotions;
  return db
    .update(p)
    .set({ usedCount: sql`max(0, ${p.usedCount} + ${sign})` })
    .where(inArray(p.id, applied.map((a) => a.id)));
}
