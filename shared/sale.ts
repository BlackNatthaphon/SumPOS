// A "quick sale" is built and paid entirely on the device, then synced. The same payload
// is used online (synced immediately) and offline (queued until the network is back).
import { z } from "zod";

const money = z.number().int().min(0).max(100_000_000);

export const saleItemSchema = z.object({
  productId: z.string().min(1),
  variantId: z.string().nullable(),
  name: z.string().min(1).max(200),
  variantName: z.string().max(50).nullable(),
  nameEn: z.string().max(200).nullable().default(null),
  variantNameEn: z.string().max(200).nullable().default(null),
  modifiers: z.array(z.object({ id: z.string(), name: z.string().max(100), nameEn: z.string().max(200).nullable().optional(), priceDelta: z.number().int() })).max(30),
  unitPrice: z.number().int().min(0).max(100_000_000),
  qty: z.number().int().min(1).max(999),
  lineTotal: money,
  note: z.string().max(200).nullable(),
  station: z.enum(["kitchen", "bar"]),
});

export const saleSchema = z.object({
  // generated on the device; makes re-sending the same sale harmless
  id: z.uuid(),
  orderNo: z.string().min(1).max(20),
  channelId: z.string(),
  tableId: z.string().nullable(),
  customerName: z.string().max(100).nullable(),
  externalRef: z.string().max(100).nullable(),
  shiftId: z.string().nullable(),
  createdAt: z.number().int(),
  paidAt: z.number().int(),
  items: z.array(saleItemSchema).min(1).max(200),
  subtotal: money,
  discount: money,
  // automatic promotions / coupon, computed on the device with the same engine as the server
  promoDiscount: money.default(0),
  promotions: z.array(z.object({ id: z.string(), name: z.string().max(100), amount: money })).max(20).default([]),
  couponCode: z.string().max(30).nullable().default(null),
  // member phone: points are earned when the sale syncs (redeeming needs the network)
  customerPhone: z.string().max(20).nullable().default(null),
  // made on the device (works offline): printed as a QR so the customer can claim the points
  claimToken: z.string().regex(/^[A-HJ-NP-Z2-9]{10}$/).nullable().default(null),
  serviceCharge: money,
  vat: money,
  total: money,
  gpAmount: money,
  payment: z.object({
    method: z.enum(["cash", "promptpay", "delivery"]),
    received: money.nullable(),
    change: money.nullable(),
    ref: z.string().max(100).nullable(),
    slipRef: z.string().max(64).nullable().optional(),
  }),
  // true when synced right away (the kitchen should still cook it)
  live: z.boolean(),
});
export type Sale = z.infer<typeof saleSchema>;
export type SaleItem = z.infer<typeof saleItemSchema>;

/** Arithmetic sanity checks on a device-built sale. Returns a reason, or null when consistent. */
export function saleProblem(s: Sale): string | null {
  for (const i of s.items) {
    const unit = i.unitPrice;
    if (i.lineTotal !== unit * i.qty) return `ยอดรายการ "${i.name}" ไม่ตรง`;
  }
  const sub = s.items.reduce((a, i) => a + i.lineTotal, 0);
  if (sub !== s.subtotal) return "ยอดรวมรายการไม่ตรง";
  if (s.discount + s.promoDiscount > s.subtotal) return "ส่วนลดเกินยอด";
  if (s.promotions.reduce((a, p) => a + p.amount, 0) !== s.promoDiscount) return "ยอดโปรโมชันไม่ตรง";
  const beforeVat = s.subtotal - s.discount - s.promoDiscount + s.serviceCharge;
  // VAT is either inside the price (total = beforeVat) or added on top
  if (s.total !== beforeVat && s.total !== beforeVat + s.vat) return "ยอดสุทธิไม่ตรง";
  if (s.vat > s.total) return "VAT ไม่ถูกต้อง";
  const p = s.payment;
  if (p.method === "cash") {
    if (p.received === null || p.received < s.total) return "รับเงินไม่พอ";
    if (p.change !== p.received - s.total) return "เงินทอนไม่ตรง";
  }
  return null;
}
