// Profit & loss from period aggregates. All amounts in satang.

export interface PnlInput {
  /** sum of order totals as charged (incl. VAT and service charge) */
  sales: number;
  vat: number;
  /** delivery platform fees */
  gp: number;
  /** ingredient cost of what was sold, net of voided sales */
  cogs: number;
  /** waste + count/adjust differences valued at cost (positive = loss) */
  shrinkage: number;
  expenses: number;
}

export interface Pnl extends PnlInput {
  netSales: number;
  grossProfit: number;
  grossMargin: number | null;
  netProfit: number;
  netMargin: number | null;
}

export function profitAndLoss(i: PnlInput): Pnl {
  const netSales = i.sales - i.vat;
  const grossProfit = netSales - i.cogs - i.gp;
  const netProfit = grossProfit - i.shrinkage - i.expenses;
  return {
    ...i,
    netSales,
    grossProfit,
    grossMargin: netSales ? grossProfit / netSales : null,
    netProfit,
    netMargin: netSales ? netProfit / netSales : null,
  };
}
