import { eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { DB } from "../env";
import { getSettings } from "../routes/settings";

type LoyaltyOrder = { id: string; tenantId: string; customerId: string | null; total: number; pointsRedeemed: number; pointsEarned: number };

/** Points for a paid bill: 1 point per `earnBaht` of the total, rounded down. */
export const pointsFor = (totalSatang: number, earnBaht: number) => Math.floor(totalSatang / 100 / earnBaht);

/** On payment: spend the redeemed points, add the earned ones, update visit stats. */
export async function settleLoyalty(db: DB, order: LoyaltyOrder, paidAt: number) {
  if (!order.customerId) return 0;
  const s = await getSettings(db, order.tenantId);
  const earned = s.loyaltyEnabled ? pointsFor(order.total, s.loyaltyEarnBaht) : 0;
  const c = schema.customers;
  await db.batch([
    db
      .update(c)
      .set({
        points: sql`max(0, ${c.points} - ${order.pointsRedeemed} + ${earned})`,
        visits: sql`${c.visits} + 1`,
        totalSpent: sql`${c.totalSpent} + ${order.total}`,
        lastVisitAt: paidAt,
      })
      .where(eq(c.id, order.customerId)),
    db.update(schema.orders).set({ pointsEarned: earned }).where(eq(schema.orders.id, order.id)),
  ]);
  return earned;
}

/** On voiding a paid bill: give back redeemed points and take back earned ones. */
export async function reverseLoyalty(db: DB, order: LoyaltyOrder) {
  if (!order.customerId) return;
  const c = schema.customers;
  await db
    .update(c)
    .set({
      points: sql`max(0, ${c.points} + ${order.pointsRedeemed} - ${order.pointsEarned})`,
      visits: sql`max(0, ${c.visits} - 1)`,
      totalSpent: sql`max(0, ${c.totalSpent} - ${order.total})`,
    })
    .where(eq(c.id, order.customerId));
}
