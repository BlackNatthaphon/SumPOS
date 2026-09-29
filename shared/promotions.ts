// Promotion engine shared by the server (table orders) and the device (quick sale, offline).
// Money is satang; percentages are basis points.

export type PromoType = "bill_percent" | "bill_amount" | "item_percent" | "buy_x_get_y";

export interface Promo {
  id: string;
  name: string;
  type: PromoType;
  value: number;
  buyQty: number;
  getQty: number;
  productIds: string[];
  categoryIds: string[];
  minSubtotal: number;
  code: string | null;
  days: number[];
  startTime: string | null;
  endTime: string | null;
  startsAt: number | null;
  endsAt: number | null;
  maxUses: number | null;
  usedCount: number;
  sort: number;
  active: boolean;
}

export interface PromoLine {
  productId: string;
  categoryId: string | null;
  unitPrice: number;
  qty: number;
}

export interface AppliedPromo {
  id: string;
  name: string;
  amount: number;
}

const BKK_OFFSET_MS = 7 * 3600 * 1000;

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

export const normalizeCode = (code: string | null | undefined) => (code ?? "").trim().toUpperCase();

/** Whether the promotion's schedule (dates, weekdays, happy-hour window) covers `now`. */
export function promoLive(p: Promo, now: number) {
  if (!p.active) return false;
  if (p.startsAt !== null && now < p.startsAt) return false;
  if (p.endsAt !== null && now >= p.endsAt) return false;
  if (p.maxUses !== null && p.usedCount >= p.maxUses) return false;
  const local = new Date(now + BKK_OFFSET_MS);
  if (p.days.length && !p.days.includes(local.getUTCDay())) return false;
  if (p.startTime && p.endTime) {
    const m = local.getUTCHours() * 60 + local.getUTCMinutes();
    const s = minutes(p.startTime);
    const e = minutes(p.endTime);
    // 22:00–02:00 wraps past midnight
    const inside = s <= e ? m >= s && m < e : m >= s || m < e;
    if (!inside) return false;
  }
  return true;
}

const inScope = (p: Promo, l: PromoLine) =>
  (!p.productIds.length && !p.categoryIds.length) || p.productIds.includes(l.productId) || (!!l.categoryId && p.categoryIds.includes(l.categoryId));

const pct = (amount: number, bp: number) => Math.round((amount * bp) / 10000);

/**
 * Applies every live promotion to a bill. Item promotions come first and each unit can be
 * discounted by only one of them (lowest `sort` wins); bill promotions then apply, one after
 * another, to what is left. The total never exceeds the subtotal.
 */
export function applyPromotions(promos: Promo[], lines: PromoLine[], opts: { now: number; couponCode?: string | null }) {
  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.qty, 0);
  const coupon = normalizeCode(opts.couponCode);
  const live = promos
    .filter((p) => promoLive(p, opts.now) && subtotal >= p.minSubtotal && (!p.code || normalizeCode(p.code) === coupon))
    .sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));

  const units = lines.flatMap((l) => Array.from({ length: l.qty }, () => ({ line: l, price: l.unitPrice, taken: false })));
  const applied: AppliedPromo[] = [];

  for (const p of live) {
    if (p.type !== "item_percent" && p.type !== "buy_x_get_y") continue;
    const eligible = units.filter((u) => !u.taken && inScope(p, u.line));
    let amount = 0;
    if (p.type === "item_percent") {
      for (const u of eligible) {
        amount += pct(u.price, p.value);
        u.taken = true;
      }
    } else {
      // buy X get Y: in every full group of X+Y (priciest first), the cheapest Y are free
      const size = p.buyQty + p.getQty;
      eligible.sort((a, b) => b.price - a.price);
      for (let i = 0; i + size <= eligible.length; i += size) {
        const group = eligible.slice(i, i + size);
        for (const u of group) u.taken = true;
        amount += group.slice(p.buyQty).reduce((s, u) => s + u.price, 0);
      }
    }
    if (amount > 0) applied.push({ id: p.id, name: p.name, amount });
  }

  // percentages before fixed amounts, so "10% off + ฿20 coupon" gives the same result every time
  let base = subtotal - applied.reduce((s, a) => s + a.amount, 0);
  const billPromos = live
    .filter((p) => p.type === "bill_percent" || p.type === "bill_amount")
    .sort((a, b) => a.sort - b.sort || (a.type === b.type ? 0 : a.type === "bill_percent" ? -1 : 1) || a.id.localeCompare(b.id));
  for (const p of billPromos) {
    const amount = Math.min(base, p.type === "bill_percent" ? pct(base, p.value) : p.value);
    if (amount <= 0) continue;
    applied.push({ id: p.id, name: p.name, amount });
    base -= amount;
  }

  return { applied, total: Math.min(subtotal, applied.reduce((s, a) => s + a.amount, 0)) };
}

/** Whether some live promotion needs exactly this coupon code (for "code not found" feedback). */
export function couponExists(promos: Promo[], code: string, now: number) {
  const c = normalizeCode(code);
  return promos.some((p) => p.code && normalizeCode(p.code) === c && promoLive(p, now));
}
