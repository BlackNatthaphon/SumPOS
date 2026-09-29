// Public, login-free endpoints behind the "collect points" QR on a receipt.
// The claim code in the URL is the only credential; it works once, for CLAIM_DAYS days.
import { Hono } from "hono";
import { z } from "zod";
import { CLAIM_DAYS, CLAIM_TOKEN_RE, claimMessage, oaMessageUrl } from "../../shared/line-bot";
import { phoneSchema } from "../../shared/schemas";
import { DAY_MS } from "../../shared/time";
import type { AppEnv } from "../env";
import { requireTenant } from "../middleware";
import { body, fail } from "../lib/http";
import { rateLimit } from "../lib/rate-limit";
import { claimPoints, findClaim, pointsFor } from "../services/loyalty";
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
    const s = await getSettings(c.var.db, tenantId);
    const { order, reason } = await findClaim(c.var.db, tenantId, token);
    return c.json({
      shop: { name: s.shopName, logoUrl: fileUrl(s.logoKey), primaryColor: s.primaryColor, language: s.language },
      status: !s.loyaltyEnabled ? "disabled" : (reason ?? "open"),
      bill: order ? { receiptNo: order.receiptNo, total: order.total, paidAt: order.paidAt, expiresAt: (order.paidAt ?? 0) + CLAIM_DAYS * DAY_MS } : null,
      points: order && s.loyaltyEnabled ? pointsFor(order.total, s.loyaltyEarnBaht) : 0,
      // "claim on LINE" opens the shop's chat with the claim message typed in
      lineUrl: s.lineBasicId && s.lineToken ? oaMessageUrl(s.lineBasicId, claimMessage(token)) : null,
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
    return c.json({ earned: res.earned });
  });
