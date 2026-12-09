// Money given back when items of a paid bill are returned.

export type RefundableItem = { id: string; name: string; qty: number; returnedQty: number; lineTotal: number };

/**
 * Each returned unit gets back its share of what the customer actually paid: the line's
 * price scaled by total ÷ subtotal, so bill discounts, service charge and VAT come back in
 * the same proportion. The sum never exceeds what is left of the bill after earlier refunds.
 */
export function refundLines(
  order: { total: number; subtotal: number },
  items: RefundableItem[],
  picks: { itemId: string; qty: number }[],
  alreadyRefunded: number,
) {
  const ratio = order.subtotal > 0 ? order.total / order.subtotal : 0;
  const lines = picks.map((p) => {
    const item = items.find((i) => i.id === p.itemId);
    if (!item) throw new Error("ไม่พบรายการในบิลนี้");
    const left = item.qty - item.returnedQty;
    if (p.qty < 1 || p.qty > left) throw new Error(`"${item.name}" คืนได้สูงสุด ${left} ชิ้น`);
    return { itemId: item.id, name: item.name, qty: p.qty, amount: Math.round((item.lineTotal / item.qty) * p.qty * ratio), fullyReturned: p.qty === left };
  });
  const room = Math.max(0, order.total - alreadyRefunded);
  let total = lines.reduce((s, l) => s + l.amount, 0);
  // rounding (or an earlier refund) can leave less than the lines add up to: trim the last ones
  for (let i = lines.length - 1; total > room && i >= 0; i--) {
    const cut = Math.min(lines[i].amount, total - room);
    lines[i].amount -= cut;
    total -= cut;
  }
  return { lines, total };
}
