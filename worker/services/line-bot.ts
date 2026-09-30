// The shop's LINE Official Account doubles as the member card: customers register with
// their phone number and check points in the chat. Staff get alerts only after typing the
// shop's link code, so customers chatting with the bot never receive shop notifications.
import type { Context } from "hono";
import { and, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { translate } from "../../shared/i18n";
import { formatMoney } from "../../shared/money";
import { newLinkCode, orderStage, parseCommand } from "../../shared/line-bot";
import { stampBar } from "../../shared/stamps";
import type { AppEnv, Env } from "../env";
import { pushLine, replyLine, type WebhookEvent } from "../lib/line";
import { findOrCreateCustomer } from "../routes/customers";
import { claimPoints } from "./loyalty";

type Settings = typeof schema.tenantSettings.$inferSelect;
type Customer = typeof schema.customers.$inferSelect;

const codeKey = (tenantId: string) => `linecode:${tenantId}`;
const pendingKey = (tenantId: string, userId: string) => `lineclaim:${tenantId}:${userId}`;

export const CLAIM_MESSAGE = {
  not_found: "ไม่พบบิลนี้",
  claimed: "บิลนี้รับแต้มไปแล้ว",
  expired: "หมดเวลารับแต้มแล้ว (ภายใน 3 วันหลังชำระ)",
  void: "บิลนี้ถูกยกเลิก",
  disabled: "ร้านปิดระบบสะสมแต้ม",
} as const;

/** The code staff type into a chat/group to receive the shop's alerts. */
export async function getLinkCode(env: Env, tenantId: string, renew = false) {
  if (!renew) {
    const code = await env.KV.get(codeKey(tenantId));
    if (code) return code;
  }
  const code = newLinkCode();
  await env.KV.put(codeKey(tenantId), code);
  return code;
}

const sourceId = (e: WebhookEvent) => (e.source?.type === "group" ? e.source.groupId : e.source?.type === "room" ? e.source.roomId : e.source?.userId);

async function lineDisplayName(token: string, userId: string) {
  const res = await fetch(`https://api.line.me/v2/bot/profile/${userId}`, { headers: { authorization: `Bearer ${token}` } }).catch(() => null);
  if (!res?.ok) return null;
  const p = (await res.json()) as { displayName?: string };
  return p.displayName?.slice(0, 100) ?? null;
}

function pointsText(s: Settings, c: Customer) {
  const L = (text: string, ...args: unknown[]) => translate(s.language, text, args);
  const lines: string[] = [];
  if (s.loyaltyEnabled) {
    lines.push(
      L("แต้มของคุณ: {0} แต้ม", c.points.toLocaleString("en-US")),
      L("ใช้แทนเงินได้ ฿{0}", formatMoney(c.points * s.loyaltyPointValue)),
      L("ทุก ฿{0} ได้ 1 แต้ม · มาแล้ว {1} ครั้ง", s.loyaltyEarnBaht, c.visits),
    );
  }
  if (s.stampEnabled) lines.push(stampText(s, c));
  return lines.join("\n");
}

/** Stamp card state: "●●●●●○○○○○ 5/10 · 5 more for a free drink" (+ rewards waiting). */
export function stampText(s: Settings, c: Pick<Customer, "stamps" | "stampRewards">) {
  const L = (text: string, ...args: unknown[]) => translate(s.language, text, args);
  const reward = s.stampRewardName || L("ของฟรี 1 รายการ");
  const lines = [L("บัตรสะสม {0}/{1}", c.stamps, s.stampGoal), stampBar(c.stamps, s.stampGoal), L("อีก {0} ดวง รับ{1}", s.stampGoal - c.stamps, reward)];
  if (c.stampRewards > 0) lines.push(L("🎁 มีสิทธิ์รับ{0} {1} ครั้ง — แจ้งพนักงานตอนสั่งได้เลย", reward, c.stampRewards));
  return lines.join("\n");
}

/**
 * Handles one webhook delivery for a shop. Returns the updated alert recipients.
 * Replies use the free reply API (they do not count against the push-message quota).
 */
export async function handleShopEvents(c: Context<AppEnv>, s: Settings, events: WebhookEvent[]) {
  const db = c.var.db;
  const tenantId = s.tenantId;
  const L = (text: string, ...args: unknown[]) => translate(s.language, text, args);
  const targets = new Set(s.lineTargets);
  const replies: Promise<void>[] = [];
  const reply = (e: WebhookEvent, text: string) => {
    if (s.lineToken && e.replyToken) replies.push(replyLine(s.lineToken, e.replyToken, text));
  };
  /** Claims a receipt for a member and says what happened, with the new balance. */
  const claimText = async (customerId: string, token: string) => {
    const res = await claimPoints(db, tenantId, token, customerId);
    if (!res.ok) return L(CLAIM_MESSAGE[res.reason]);
    const after = await db.query.customers.findFirst({ where: eq(schema.customers.id, customerId) });
    return L("ได้รับ +{0} แต้ม · คงเหลือ {1} แต้ม", res.earned, (after?.points ?? 0).toLocaleString("en-US"));
  };
  const helpText = () =>
    s.loyaltyEnabled || s.stampEnabled
      ? L("สะสมแต้มกับ {0}\n• พิมพ์เบอร์โทรเพื่อสมัครสมาชิก\n• พิมพ์ “แต้ม” เพื่อดูแต้มสะสม", s.shopName)
      : null;

  for (const e of events) {
    const id = sourceId(e);
    if (!id) continue;
    const isUser = e.source?.type === "user";

    if (e.type === "unfollow" || e.type === "leave") {
      targets.delete(id);
      continue;
    }
    if (e.type === "follow") {
      const help = helpText();
      if (help) reply(e, L("ยินดีต้อนรับสู่ {0} 🎉", s.shopName) + "\n" + help);
      continue;
    }
    if (e.type === "join") {
      reply(e, L("พนักงานร้าน: พิมพ์รหัสเชื่อมต่อจากหน้าตั้งค่าร้าน (POS-xxxxxx) ในกลุ่มนี้ เพื่อรับแจ้งเตือน"));
      continue;
    }
    const text = e.type === "message" && e.message?.type === "text" ? (e.message.text ?? "") : null;
    if (text === null) continue;
    const cmd = parseCommand(text);

    if (cmd.kind === "link") {
      if (cmd.code === (await getLinkCode(c.env, tenantId))) {
        targets.add(id);
        reply(e, L("เชื่อมต่อการแจ้งเตือนของ {0} แล้ว ✅", s.shopName));
      } else {
        reply(e, L("รหัสไม่ถูกต้อง — ดูรหัสล่าสุดที่หน้าตั้งค่าร้าน"));
      }
      continue;
    }
    // "tell me when my order is ready" — anyone, no membership needed
    if (cmd.kind === "track" && isUser) {
      const order = await db.query.orders.findFirst({ where: and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.claimToken, cmd.token)) });
      if (!order || order.status === "void") {
        reply(e, L("ไม่พบออเดอร์นี้"));
        continue;
      }
      const statuses = await db.select({ s: schema.orderItems.kitchenStatus }).from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id));
      const stage = orderStage(statuses.map((x) => x.s));
      if (stage === "ready" || stage === "done") {
        reply(e, L("✅ ออเดอร์ #{0} พร้อมรับแล้ว", order.orderNo));
        continue;
      }
      await watchOrder(c.env, order.id, id);
      reply(e, L("รับทราบ จะแจ้งทาง LINE เมื่อออเดอร์ #{0} พร้อมรับ 🔔", order.orderNo));
      continue;
    }
    // "tell me when it's my turn" for the walk-in queue
    if (cmd.kind === "queue" && isUser) {
      const entry = await db.query.queueEntries.findFirst({ where: and(eq(schema.queueEntries.tenantId, tenantId), eq(schema.queueEntries.token, cmd.token)) });
      if (!entry || entry.status === "cancelled" || entry.status === "seated") {
        reply(e, L("ไม่พบคิวนี้ หรือคิวจบไปแล้ว"));
        continue;
      }
      await db.update(schema.queueEntries).set({ lineUserId: id }).where(eq(schema.queueEntries.id, entry.id));
      reply(e, entry.status === "called" ? L("📣 ถึงคิว {0} แล้ว เชิญที่หน้าร้านได้เลย", entry.queueNo) : L("รับทราบ คิว {0} — จะแจ้งทาง LINE เมื่อถึงคิว 🔔", entry.queueNo));
      continue;
    }
    // members: one-to-one chats only, and only when the shop runs a points/stamp programme
    if (!isUser || (!s.loyaltyEnabled && !s.stampEnabled)) continue;
    const mine = await db.query.customers.findFirst({ where: and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.lineUserId, id)) });

    if (cmd.kind === "claim") {
      if (!mine) {
        // not a member yet: keep the bill for a day and give it once they register
        await c.env.KV.put(pendingKey(tenantId, id), cmd.token, { expirationTtl: 86400 });
        reply(e, L("พิมพ์เบอร์โทรเพื่อสมัครสมาชิก แล้วระบบจะเพิ่มแต้มจากบิลนี้ให้อัตโนมัติ"));
        continue;
      }
      reply(e, await claimText(mine.id, cmd.token));
      continue;
    }

    if (cmd.kind === "phone") {
      if (mine) {
        reply(e, mine.phone === cmd.phone ? pointsText(s, mine) : L("LINE นี้สมัครไว้แล้วด้วยเบอร์ ***{0} — ติดต่อร้านหากต้องการเปลี่ยน", mine.phone.slice(-4)));
        continue;
      }
      const existing = await db.query.customers.findFirst({ where: and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.phone, cmd.phone)) });
      if (existing?.lineUserId) {
        reply(e, L("เบอร์นี้ผูกกับ LINE อื่นแล้ว — กรุณาติดต่อร้าน"));
        continue;
      }
      const name = existing?.name ? null : await lineDisplayName(s.lineToken ?? "", id);
      const member = existing ?? (await findOrCreateCustomer(db, tenantId, cmd.phone, name));
      await db
        .update(schema.customers)
        .set({ lineUserId: id, ...(!member.name && name ? { name } : {}) })
        .where(eq(schema.customers.id, member.id));
      const pending = await c.env.KV.get(pendingKey(tenantId, id));
      // a birthday gift needs the date — ask once, right after joining
      const askBirthday = s.birthdayEnabled && !member.birthday ? "\n" + L("🎂 พิมพ์วันเกิด (วัน/เดือน เช่น 15/08) เพื่อรับของขวัญเดือนเกิด") : "";
      if (pending) {
        await c.env.KV.delete(pendingKey(tenantId, id));
        reply(e, L("สมัครสมาชิก {0} เรียบร้อย ✅", s.shopName) + "\n" + (await claimText(member.id, pending)) + askBirthday);
      } else {
        reply(e, L("สมัครสมาชิก {0} เรียบร้อย ✅", s.shopName) + "\n" + pointsText(s, member) + "\n" + L("แจ้งเบอร์ {0} ตอนชำระเงินเพื่อสะสมแต้ม", cmd.phone) + askBirthday);
      }
      continue;
    }
    if (cmd.kind === "birthday") {
      if (!mine) {
        reply(e, L("ยังไม่ได้เป็นสมาชิก — พิมพ์เบอร์โทรเพื่อสมัคร"));
        continue;
      }
      await db.update(schema.customers).set({ birthday: cmd.mmdd }).where(eq(schema.customers.id, mine.id));
      const [mm, dd] = cmd.mmdd.split("-").map(Number);
      reply(e, L("บันทึกวันเกิด {0}/{1} แล้ว 🎂 รอรับของขวัญเดือนเกิดนะ", dd, mm));
      continue;
    }
    if (cmd.kind === "points") {
      reply(e, mine ? pointsText(s, mine) : L("ยังไม่ได้เป็นสมาชิก — พิมพ์เบอร์โทรเพื่อสมัคร"));
      continue;
    }
    const help = helpText();
    if (help && !mine) reply(e, help);
    else if (mine) reply(e, L("พิมพ์ “แต้ม” เพื่อดูแต้มสะสม"));
  }

  c.executionCtx.waitUntil(Promise.all(replies));
  return [...targets].slice(0, 10);
}

