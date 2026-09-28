import { describe, expect, it } from "vitest";
import { computeTotals, lineTotal } from "../shared/pricing";

const base = { discount: 0, vatRate: 700, serviceChargeRate: 0, gpRate: 0 } as const;

describe("lineTotal", () => {
  it("adds variant and modifier deltas to the unit price", () => {
    expect(lineTotal(4500, 1000, [500, 0], 2)).toEqual({ unitPrice: 6000, lineTotal: 12000 });
  });
});

describe("computeTotals", () => {
  it("no VAT", () => {
    const t = computeTotals({ ...base, lineTotals: [6000, 4500], channelType: "takeaway", vatMode: "none" });
    expect(t).toMatchObject({ subtotal: 10500, vat: 0, total: 10500 });
  });

  it("VAT excluded is added on top", () => {
    const t = computeTotals({ ...base, lineTotals: [10000], channelType: "takeaway", vatMode: "excluded" });
    expect(t).toMatchObject({ vat: 700, total: 10700 });
  });

  it("VAT included is extracted from the total", () => {
    const t = computeTotals({ ...base, lineTotals: [10700], channelType: "takeaway", vatMode: "included" });
    expect(t).toMatchObject({ vat: 700, total: 10700 });
  });

  it("service charge applies only to dine-in, before VAT", () => {
    const input = { ...base, serviceChargeRate: 1000, lineTotals: [10000], vatMode: "excluded" as const };
    expect(computeTotals({ ...input, channelType: "dine_in" })).toMatchObject({ serviceCharge: 1000, vat: 770, total: 11770 });
    expect(computeTotals({ ...input, channelType: "takeaway" })).toMatchObject({ serviceCharge: 0, total: 10700 });
  });

  it("discount is clamped to the subtotal", () => {
    const t = computeTotals({ ...base, discount: 99999, lineTotals: [5000], channelType: "takeaway", vatMode: "none" });
    expect(t).toMatchObject({ discount: 5000, total: 0 });
  });

  it("GP is charged on delivery orders only", () => {
    const input = { ...base, gpRate: 3000, lineTotals: [10000], vatMode: "none" as const };
    expect(computeTotals({ ...input, channelType: "delivery" }).gpAmount).toBe(3000);
    expect(computeTotals({ ...input, channelType: "takeaway" }).gpAmount).toBe(0);
  });
});
