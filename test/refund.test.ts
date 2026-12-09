import { describe, expect, it } from "vitest";
import { refundLines } from "../shared/refund";

const items = [
  { id: "a", name: "ข้าวผัด", qty: 2, returnedQty: 0, lineTotal: 10000 },
  { id: "b", name: "ชาเย็น", qty: 1, returnedQty: 0, lineTotal: 4000 },
];

describe("refundLines", () => {
  it("refunds the paid share of each returned unit", () => {
    // 10% discount on the bill: 14000 → 12600
    const r = refundLines({ subtotal: 14000, total: 12600 }, items, [{ itemId: "a", qty: 1 }], 0);
    expect(r.total).toBe(4500);
    expect(r.lines[0].fullyReturned).toBe(false);
  });

  it("never refunds more than is left of the bill", () => {
    const r = refundLines({ subtotal: 14000, total: 14000 }, items, [{ itemId: "a", qty: 2 }, { itemId: "b", qty: 1 }], 13000);
    expect(r.total).toBe(1000);
  });

  it("rejects returning more than was bought", () => {
    expect(() => refundLines({ subtotal: 14000, total: 14000 }, [{ ...items[0], returnedQty: 2 }], [{ itemId: "a", qty: 1 }], 0)).toThrow();
  });
});
