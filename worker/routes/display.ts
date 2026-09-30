// Customer-facing screen: the POS device that drives it posts what to show (the bill being
// rung up, the PromptPay QR, "thank you"); every display screen of the branch gets it live.
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { requireFeature, requirePerm, requireTenant, requireUser } from "../middleware";
import { body, ctx } from "../lib/http";
import { notifyKitchen } from "../services/orders";

const displayKey = (tenantId: string, branchId: string) => `display:${tenantId}:${branchId}`;

const stateSchema = z
  .object({
    mode: z.enum(["idle", "cart", "pay", "thanks"]),
    orderNo: z.string().max(20).nullable().default(null),
    items: z
      .array(z.object({ name: z.string().max(200), nameEn: z.string().max(200).nullable().optional(), qty: z.number().int(), lineTotal: z.number().int() }))
      .max(100)
      .default([]),
    subtotal: z.number().int().default(0),
    discount: z.number().int().default(0),
    total: z.number().int().default(0),
    // EMVCo PromptPay payload (the screen renders the QR)
    promptpay: z.string().max(512).nullable().default(null),
    change: z.number().int().nullable().default(null),
  })
  .nullable();

export const displayRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("pos"), requireFeature("queue"))
  .get("/", async (c) => {
    const { tenantId, branchId } = ctx(c);
    return c.json({ state: await c.env.KV.get(displayKey(tenantId, branchId), "json") });
  })
  .post("/", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const { state } = await body(c, z.object({ state: stateSchema }));
    // the latest state, for a screen that (re)connects; the broadcast is what updates it live
    c.executionCtx.waitUntil(c.env.KV.put(displayKey(tenantId, branchId), JSON.stringify(state), { expirationTtl: 12 * 3600 }));
    notifyKitchen(c, branchId, { type: "display", state });
    return c.json({ ok: true });
  });
