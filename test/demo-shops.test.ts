import { describe, expect, it } from "vitest";
import { buildDemoShop, DEMO_KINDS } from "../worker/lib/demo-shops";

const pins = { "1111": "h1", "2222": "h2", "3333": "h3", "4444": "h4", "5555": "h5", "6666": "h6" };
let n = 0;
const build = (kind: (typeof DEMO_KINDS)[number]) =>
  buildDemoShop(kind, { now: Date.UTC(2026, 11, 9, 7), newId: () => `id${++n}`, ownerEmail: "o@x.demo", ownerPasswordHash: "pw", pinHashes: pins, seed: 1 });

describe("demo shops", () => {
  for (const kind of DEMO_KINDS) {
    it(`${kind}: fits D1 limits and has a month of sales`, () => {
      const b = build(kind);
      const enc = new TextEncoder();
      // one statement ≤ 100 KB, and few enough for one request
      expect(Math.max(...b.statements.map((s) => enc.encode(s).length))).toBeLessThan(100_000);
      expect(b.statements.length).toBeLessThan(50);
      expect(b.orders).toBeGreaterThan(300);
      // every staff member but the owner signs in with a PIN
      expect(b.staff.filter((s) => s.role !== "owner").every((s) => s.pin && s.pin in pins)).toBe(true);
      expect(new Set(b.staff.map((s) => s.role))).toEqual(new Set(["owner", "manager", "cashier", "waiter", "kitchen"]));
    });
  }

  it("the same seed builds the same month", () => {
    const a = build("tamsang");
    const b = build("tamsang");
    expect(a.orders).toBe(b.orders);
  });
});
