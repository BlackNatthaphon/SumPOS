import { describe, expect, it } from "vitest";
import { addMonths, renewalPeriod } from "../worker/lib/plans";

const utc = (s: string) => Date.parse(s + "T00:00:00Z");

describe("addMonths", () => {
  it("adds calendar months", () => {
    expect(addMonths(utc("2026-01-15"), 1)).toBe(utc("2026-02-15"));
    expect(addMonths(utc("2026-11-15"), 3)).toBe(utc("2027-02-15"));
  });

  it("clamps to the end of shorter months", () => {
    expect(addMonths(utc("2026-01-31"), 1)).toBe(utc("2026-02-28"));
    expect(addMonths(utc("2028-01-31"), 1)).toBe(utc("2028-02-29"));
  });
});

describe("renewalPeriod", () => {
  const now = utc("2026-09-29");

  it("extends from the current end when still active", () => {
    const p = renewalPeriod(utc("2026-10-10"), 1, now);
    expect(p).toEqual({ startsAt: utc("2026-10-10"), endsAt: utc("2026-11-10") });
  });

  it("starts from now when already expired", () => {
    const p = renewalPeriod(utc("2026-09-01"), 12, now);
    expect(p).toEqual({ startsAt: now, endsAt: utc("2027-09-29") });
  });
});
