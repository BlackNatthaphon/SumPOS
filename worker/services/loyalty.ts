import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { CLAIM_DAYS } from "../../shared/line-bot";
import { addStamps, removeStamps, stampsEarned, type StampLine } from "../../shared/stamps";
import { DAY_MS } from "../../shared/time";
import * as schema from "../../db/schema";
import type { DB } from "../env";
import { getSettings } from "../routes/settings";
import { hasFeature } from "../lib/plans";

type LoyaltyOrder = {
  id: string;
  tenantId: string;
  customerId: string | null;
  total: number;
  pointsRedeemed: number;
  pointsEarned: number;
  stampRewardsUsed?: number;
  stampsEarned?: number;
};

/** Points for a paid bill: 1 point per `earnBaht` of the total, rounded down. */
export const pointsFor = (totalSatang: number, earnBaht: number) => Math.floor(totalSatang / 100 / earnBaht);

/** The bill's non-void items in the shape the stamp card needs. */
export async function orderStampLines(db: DB, orderId: string): Promise<StampLine[]> {
  return db
    .select({ productId: schema.orderItems.productId, categoryId: schema.products.categoryId, unitPrice: schema.orderItems.unitPrice, qty: schema.orderItems.qty })
    .from(schema.orderItems)
    .leftJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
    .where(and(eq(schema.orderItems.orderId, orderId), ne(schema.orderItems.kitchenStatus, "void")));
}

/**
 * On payment: spend redeemed points and free items, add earned points and stamps, update
 * visit stats. Returns the points earned (stamps are stored on the order).
 */
export async function settleLoyalty(db: DB, order: LoyaltyOrder, paidAt: number) {
  if (!order.customerId) return 0;
  const s = await getSettings(db, order.tenantId);
  const earned = s.loyaltyEnabled ? pointsFor(order.total, s.loyaltyEarnBaht) : 0;
  const used = order.stampRewardsUsed ?? 0;
  const stampsOn = s.stampEnabled && (await hasFeature(db, order.tenantId, "loyalty_plus"));
  const stamps = stampsOn ? stampsEarned(s, await orderStampLines(db, order.id), used) : 0;
  const c = schema.customers;
  const member = await db.query.customers.findFirst({ where: eq(c.id, order.customerId) });
  if (!member) return 0;
  const card = addStamps({ stamps: member.stamps, rewards: member.stampRewards }, stamps, used, s.stampGoal);
  await db.batch([
    db
      .update(c)
      .set({
        points: sql`max(0, ${c.points} - ${order.pointsRedeemed} + ${earned})`,
        stamps: card.stamps,
        stampRewards: card.rewards,
        visits: sql`${c.visits} + 1`,
        totalSpent: sql`${c.totalSpent} + ${order.total}`,
        lastVisitAt: paidAt,
      })
      .where(eq(c.id, order.customerId)),
    db.update(schema.orders).set({ pointsEarned: earned, stampsEarned: stamps }).where(eq(schema.orders.id, order.id)),
  ]);
  return earned;
}

export type ClaimResult =
  | { ok: true; earned: number; orderId: string }
  | { ok: false; reason: "not_found" | "claimed" | "expired" | "void" | "disabled" };

/** Looks up a receipt claim code and says whether it can still be claimed. */
export async function findClaim(db: DB, tenantId: string, token: string) {
  const order = await db.query.orders.findFirst({ where: and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.claimToken, token)) });
  if (!order) return { order: null, reason: "not_found" as const };
  if (order.status !== "paid") return { order, reason: "void" as const };
  if (order.customerId) return { order, reason: "claimed" as const };
  if ((order.paidAt ?? 0) + CLAIM_DAYS * DAY_MS < Date.now()) return { order, reason: "expired" as const };
  return { order, reason: null };
}

/**
 * Gives a receipt's points to a member, once. The bill is claimed with a conditional UPDATE
 * (only while it has no member), so two scans at the same moment cannot both earn.
 */
export async function claimPoints(db: DB, tenantId: string, token: string, customerId: string): Promise<ClaimResult> {
  const s = await getSettings(db, tenantId);
  if (!s.loyaltyEnabled && !s.stampEnabled) return { ok: false, reason: "disabled" };
  const { order, reason } = await findClaim(db, tenantId, token);
  if (!order || reason) return { ok: false, reason: reason ?? "not_found" };
  const won = await db
    .update(schema.orders)
    .set({ customerId })
    .where(and(eq(schema.orders.id, order.id), isNull(schema.orders.customerId), eq(schema.orders.status, "paid")))
    .returning({ id: schema.orders.id });
  if (!won.length) return { ok: false, reason: "claimed" };
  const earned = await settleLoyalty(db, { ...order, customerId, pointsRedeemed: 0 }, order.paidAt ?? Date.now());
  return { ok: true, earned, orderId: order.id };
}

/** On voiding a paid bill: give back redeemed points and take back earned ones. */
export async function reverseLoyalty(db: DB, order: LoyaltyOrder) {
  if (!order.customerId) return;
  const c = schema.customers;
  const member = await db.query.customers.findFirst({ where: eq(c.id, order.customerId) });
  if (!member) return;
  const { stampGoal } = await getSettings(db, order.tenantId);
  const card = removeStamps({ stamps: member.stamps, rewards: member.stampRewards }, order.stampsEarned ?? 0, order.stampRewardsUsed ?? 0, stampGoal);
  await db
    .update(c)
    .set({
      stamps: card.stamps,
      stampRewards: card.rewards,
      points: sql`max(0, ${c.points} + ${order.pointsRedeemed} - ${order.pointsEarned})`,
      visits: sql`max(0, ${c.visits} - 1)`,
      totalSpent: sql`max(0, ${c.totalSpent} - ${order.total})`,
    })
    .where(eq(c.id, order.customerId));
}
