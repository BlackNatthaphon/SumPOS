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

export function lineTotal(basePrice: number, variantDelta: number, modifierDeltas: number[], qty: number) {
  const unit = basePrice + variantDelta + modifierDeltas.reduce((a, b) => a + b, 0);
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