const watchKey = (orderId: string) => `linetrack:${orderId}`;
const readySentKey = (orderId: string) => `lineready:${orderId}`;

/** Remembers who asked (in LINE) to be told when an order is ready. Kept for a day. */
async function watchOrder(env: Env, orderId: string, userId: string) {
  const list = (await env.KV.get<string[]>(watchKey(orderId), "json")) ?? [];
  if (!list.includes(userId)) list.push(userId);
  await env.KV.put(watchKey(orderId), JSON.stringify(list.slice(-5)), { expirationTtl: 86400 });
}

/**
 * Called when kitchen items become ready: once every item of the order is ready, messages
 * everyone who asked to be told, plus the bill's member if they joined through LINE.
 */
export function notifyOrderReady(c: Context<AppEnv>, orderId: string) {
  const job = (async () => {
    const db = c.var.db;
    const statuses = await db.select({ s: schema.orderItems.kitchenStatus }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    if (orderStage(statuses.map((x) => x.s)) !== "ready") return;
    if (await c.env.KV.get(readySentKey(orderId))) return;
    await c.env.KV.put(readySentKey(orderId), "1", { expirationTtl: 86400 });
    const order = await db.query.orders.findFirst({ where: eq(schema.orders.id, orderId) });
    if (!order) return;
    const s = await db.query.tenantSettings.findFirst({ where: eq(schema.tenantSettings.tenantId, order.tenantId) });
    if (!s?.lineToken) return;
    const to = new Set((await c.env.KV.get<string[]>(watchKey(orderId), "json")) ?? []);
    if (order.customerId && s.lineMemberPush) {
      const member = await db.query.customers.findFirst({ where: eq(schema.customers.id, order.customerId) });
      if (member?.lineUserId) to.add(member.lineUserId);
    }
    if (!to.size) return;
    const text = translate(s.language, "✅ ออเดอร์ #{0} พร้อมรับแล้วที่ {1}", [order.orderNo, s.shopName]);
    const res = await pushLine(s.lineToken, [...to], text);
    if (res.error) console.warn("order ready push failed", res.error);
  })().catch((e) => console.warn("order ready notify error", e));
  c.executionCtx.waitUntil(job);
}

/** After a paid bill: tell a LINE-registered member what they earned. Uses a push message. */
export function pushMemberPoints(c: Context<AppEnv>, customerId: string | null, earned: number) {
  if (!customerId) return;
  const job = (async () => {
    const db = c.var.db;
    const member = await db.query.customers.findFirst({ where: eq(schema.customers.id, customerId) });
    if (!member?.lineUserId) return;
    const s = await db.query.tenantSettings.findFirst({ where: eq(schema.tenantSettings.tenantId, member.tenantId) });
    if (!s?.lineToken || (!s.loyaltyEnabled && !s.stampEnabled) || !s.lineMemberPush) return;
    const L = (text: string, ...args: unknown[]) => translate(s.language, text, args);
    const text = [
      L("ขอบคุณที่ใช้บริการ {0} 🙏", s.shopName),
      ...(s.loyaltyEnabled ? [L("ได้รับ +{0} แต้ม · คงเหลือ {1} แต้ม", earned, member.points.toLocaleString("en-US"))] : []),
      ...(s.stampEnabled ? [stampText(s, member)] : []),
      // ask for a review on the first visit and every 5th after that (not every time)
      ...(s.reviewUrl && (member.visits === 1 || member.visits % 5 === 0) ? [L("ชอบร้านเราไหม? ช่วยรีวิวให้หน่อยนะ ⭐ {0}", s.reviewUrl)] : []),
    ].join("\n");
    const res = await pushLine(s.lineToken, [member.lineUserId], text);
    if (res.error) console.warn("member points push failed", res.error);
  })().catch((e) => console.warn("member points push error", e));
  c.executionCtx.waitUntil(job);
}
