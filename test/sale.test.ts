import { describe, expect, it } from "vitest";
import { saleProblem, type Sale } from "../shared/sale";

const base: Sale = {
  id: "7f0c1a1e-2b3c-4d5e-8f90-1a2b3c4d5e6f",
  orderNo: "Q001",
  channelId: "ch",
  tableId: null,
  customerName: null,
  externalRef: null,
  shiftId: null,
  createdAt: 1,
  paidAt: 2,
  items: [
    { productId: "p", variantId: null, name: "ชาไทย", variantName: null, modifiers: [], unitPrice: 4500, qty: 2, lineTotal: 9000, note: null, station: "bar" },
  ],
  subtotal: 9000,
  discount: 0,
  serviceCharge: 0,
  vat: 589,
  total: 9000,
  gpAmount: 0,
  payment: { method: "cash", received: 10000, change: 1000, ref: null },
  live: false,
};

describe("saleProblem", () => {
  it("accepts a consistent sale (VAT included)", () => {
    expect(saleProblem(base)).toBeNull();
  });

  it("accepts VAT added on top", () => {
    expect(saleProblem({ ...base, vat: 630, total: 9630, payment: { method: "cash", received: 10000, change: 370, ref: null } })).toBeNull();
  });

  it("rejects tampered line totals", () => {
    expect(saleProblem({ ...base, items: [{ ...base.items[0], lineTotal: 100 }] })).toMatch(/ไม่ตรง/);
  });

  it("rejects a total that matches neither VAT mode", () => {
    expect(saleProblem({ ...base, total: 5000 })).toBe("ยอดสุทธิไม่ตรง");
  });

  it("checks cash change", () => {
    expect(saleProblem({ ...base, payment: { method: "cash", received: 10000, change: 500, ref: null } })).toBe("เงินทอนไม่ตรง");
    expect(saleProblem({ ...base, payment: { method: "cash", received: 8000, change: 0, ref: null } })).toBe("รับเงินไม่พอ");
  });
});
