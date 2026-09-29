import { Hono } from "hono";
import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { AppEnv } from "../env";
import { requireTenant } from "../middleware";
import { fail } from "../lib/http";
import { applyWebhookEvents, getPlatformLine, savePlatformLine, verifyLineSignature } from "../lib/line";
import { getSettings } from "./settings";

async function readEvents(req: Request, secret: string | null) {
  const raw = await req.text();
  if (!secret || !(await verifyLineSignature(secret, raw, req.headers.get("x-line-signature") ?? undefined))) {
    return fail(403, "Invalid signature");
  }
  try {
    return ((JSON.parse(raw) as { events?: unknown[] }).events ?? []) as Parameters<typeof applyWebhookEvents>[1];
  } catch {
    return fail(400, "Invalid JSON body");
  }
}

/** Webhook URL each shop pastes into its LINE Official Account (Messaging API). */
export const shopLineWebhook = new Hono<AppEnv>().use(requireTenant).post("/webhook", async (c) => {
  const tenantId = c.var.tenant!.id;
  const s = await getSettings(c.var.db, tenantId);
  const events = await readEvents(c.req.raw, s.lineSecret);
  const targets = applyWebhookEvents(s.lineTargets, events);
  if (targets.join() !== s.lineTargets.join()) {
    await c.var.db.update(schema.tenantSettings).set({ lineTargets: targets }).where(eq(schema.tenantSettings.tenantId, tenantId));
  }
  return c.json({ ok: true });
});

/** Webhook for the platform owner's own LINE account (new slips etc.). */
export const platformLineWebhook = new Hono<AppEnv>().post("/webhook", async (c) => {
  const line = await getPlatformLine(c.var.db);
  const events = await readEvents(c.req.raw, line.secret);
  const targets = applyWebhookEvents(line.targets, events);
  if (targets.join() !== line.targets.join()) await savePlatformLine(c.var.db, { ...line, targets });
  return c.json({ ok: true });
});
