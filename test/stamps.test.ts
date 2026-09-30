import { describe, expect, it } from "vitest";
import { addStamps, removeStamps, stampBar, stampReward, stampsEarned, type StampRules } from "../shared/stamps";

const drinksOnly: StampRules = { stampEnabled: true, stampGoal: 10, stampProductIds: [], stampCategoryIds: ["drinks"] };
const latte = { productId: "latte", categoryId: "drinks", unitPrice: 6000, qty: 2 };
const tea = { productId: "tea", categoryId: "drinks", unitPrice: 4500, qty: 1 };
const rice = { productId: "rice", categoryId: "food", unitPrice: 8000, qty: 1 };

describe("stamp card", () => {
  it("counts only eligible items, one stamp per unit", () => {
    expect(stampsEarned(drinksOnly, [latte, tea, rice], 0)).toBe(3);
    expect(stampsEarned({ ...drinksOnly, stampEnabled: false }, [latte], 0)).toBe(0);
  });

  it("a free item is the cheapest eligible one and earns no stamp", () => {
    expect(stampReward(drinksOnly, [latte, tea, rice], 1)).toEqual({ used: 1, discount: 4500 });
    expect(stampReward(drinksOnly, [rice], 1)).toEqual({ used: 0, discount: 0 });
    expect(stampsEarned(drinksOnly, [latte, tea], 1)).toBe(2);
  });

  it("fills cards into rewards and carries the rest over", () => {
    expect(addStamps({ stamps: 8, rewards: 0 }, 3, 0, 10)).toEqual({ stamps: 1, rewards: 1 });
    expect(addStamps({ stamps: 0, rewards: 2 }, 25, 1, 10)).toEqual({ stamps: 5, rewards: 3 });
  });

  it("voiding undoes exactly what the bill did", () => {
    const before = { stamps: 8, rewards: 1 };
    const after = addStamps(before, 3, 1, 10);
    expect(removeStamps(after, 3, 1, 10)).toEqual(before);
  });

  it("draws a progress bar", () => {
    expect(stampBar(3, 5)).toBe("●●●○○");
  });
});
