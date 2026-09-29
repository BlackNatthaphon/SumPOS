// Pure stock math shared by the API (deduction) and the UI (recipe cost preview).

export interface RecipeLine {
  productId: string | null;
  variantId: string | null;
  modifierId: string | null;
  ingredientId: string;
  qty: number;
}

export interface SoldItem {
  productId: string;
  variantId: string | null;
  modifierIds: string[];
  qty: number;
}

/** Recipe lines that apply to one unit of a product with the chosen variant/modifiers. */
export function linesFor(lines: RecipeLine[], item: Omit<SoldItem, "qty">) {
  return lines.filter(
    (l) =>
      (l.productId === item.productId && !l.variantId && !l.modifierId) ||
      (l.productId === item.productId && l.variantId !== null && l.variantId === item.variantId) ||
      (l.modifierId !== null && item.modifierIds.includes(l.modifierId)),
  );
}

/** Total base-unit quantity of each ingredient consumed by the items. */
export function requirements(lines: RecipeLine[], items: SoldItem[]) {
  const need = new Map<string, number>();
  for (const item of items) {
    for (const l of linesFor(lines, item)) {
      need.set(l.ingredientId, (need.get(l.ingredientId) ?? 0) + l.qty * item.qty);
    }
  }
  return need;
}

/** Weighted-average unit cost after receiving `inQty` at `inCost`. Negative stock counts as zero. */
export function weightedAvgCost(onHand: number, avgCost: number, inQty: number, inCost: number) {
  const have = Math.max(onHand, 0);
  if (have + inQty <= 0) return inCost;
  return (have * avgCost + inQty * inCost) / (have + inQty);
}

/** Round quantities for storage/display without float noise (e.g. 0.30000000000000004). */
export const roundQty = (n: number) => Math.round(n * 1000) / 1000;
