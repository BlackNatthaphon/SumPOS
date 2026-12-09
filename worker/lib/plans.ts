import { and, count, eq, isNull } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { DB, TenantCtx } from "../env";
import { fail } from "./http";
import { isFeature, type Feature } from "../../shared/features";

// Two plans: Free never expires; Pro is paid. New shops try Pro for 14 days, and a shop whose
// Pro period has ended keeps selling on Free (paid features switch off) instead of being locked.
export const FREE_PLAN_ID = "plan-free";
export const PRO_PLAN_ID = "plan-pro";
export const TRIAL_PLAN_ID = PRO_PLAN_ID;

export type Plan = typeof schema.plans.$inferSelect;
type PlanRef = Pick<TenantCtx, "planId" | "paidUntil">;

/** The plan in force right now: the shop's plan while paid up, otherwise Free. */
export const effectivePlanId = (t: PlanRef, now = Date.now()) => (t.planId && t.planId !== FREE_PLAN_ID && t.paidUntil > now ? t.planId : FREE_PLAN_ID);

export async function tenantPlan(db: DB, tenant: PlanRef) {
  const plan = await db.query.plans.findFirst({ where: eq(schema.plans.id, effectivePlanId(tenant)) });
  return plan ?? null;
}

/** The paid features a shop's current plan includes. */
export async function tenantFeatures(db: DB, tenant: PlanRef): Promise<Set<Feature>> {
  const plan = await tenantPlan(db, tenant);
  return new Set((plan?.features ?? []).filter(isFeature));
}

/** Same, by tenant id (for services that only have the id). */
export async function hasFeature(db: DB, tenantId: string, feature: Feature) {
  const t = await db.query.tenants.findFirst({ where: eq(schema.tenants.id, tenantId), columns: { planId: true, paidUntil: true } });
  return t ? (await tenantFeatures(db, t)).has(feature) : false;
}

/** Stock is on when the plan includes it and the shop switched it on. */
export async function stockOn(db: DB, tenantId: string) {
  const s = await db.query.tenantSettings.findFirst({ where: eq(schema.tenantSettings.tenantId, tenantId), columns: { stockEnabled: true } });
  return !!s?.stockEnabled && (await hasFeature(db, tenantId, "stock"));
}

/** Rejects creating another user/product/branch when the tenant's plan limit is reached. */
export async function assertPlanLimit(db: DB, tenant: TenantCtx, kind: "users" | "products" | "branches", adding = 1) {
  const plan = await tenantPlan(db, tenant);
  if (!plan) return;
  const [row] =
    kind === "users"
      ? await db.select({ n: count() }).from(schema.users).where(and(eq(schema.users.tenantId, tenant.id), eq(schema.users.active, true)))
      : kind === "products"
        ? await db.select({ n: count() }).from(schema.products).where(eq(schema.products.tenantId, tenant.id))
        : await db.select({ n: count() }).from(schema.branches).where(and(eq(schema.branches.tenantId, tenant.id), eq(schema.branches.active, true)));
  const max = kind === "users" ? plan.maxUsers : kind === "products" ? plan.maxProducts : plan.maxBranches;
  if (row.n + adding > max) {
    fail(
      402,
      kind === "users"
        ? `แพ็กเกจ ${plan.name} มีพนักงานได้สูงสุด ${max} คน — อัปเกรดแพ็กเกจเพื่อเพิ่ม`
        : kind === "products"
          ? `แพ็กเกจ ${plan.name} มีเมนูได้สูงสุด ${max} รายการ — อัปเกรดแพ็กเกจเพื่อเพิ่ม`
          : `แพ็กเกจ ${plan.name} มีได้สูงสุด ${max} สาขา — อัปเกรดแพ็กเกจเพื่อเพิ่ม`,
    );
  }
}

/** Adds calendar months, clamping to the end of shorter months (Jan 31 + 1 → Feb 28/29). */
export function addMonths(ts: number, months: number) {
  const d = new Date(ts);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.getTime();
}

export const REFERRAL_MONTHS = 1;

/**
 * After a shop's first paid renewal: if another shop referred it, both get a free month.
 * Runs once per referred shop (guarded by referral_rewarded_at).
 */
export async function rewardReferral(db: DB, tenantId: string, now = Date.now()) {
  const t = await db.query.tenants.findFirst({ where: eq(schema.tenants.id, tenantId) });
  if (!t?.referredBy || t.referralRewardedAt) return null;
  const won = await db
    .update(schema.tenants)
    .set({ referralRewardedAt: now })
    .where(and(eq(schema.tenants.id, t.id), isNull(schema.tenants.referralRewardedAt)))
    .returning({ id: schema.tenants.id });
  if (!won.length) return null;
  const referrer = await db.query.tenants.findFirst({ where: eq(schema.tenants.id, t.referredBy) });
  const extend = (paidUntil: number) => addMonths(Math.max(paidUntil, now), REFERRAL_MONTHS);
  await db.batch([
    db.update(schema.tenants).set({ paidUntil: extend(t.paidUntil) }).where(eq(schema.tenants.id, t.id)),
    ...(referrer && referrer.status !== "suspended" ? [db.update(schema.tenants).set({ paidUntil: extend(referrer.paidUntil) }).where(eq(schema.tenants.id, referrer.id))] : []),
  ]);
  return { referrerId: referrer?.id ?? null };
}

/** A renewal starts when the current period ends, or now if it already lapsed. */
export function renewalPeriod(paidUntil: number, months: number, now = Date.now()) {
  const startsAt = Math.max(now, paidUntil);
  return { startsAt, endsAt: addMonths(startsAt, months) };
}
