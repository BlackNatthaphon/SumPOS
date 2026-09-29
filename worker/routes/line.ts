import { Hono } from "hono";
import type { Context } from "hono";
import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { translate } from "../../shared/i18n";
import type { AppEnv } from "../env";
import { requireTenant } from "../middleware";
import { fail } from "../lib/http";
import { applyWebhookEvents, getPlatformLine, newlyAdded, replyLine, savePlatformLine, verifyLineSignature, type WebhookEvent } from "../lib/line";
import { getSettings } from "./settings";

/** Last webhook call per shop (or "platform"), shown in settings to diagnose setup problems. */
export type WebhookStatus = { at: number; result: "ok" | "bad_signature" | "no_secret"; events: number };
export const webhookStatusKey = (owner: string) => `linehook:${owner}`;

async function readEvents(c: Context<AppEnv>, secret: string | null, owner: string) {
  const raw = await c.req.text();
  const record = (result: WebhookStatus["result"], events = 0) =>
    c.env.KV.put(webhookStatusKey(owner), JSON.stringify({ at: Date.now(), result, events } satisfies WebhookStatus), { expirationTtl: 90 * 86400 });
  if (!secret) {
    await record("no_secret");
    return fail(403, "Invalid signature");
  }
  if (!(await verifyLineSignature(secret, raw, c.req.header("x-line-signature")))) {
    await record("bad_signature");
    return fail(403, "Invalid signature");
  }
  let events: WebhookEvent[];
  try {
    events = ((JSON.parse(raw) as { events?: unknown[] }).events ?? []) as WebhookEvent[];
  } catch {
    return fail(400, "Invalid JSON body");
  }
  await record("ok", events.length);
  return events;
}

/** Webhook URL each shop pastes into its LINE Official Account (Messaging API). */
export const shopLineWebhook = new Hono<AppEnv>().use(requireTenant).post("/webhook", async (c) => {
  const tenantId = c.var.tenant!.id;
  const s = await getSettings(c.var.db, tenantId);
  const events = await readEvents(c, s.lineSecret, tenantId);
  const targets = applyWebhookEvents(s.lineTargets, events);
  if (targets.join() !== s.lineTargets.join()) {
    await c.var.db.update(schema.tenantSettings).set({ lineTargets: targets }).where(eq(schema.tenantSettings.tenantId, tenantId));
    if (s.lineToken) {
      const text = translate(s.language, "เชื่อมต่อการแจ้งเตือนของ {0} แล้ว ✅", [s.shopName]);
      c.executionCtx.waitUntil(Promise.all(newlyAdded(s.lineTargets, targets, events).map((e) => replyLine(s.lineToken!, e.replyToken!, text))));
    }
  }
  return c.json({ ok: true });
});

/** Webhook for the platform owner's own LINE account (new slips etc.). */
export const platformLineWebhook = new Hono<AppEnv>().post("/webhook", async (c) => {
  const line = await getPlatformLine(c.var.db);
  const events = await readEvents(c, line.secret, "platform");
  const targets = applyWebhookEvents(line.targets, events);
  if (targets.join() !== line.targets.join()) {
    await savePlatformLine(c.var.db, { ...line, targets });
    if (line.token) {
      const text = "[POS Cloud] เชื่อมต่อการแจ้งเตือนแล้ว ✅";
      c.executionCtx.waitUntil(Promise.all(newlyAdded(line.targets, targets, events).map((e) => replyLine(line.token!, e.replyToken!, text))));
    }
  }
  return c.json({ ok: true });
});
