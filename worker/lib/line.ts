// LINE Messaging API (LINE Notify was shut down in 2025). Each shop brings its own
// Official Account: a channel access token to send, a channel secret to verify webhooks.
// Recipients are collected automatically from the webhook when someone adds the bot as a
// friend (user ID) or invites it to a group (group ID).
import type { Context } from "hono";
import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { translate } from "../../shared/i18n";
import type { LINE_EVENTS } from "../../shared/schemas";
import type { AppEnv, DB } from "../env";
import { timingSafeEqual } from "./crypto";

export type LineEvent = (typeof LINE_EVENTS)[number];

const MAX_TEXT = 4900; // LINE's limit is 5000 characters

export async function pushLine(token: string, targets: string[], text: string) {
  let sent = 0;
  let error: string | null = null;
  for (const to of targets) {
    const res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ to, messages: [{ type: "text", text: text.slice(0, MAX_TEXT) }] }),
    }).catch((e: unknown) => ({ ok: false, status: 0, text: async () => String(e) }) as const);
    if (res.ok) sent++;
    else error = `${res.status} ${(await res.text()).slice(0, 200)}`;
  }
  return { ok: sent > 0 || targets.length === 0, sent, error };
}

/** X-Line-Signature: base64(HMAC-SHA256(channel secret, raw body)). */
export async function verifyLineSignature(secret: string, rawBody: string, signature: string | undefined) {
  if (!signature) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(rawBody)));
  let expected: Uint8Array;
  try {
    expected = Uint8Array.from(atob(signature), (ch) => ch.charCodeAt(0));
  } catch {
    return false;
  }
  return timingSafeEqual(mac, expected);
}

export type WebhookEvent = {
  type: string;
  replyToken?: string;
  source?: { type: string; userId?: string; groupId?: string; roomId?: string };
  message?: { type: string; text?: string };
};

const sourceId = (e: WebhookEvent) => {
  const s = e.source;
  return s?.type === "group" ? s.groupId : s?.type === "room" ? s.roomId : s?.userId;
};

/**
 * Applies follow/join (add) and unfollow/leave (remove) events to a recipient list.
 * A message also adds its sender: someone who befriended the bot before the webhook was
 * set up never produces another follow event, so "send the bot anything" connects them.
 */
export function applyWebhookEvents(targets: string[], events: WebhookEvent[]) {
  const set = new Set(targets);
  for (const e of events) {
    const id = sourceId(e);
    if (!id) continue;
    if (e.type === "follow" || e.type === "join" || e.type === "message") set.add(id);
    if (e.type === "unfollow" || e.type === "leave") set.delete(id);
  }
  return [...set].slice(0, 10);
}

/** Events whose sender just became a recipient, to thank them with a reply. */
export const newlyAdded = (before: string[], after: string[], events: WebhookEvent[]) =>
  events.filter((e) => e.replyToken && e.type !== "unfollow" && e.type !== "leave" && !before.includes(sourceId(e) ?? "") && after.includes(sourceId(e) ?? ""));

export async function replyLine(token: string, replyToken: string, text: string) {
  await fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ replyToken, messages: [{ type: "text", text }] }),
  }).catch(() => {});
}

/**
 * Sends a shop notification if the shop turned that event on. `text` is a Thai i18n key,
 * delivered in the shop's language. Runs after the response (never slows the POS down).
 */
export function notifyShop(c: Context<AppEnv>, event: LineEvent, text: string, args: unknown[] = []) {
  const tenant = c.var.tenant;
  if (!tenant) return;
  c.executionCtx.waitUntil(sendShopLine(c.var.db, tenant.id, event, text, args).catch((e) => console.warn("LINE notify error", e)));
}

/** Sends to a shop's LINE if it is connected and has `event` turned on. Returns whether it sent. */
export async function sendShopLine(db: DB, tenantId: string, event: LineEvent, text: string, args: unknown[] = []) {
  const s = await db.query.tenantSettings.findFirst({ where: eq(schema.tenantSettings.tenantId, tenantId) });
  if (!s?.lineToken || !s.lineTargets.length || !s.lineEvents.includes(event)) return false;
  const res = await pushLine(s.lineToken, s.lineTargets, `[${s.shopName}] ${translate(s.language, text, args)}`);
  if (res.error) console.warn("LINE push failed", tenantId, res.error);
  return res.sent > 0;
}

/** Platform-owner LINE message outside a request (cron). */
export async function sendPlatformLine(db: DB, text: string, args: unknown[] = []) {
  const line = await getPlatformLine(db);
  if (!line.token || !line.targets.length) return;
  const res = await pushLine(line.token, line.targets, `[POS Cloud] ${translate("th", text, args)}`);
  if (res.error) console.warn("LINE platform push failed", res.error);
}

export type PlatformLine = { token: string | null; secret: string | null; targets: string[] };

export async function getPlatformLine(db: DB): Promise<PlatformLine> {
  const row = await db.query.platformSettings.findFirst({ where: eq(schema.platformSettings.key, "line") });
  return { token: null, secret: null, targets: [], ...((row?.value as Partial<PlatformLine>) ?? {}) };
}

export function savePlatformLine(db: DB, value: PlatformLine) {
  const now = Date.now();
  return db
    .insert(schema.platformSettings)
    .values({ key: "line", value, updatedAt: now })
    .onConflictDoUpdate({ target: schema.platformSettings.key, set: { value, updatedAt: now } });
}

/** Notifies the platform owner (e.g. a new payment slip). Always in Thai for now. */
export function notifyPlatform(c: Context<AppEnv>, text: string, args: unknown[] = []) {
  const job = (async () => {
    const line = await getPlatformLine(c.var.db);
    if (!line.token || !line.targets.length) return;
    const res = await pushLine(line.token, line.targets, `[POS Cloud] ${translate("th", text, args)}`);
    if (res.error) console.warn("LINE platform push failed", res.error);
  })().catch((e) => console.warn("LINE platform notify error", e));
  c.executionCtx.waitUntil(job);
}
