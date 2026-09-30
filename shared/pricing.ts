import { applyRate } from "./money";

export type VatMode = "none" | "included" | "excluded";
export type ChannelType = "dine_in" | "takeaway" | "delivery";

export interface TotalsInput {
  lineTotals: number[];
  discount: number;
  channelType: ChannelType;
  vatMode: VatMode;
  vatRate: number;
  serviceChargeRate: number;
  gpRate: number;
}

export interface Totals {
  subtotal: number;
  discount: number;
  serviceCharge: number;
  vat: number;
  total: number;
  gpAmount: number;
}

/**
 * How a sales channel prices the menu. Delivery apps usually list dishes above the shop price
 * to cover their GP: either a % on top (rounded up to a tidy step) or a set price per dish.
 */
export interface ChannelPricing {
  /** basis points added on top of the shop price (2000 = +20%) */
  priceMarkup: number;
  /** round up to this many satang (100 = whole baht, 500 = 5 baht); 0 = no rounding */
  priceRound: number;
  /** productId → set price for this channel (the dish only; options are marked up on top) */
  prices?: Record<string, number>;
}

const roundUp = (v: number, step: number) => (step > 0 ? Math.ceil(v / step) * step : v);
const markUp = (v: number, bp: number) => v + applyRate(v, bp);

/** Unit price of a dish on a channel. `extras` = size + add-on price changes. */
export function channelUnitPrice(pricing: ChannelPricing | null | undefined, productId: string, basePrice: number, extras = 0): number {
  if (!pricing) return basePrice + extras;
  const fixed = pricing.prices?.[productId];
  if (fixed != null) return fixed + (extras > 0 ? roundUp(markUp(extras, pricing.priceMarkup), pricing.priceRound) : extras);
  if (!pricing.priceMarkup && !pricing.priceRound) return basePrice + extras;
  return roundUp(markUp(basePrice + extras, pricing.priceMarkup), pricing.priceRound);
}

export function lineTotal(basePrice: number, variantDelta: number, modifierDeltas: number[], qty: number, channel?: { pricing: ChannelPricing | null; productId: string }) {
  const extras = variantDelta + modifierDeltas.reduce((a, b) => a + b, 0);
  const unit = channel ? channelUnitPrice(channel.pricing, channel.productId, basePrice, extras) : basePrice + extras;
  return { unitPrice: unit, lineTotal: unit * qty };
}

export function computeTotals(i: TotalsInput): Totals {
  const subtotal = i.lineTotals.reduce((a, b) => a + b, 0);
  const discount = Math.min(Math.max(i.discount, 0), subtotal);
  const base = subtotal - discount;
  // service charge only applies to dine-in
  const serviceCharge = i.channelType === "dine_in" ? applyRate(base, i.serviceChargeRate) : 0;
  const beforeVat = base + serviceCharge;

  let vat = 0;
  let total = beforeVat;
  if (i.vatMode === "excluded") {
    vat = applyRate(beforeVat, i.vatRate);
    total = beforeVat + vat;
  } else if (i.vatMode === "included") {
    vat = Math.round((beforeVat * i.vatRate) / (10000 + i.vatRate));
  }

  const gpAmount = i.channelType === "delivery" ? applyRate(total, i.gpRate) : 0;
  return { subtotal, discount, serviceCharge, vat, total, gpAmount };
}
