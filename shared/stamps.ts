// Stamp card ("buy 10, get 1 free"): each eligible item on a paid bill is one stamp; every
// `stampGoal` stamps turn into one free item. A free item is worth the cheapest eligible item
// on the bill it is used on, and does not earn a stamp itself.

export interface StampRules {
  stampEnabled: boolean;
  stampGoal: number;
  stampProductIds: string[];
  stampCategoryIds: string[];
}

export interface StampLine {
  productId: string;
  categoryId: string | null;
  unitPrice: number;
  qty: number;
}

export const stampEligible = (r: StampRules, l: StampLine) =>
  (!r.stampProductIds.length && !r.stampCategoryIds.length) || r.stampProductIds.includes(l.productId) || (!!l.categoryId && r.stampCategoryIds.includes(l.categoryId));

/** Unit prices of the eligible items on a bill, cheapest first. */
function eligibleUnits(r: StampRules, lines: StampLine[]) {
  return lines
    .filter((l) => stampEligible(r, l))
    .flatMap((l) => Array.from({ length: l.qty }, () => l.unitPrice))
    .sort((a, b) => a - b);
}

/** How many free items can be used on this bill, and what they take off. */
export function stampReward(r: StampRules, lines: StampLine[], wanted: number) {
  const units = eligibleUnits(r, lines);
  const used = Math.max(0, Math.min(wanted, units.length));
  return { used, discount: units.slice(0, used).reduce((s, p) => s + p, 0) };
}

/** Stamps a paid bill earns (free items do not count). */
export const stampsEarned = (r: StampRules, lines: StampLine[], used: number) => (r.stampEnabled ? Math.max(0, eligibleUnits(r, lines).length - used) : 0);

type Card = { stamps: number; rewards: number };

/** After payment: spend the free items used, add the stamps, turn full cards into rewards. */
export function addStamps(card: Card, earned: number, used: number, goal: number): Card {
  const total = card.stamps + earned;
  return { stamps: total % goal, rewards: Math.max(0, card.rewards - used) + Math.floor(total / goal) };
}

/** When a paid bill is voided: give the free items back and take the stamps away again. */
export function removeStamps(card: Card, earned: number, used: number, goal: number): Card {
  let stamps = card.stamps - earned;
  let rewards = card.rewards + used;
  // a card that filled up because of this bill un-fills
  while (stamps < 0 && rewards > 0) {
    rewards--;
    stamps += goal;
  }
  return { stamps: Math.max(0, stamps), rewards };
}

/** "☕☕☕○○○○○○○" style progress for chats and receipts. */
export const stampBar = (stamps: number, goal: number, on = "●", off = "○") => on.repeat(Math.min(stamps, goal)) + off.repeat(Math.max(0, goal - stamps));
