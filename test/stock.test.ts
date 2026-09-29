import { describe, expect, it } from "vitest";
import { requirements, roundQty, weightedAvgCost, type RecipeLine } from "../shared/stock";

const L = (o: Partial<RecipeLine> & Pick<RecipeLine, "ingredientId" | "qty">): RecipeLine => ({
  productId: null,
  variantId: null,
  modifierId: null,
  ...o,
});

// Thai tea: 10g tea + 150ml milk; "ปั่น" variant adds 200g ice; "เพิ่มไข่มุก" modifier adds 50g pearls
const lines: RecipeLine[] = [
  L({ productId: "tea", ingredientId: "tea-leaf", qty: 10 }),
  L({ productId: "tea", ingredientId: "milk", qty: 150 }),
  L({ productId: "tea", variantId: "frappe", ingredientId: "ice", qty: 200 }),
  L({ modifierId: "pearl", ingredientId: "pearls", qty: 50 }),
  L({ productId: "coffee", ingredientId: "milk", qty: 100 }),
];

describe("requirements", () => {
  it("uses the base recipe times quantity", () => {
    const r = requirements(lines, [{ productId: "tea", variantId: null, modifierIds: [], qty: 2 }]);
    expect(Object.fromEntries(r)).toEqual({ "tea-leaf": 20, milk: 300 });
  });

  it("adds variant and modifier lines", () => {
    const r = requirements(lines, [{ productId: "tea", variantId: "frappe", modifierIds: ["pearl"], qty: 1 }]);
    expect(Object.fromEntries(r)).toEqual({ "tea-leaf": 10, milk: 150, ice: 200, pearls: 50 });
  });

  it("sums the same ingredient across items", () => {
    const r = requirements(lines, [
      { productId: "tea", variantId: null, modifierIds: [], qty: 1 },
      { productId: "coffee", variantId: null, modifierIds: ["pearl"], qty: 2 },
    ]);
    expect(Object.fromEntries(r)).toEqual({ "tea-leaf": 10, milk: 350, pearls: 100 });
  });

  it("ignores a variant line of another product", () => {
    const r = requirements(lines, [{ productId: "coffee", variantId: "frappe", modifierIds: [], qty: 1 }]);
    expect(Object.fromEntries(r)).toEqual({ milk: 100 });
  });
});

describe("weightedAvgCost", () => {
  it("averages by quantity", () => {
    // 1000g @ 0.2 satang + 1000g @ 0.4 satang → 0.3
    expect(weightedAvgCost(1000, 0.2, 1000, 0.4)).toBeCloseTo(0.3);
  });

  it("treats negative stock as empty", () => {
    expect(weightedAvgCost(-50, 99, 100, 0.5)).toBe(0.5);
  });
});

it("roundQty removes float noise", () => {
  expect(roundQty(0.1 + 0.2)).toBe(0.3);
});
