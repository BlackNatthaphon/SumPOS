import { describe, expect, it } from "vitest";
import { applyPromotions, promoLive, type Promo } from "../shared/promotions";

const base: Promo = {
  id: "p",
  name: "promo",
  type: "bill_percent",
  value: 1000,
  buyQty: 1,
  getQty: 1,
  productIds: [],
  categoryIds: [],
  minSubtotal: 0,
  code: null,
  days: [],
  startTime: null,
  endTime: null,
  startsAt: null,
  endsAt: null,
  maxUses: null,
  usedCount: 0,
  sort: 0,
  active: true,
};

// 2026-09-29 is a Tuesday; 15:30 Bangkok
const TUE_1530 = Date.parse("2026-09-29T15:30:00+07:00");
const coffee = { productId: "coffee", categoryId: "drinks", unitPrice: 6000, qty: 1 };
const tea = { productId: "tea", categoryId: "drinks", unitPrice: 4500, qty: 1 };
const rice = { productId: "rice", categoryId: "food", unitPrice: 8000, qty: 1 };

describe("promoLive", () => {
  it("honours weekdays and a happy-hour window", () => {
    expect(promoLive({ ...base, days: [2], startTime: "15:00", endTime: "17:00" }, TUE_1530)).toBe(true);
    expect(promoLive({ ...base, days: [3] }, TUE_1530)).toBe(false);
    expect(promoLive({ ...base, startTime: "16:00", endTime: "17:00" }, TUE_1530)).toBe(false);
  });

  it("supports windows that wrap past midnight", () => {
    const late = { ...base, startTime: "22:00", endTime: "02:00" };
    expect(promoLive(late, Date.parse("2026-09-29T23:30:00+07:00"))).toBe(true);
    expect(promoLive(late, Date.parse("2026-09-30T01:30:00+07:00"))).toBe(true);
    expect(promoLive(late, TUE_1530)).toBe(false);
  });

  it("stops at the date range and usage cap", () => {
    expect(promoLive({ ...base, endsAt: TUE_1530 }, TUE_1530)).toBe(false);
    expect(promoLive({ ...base, maxUses: 5, usedCount: 5 }, TUE_1530)).toBe(false);
  });
});

describe("applyPromotions", () => {
  it("takes a percentage off the bill", () => {
    const r = applyPromotions([base], [coffee, rice], { now: TUE_1530 });
    expect(r.total).toBe(1400);
  });

  it("gives the cheapest item free on buy 1 get 1, per group", () => {
    const b1g1 = { ...base, type: "buy_x_get_y" as const, categoryIds: ["drinks"] };
    expect(applyPromotions([b1g1], [coffee, tea, rice], { now: TUE_1530 }).total).toBe(4500);
    // 3 coffees = one free (the third has no partner)
    expect(applyPromotions([b1g1], [{ ...coffee, qty: 3 }], { now: TUE_1530 }).total).toBe(6000);
  });

  it("does not discount a unit twice across item promotions", () => {
    const half = { ...base, id: "a", type: "item_percent" as const, value: 5000, productIds: ["coffee"], sort: 0 };
    const tenPct = { ...base, id: "b", type: "item_percent" as const, value: 1000, sort: 1 };
    const r = applyPromotions([half, tenPct], [coffee, rice], { now: TUE_1530 });
    expect(r.applied).toEqual([
      { id: "a", name: "promo", amount: 3000 },
      { id: "b", name: "promo", amount: 800 },
    ]);
  });

  it("applies bill promotions on what item promotions left", () => {
    const item = { ...base, id: "a", type: "item_percent" as const, value: 5000, productIds: ["rice"] };
    const bill = { ...base, id: "b", type: "bill_amount" as const, value: 100000 };
    const r = applyPromotions([item, bill], [rice], { now: TUE_1530 });
    expect(r.total).toBe(8000);
    expect(r.applied[1].amount).toBe(4000);
  });

  it("takes percentages before fixed amounts", () => {
    const amount = { ...base, id: "a", type: "bill_amount" as const, value: 2000 };
    const percent = { ...base, id: "z", value: 1000 };
    expect(applyPromotions([amount, percent], [rice, coffee], { now: TUE_1530 }).applied.map((x) => x.amount)).toEqual([1400, 2000]);
  });

  it("needs the coupon code and the minimum spend", () => {
    const coupon = { ...base, code: "WELCOME", minSubtotal: 10000 };
    expect(applyPromotions([coupon], [coffee, rice], { now: TUE_1530 }).total).toBe(0);
    expect(applyPromotions([coupon], [coffee, rice], { now: TUE_1530, couponCode: " welcome " }).total).toBe(1400);
    expect(applyPromotions([coupon], [coffee], { now: TUE_1530, couponCode: "WELCOME" }).total).toBe(0);
  });
});
