// Public, login-free endpoints behind the QR on a receipt: the customer's order page (live
// kitchen status) and, for a bill paid without a member, collecting its points/stamps once.
// The code in the URL is the only credential; claiming works once, for CLAIM_DAYS days.
import { Hono } from "hono";
import { z } from "zod";
import { and, eq, ne } from "drizzle-orm";
import * as schema from "../../db/schema";
import { CLAIM_DAYS, CLAIM_TOKEN_RE, claimMessage, oaMessageUrl, orderStage, trackMessage } from "../../shared/line-bot";
import { stampsEarned } from "../../shared/stamps";
import { phoneSchema } from "../../shared/schemas";
import { DAY_MS } from "../../shared/time";
import type { AppEnv } from "../env";
import { requireTenant } from "../middleware";
import { body, fail } from "../lib/http";
import { rateLimit } from "../lib/rate-limit";
import { claimPoints, findClaim, orderStampLines, pointsFor } from "../services/loyalty";
import { CLAIM_MESSAGE, pushMemberPoints } from "../services/line-bot";
import { findOrCreateCustomer } from "./customers";
import { fileUrl, getSettings } from "./settings";
import { clientIp } from "./auth";

const MESSAGES = CLAIM_MESSAGE;

const tokenOf = (raw: string | undefined) => {
  const token = (raw ?? "").toUpperCase();
  return CLAIM_TOKEN_RE.test(token) ? token : fail(404, "ไม่พบบิลนี้");
};

export const claimRoutes = new Hono<AppEnv>()
  .use(requireTenant)

  .get("/:token", async (c) => {
    const tenantId = c.var.tenant!.id;
    const token = tokenOf(c.req.param("token"));
    const db = c.var.db;
    const s = await getSettings(db, tenantId);
    const { order, reason } = await findClaim(db, tenantId, token);
    const items = order
      ? await db
          .select({
            name: schema.orderItems.name,
            nameEn: schema.orderItems.nameEn,
            variantName: schema.orderItems.variantName,
            variantNameEn: schema.orderItems.variantNameEn,
            qty: schema.orderItems.qty,
            kitchenStatus: schema.orderItems.kitchenStatus,
          })
          .from(schema.orderItems)
          .where(and(eq(schema.orderItems.orderId, order.id), ne(schema.orderItems.kitchenStatus, "void")))
      : [];
    const rewardsOn = s.loyaltyEnabled || s.stampEnabled;
    const lineReady = !!(s.lineBasicId && s.lineToken);
    return c.json({
      shop: { name: s.shopName, logoUrl: fileUrl(s.logoKey), primaryColor: s.primaryColor, language: s.language },
      status: !rewardsOn ? "disabled" : (reason ?? "open"),
      bill: order ? { receiptNo: order.receiptNo, total: order.total, paidAt: order.paidAt, expiresAt: (order.paidAt ?? 0) + CLAIM_DAYS * DAY_MS } : null,
      points: order && s.loyaltyEnabled ? pointsFor(order.total, s.loyaltyEarnBaht) : 0,
      stamps: order && s.stampEnabled ? stampsEarned(s, await orderStampLines(db, order.id), 0) : 0,
      // live order status (the page polls it) — takeaway customers watch for "ready"
      order: order
        ? { orderNo: order.orderNo, channelType: order.channelType, stage: order.status === "void" ? "void" : orderStage(items.map((i) => i.kitchenStatus)), items }
        : null,
      // "claim on LINE" / "tell me on LINE" open the shop's chat with the message typed in
      lineUrl: lineReady ? oaMessageUrl(s.lineBasicId!, claimMessage(token)) : null,
      lineTrackUrl: lineReady ? oaMessageUrl(s.lineBasicId!, trackMessage(token)) : null,
    });
  })

  .post("/:token", async (c) => {
    const tenantId = c.var.tenant!.id;
    const token = tokenOf(c.req.param("token"));
    await rateLimit(c.env, `claim:${clientIp(c.req.raw)}`, 10, 600);
    const { phone } = await body(c, z.object({ phone: phoneSchema }));
    const pre = await findClaim(c.var.db, tenantId, token);
    if (pre.reason) return fail(409, MESSAGES[pre.reason]);
    const member = await findOrCreateCustomer(c.var.db, tenantId, phone, null);
    const res = await claimPoints(c.var.db, tenantId, token, member.id);
    if (!res.ok) return fail(409, MESSAGES[res.reason]);
    pushMemberPoints(c, member.id, res.earned);
    const paid = await c.var.db.query.orders.findFirst({ where: eq(schema.orders.id, res.orderId) });
    return c.json({ earned: res.earned, stamps: paid?.stampsEarned ?? 0 });
  });
