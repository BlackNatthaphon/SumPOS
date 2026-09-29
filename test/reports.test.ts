import { describe, expect, it } from "vitest";
import { profitAndLoss } from "../shared/reports";
import { bkkDays, bkkRange } from "../shared/time";

describe("profitAndLoss", () => {
  it("derives net sales, gross and net profit", () => {
    const p = profitAndLoss({ sales: 107000, vat: 7000, gp: 5000, cogs: 30000, shrinkage: 1000, expenses: 20000 });
    expect(p.netSales).toBe(100000);
    expect(p.grossProfit).toBe(65000);
    expect(p.grossMargin).toBeCloseTo(0.65);
    expect(p.netProfit).toBe(44000);
    expect(p.netMargin).toBeCloseTo(0.44);
  });

  it("has no margin without sales", () => {
    const p = profitAndLoss({ sales: 0, vat: 0, gp: 0, cogs: 0, shrinkage: 0, expenses: 500 });
    expect(p.netProfit).toBe(-500);
    expect(p.grossMargin).toBeNull();
  });
});

describe("Bangkok date ranges", () => {
  it("maps an inclusive range to [00:00, next 00:00) Bangkok", () => {
    const r = bkkRange("2026-09-01", "2026-09-30");
    expect(new Date(r.start).toISOString()).toBe("2026-08-31T17:00:00.000Z");
    expect(new Date(r.end).toISOString()).toBe("2026-09-30T17:00:00.000Z");
  });

  it("lists every day", () => {
    expect(bkkDays("2026-02-27", "2026-03-02")).toEqual(["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  });
});
