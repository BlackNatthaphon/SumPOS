// Automatic LINE coupons for members who joined through LINE (run by the 09:00 cron):
//   • win-back: hasn't visited for `winbackDays` → a coupon, once per absence
//   • birthday: on their birthday → a coupon, once a year
// The coupon is one of the shop's promotions with a code; the member tells the cashier the code.
import { and, eq, gte, isNotNull, lt, ne, or, isNull } from "drizzle-orm";
import * as schema from "../../db/schema";
import { translate } from "../../shared/i18n";
import { DAY_MS } from "../../shared/time";
import { promoLive } from "../../shared/promotions";
import type { DB } from "../env";
import { pushLine } from "../lib/line";
import { hasFeature } from "../lib/plans";

// keeps a shop inside the LINE OA free message quota even with many lapsed members
const MAX_PER_RUN = 100;
const BKK_OFFSET = 7 * 3600 * 1000;

type Settings = typeof schema.tenantSettings.$inferSelect;

async function coupon(db: DB, tenantId: string, promotionId: string | null, now: number) {
  if (!promotionId) return null;
  const p = await db.query.promotions.findFirst({ where: and(eq(schema.promotions.id, promotionId), eq(schema.promotions.tenantId, tenantId)) });
  // the promotion must still be a working coupon, or the message would promise nothing
  return p?.code && promoLive({ ...p, startTime: null, endTime: null, days: [] }, now) ? p : null;
}

export async function runMarketing(db: DB, now = Date.now()) {
  const shops = await db
    .select()
    .from(schema.tenantSettings)
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.tenantSettings.tenantId))
    .where(and(isNotNull(schema.tenantSettings.lineToken), ne(schema.tenants.status, "suspended"), gte(schema.tenants.paidUntil, now)));
  let sent = 0;
  for (const { tenant_settings: s } of shops) {
    if (!s.winbackEnabled && !s.birthdayEnabled) continue;
    if (!(await hasFeature(db, s.tenantId, "loyalty_plus"))) continue;
    try {
      sent += await shopMarketing(db, s, now);
    } catch (e) {
      console.warn("marketing failed", s.tenantId, e);
    }
  }
  return sent;
}

async function shopMarketing(db: DB, s: Settings, now: number) {
  const L = (text: string, ...args: unknown[]) => translate(s.language, text, args);
  const c = schema.customers;
  let sent = 0;

  if (s.winbackEnabled) {
    const promo = await coupon(db, s.tenantId, s.winbackPromotionId, now);
    if (promo) {
      const lapsed = await db
        .select()
        .from(c)
        .where(
          and(
            eq(c.tenantId, s.tenantId),
            isNotNull(c.lineUserId),
            lt(c.lastVisitAt, now - s.winbackDays * DAY_MS),
            // once per absence: not since their last visit
            or(isNull(c.lastWinbackAt), lt(c.lastWinbackAt, c.lastVisitAt)),
          ),
        )
        .limit(MAX_PER_RUN);
      for (const m of lapsed) {
        const text = [L("คิดถึงนะ 💚 {0}", s.shopName), L("กลับมาเมื่อไร แจ้งโค้ด {0} รับ “{1}”", promo.code, promo.name)].join("\n");
        const res = await pushLine(s.lineToken!, [m.lineUserId!], text);
        if (res.sent) {
          sent++;
          await db.update(c).set({ lastWinbackAt: now }).where(eq(c.id, m.id));
        }
      }
    }
  }

  if (s.birthdayEnabled) {
    const promo = await coupon(db, s.tenantId, s.birthdayPromotionId, now);
    const today = new Date(now + BKK_OFFSET);
    const mmdd = `${String(today.getUTCMonth() + 1).padStart(2, "0")}-${String(today.getUTCDate()).padStart(2, "0")}`;
    const year = today.getUTCFullYear();
    if (promo) {
      const birthdays = await db
        .select()
        .from(c)
        .where(and(eq(c.tenantId, s.tenantId), isNotNull(c.lineUserId), eq(c.birthday, mmdd), or(isNull(c.birthdaySentYear), lt(c.birthdaySentYear, year))))
        .limit(MAX_PER_RUN);
      for (const m of birthdays) {
        const text = [L("🎂 สุขสันต์วันเกิด{0}!", m.name ? ` ${m.name}` : ""), L("{0} มีของขวัญให้ — แจ้งโค้ด {1} รับ “{2}”", s.shopName, promo.code, promo.name)].join("\n");
        const res = await pushLine(s.lineToken!, [m.lineUserId!], text);
        if (res.sent) {
          sent++;
          await db.update(c).set({ birthdaySentYear: year }).where(eq(c.id, m.id));
        }
      }
    }
  }
  return sent;
}
