import { Hono } from "hono";
import { and, asc, desc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { RENEW_MONTHS, renewalAmount } from "../../shared/schemas";
import type { AppEnv } from "../env";
import { requirePerm, requireTenant, requireUser } from "../middleware";
import { fail, newId } from "../lib/http";
import { randomToken } from "../lib/crypto";
import { auditLog } from "../lib/audit";
import { FREE_PLAN_ID, tenantPlan } from "../lib/plans";
import { getPlatformPayment } from "../lib/platform-settings";
import { notifyPlatform } from "../lib/line";
import { formatMoney } from "../../shared/money";

export const SLIP_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const MAX_SLIP_BYTES = 5 * 1024 * 1024;

/** Subscription fields safe to show (the slip itself is only served to super admins). */
export const subscriptionCols = {
  id: schema.subscriptions.id,
  planId: schema.subscriptions.planId,
  months: schema.subscriptions.months,
  startsAt: schema.subscriptions.startsAt,
  endsAt: schema.subscriptions.endsAt,
  amount: schema.subscriptions.amount,
  status: schema.subscriptions.status,
  note: schema.subscriptions.note,
  createdAt: schema.subscriptions.createdAt,
  reviewedAt: schema.subscriptions.reviewedAt,
};

// Deliberately not behind requireActiveTenant: an expired shop must still be able to pay.
export const billingRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("billing.manage"))

  .get("/", async (c) => {
    const tenant = c.var.tenant!;
    const db = c.var.db;
    const [plan, plans, history, payment, referred] = await Promise.all([
      tenantPlan(db, tenant),
      db.select().from(schema.plans).where(eq(schema.plans.active, true)).orderBy(asc(schema.plans.priceMonthly)),
      db
        .select(subscriptionCols)
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.tenantId, tenant.id))
        .orderBy(desc(schema.subscriptions.createdAt))
        .limit(24),
      getPlatformPayment(db),
      db
        .select({ name: schema.tenants.name, rewardedAt: schema.tenants.referralRewardedAt, createdAt: schema.tenants.createdAt })
        .from(schema.tenants)
        .where(eq(schema.tenants.referredBy, tenant.id))
        .orderBy(desc(schema.tenants.createdAt)),
    ]);
    return c.json({
      status: tenant.status,
      paidUntil: tenant.paidUntil,
      // the plan in force now (Free once a Pro period has ended)
      plan,
      onPaidPlan: !!tenant.planId && tenant.planId !== FREE_PLAN_ID && tenant.paidUntil > Date.now(),
      plans,
      history,
      payment,
      // "invite a shop": both get a free month when the invited shop first pays
      referral: { url: `${new URL(c.req.url).origin}/?ref=${tenant.slug}`, shops: referred },
    });
  })

  .post("/renew", async (c) => {
    const tenant = c.var.tenant!;
    const db = c.var.db;
    const form = await c.req.formData();
    const planId = String(form.get("planId") ?? "");
    const months = Number(form.get("months"));
    const file = form.get("slip");

    if (!RENEW_MONTHS.includes(months as (typeof RENEW_MONTHS)[number])) return fail(422, "จำนวนเดือนไม่ถูกต้อง");
    if (!(file instanceof File)) return fail(422, "กรุณาแนบสลิปการโอน");
    const ext = SLIP_TYPES[file.type];
    if (!ext) return fail(422, "สลิปต้องเป็นไฟล์ PNG, JPG หรือ WEBP");
    if (file.size > MAX_SLIP_BYTES) return fail(422, "ไฟล์ต้องไม่เกิน 5MB");

    const plan = await db.query.plans.findFirst({ where: and(eq(schema.plans.id, planId), eq(schema.plans.active, true)) });
    if (!plan || plan.priceMonthly <= 0) return fail(422, "ไม่พบแพ็กเกจ");
    const pending = await db.query.subscriptions.findFirst({
      where: and(eq(schema.subscriptions.tenantId, tenant.id), eq(schema.subscriptions.status, "pending")),
    });
    if (pending) return fail(409, "มีรายการรอตรวจสอบอยู่แล้ว กรุณารอผู้ดูแลระบบยืนยัน");

    // stored outside the public t/ prefix; only /api/admin serves slips
    const slipKey = `slips/${tenant.id}/${randomToken(12)}.${ext}`;
    await c.env.FILES.put(slipKey, file.stream(), { httpMetadata: { contentType: file.type } });
    const id = newId();
    await db.insert(schema.subscriptions).values({
      id,
      tenantId: tenant.id,
      planId: plan.id,
      months,
      // the actual period is fixed when a super admin approves
      startsAt: 0,
      endsAt: 0,
      amount: renewalAmount(plan.priceMonthly, months),
      slipKey,
      status: "pending",
      createdBy: c.var.user!.id,
      createdAt: Date.now(),
    });
    await auditLog(db, c.var.user, "billing.renew.request", { type: "subscription", id }, { planId: plan.id, months });
    notifyPlatform(c, "สลิปใหม่จาก {0} ({1}): {2} × {3} เดือน = {4}", [tenant.name, tenant.slug, plan.name, months, `฿${formatMoney(renewalAmount(plan.priceMonthly, months))}`]);
    return c.json({ id }, 201);
  });
