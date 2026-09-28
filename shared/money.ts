// All amounts are integer satang. Rates are basis points (1% = 100).

export const toSatang = (baht: number) => Math.round(baht * 100);
export const toBaht = (satang: number) => satang / 100;

const fmt = new Intl.NumberFormat("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatMoney = (satang: number) => fmt.format(satang / 100);

export const applyRate = (amount: number, rateBp: number) => Math.round((amount * rateBp) / 10000);
