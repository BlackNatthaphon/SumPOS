// Business dates are in Thailand time (UTC+7, no DST).
const TH_OFFSET_MS = 7 * 60 * 60 * 1000;

/** YYYYMMDD in Bangkok time */
export function bkkDateKey(ts: number) {
  return new Date(ts + TH_OFFSET_MS).toISOString().slice(0, 10).replaceAll("-", "");
}

/** Epoch ms of 00:00 Bangkok time for the day containing ts */
export function bkkStartOfDay(ts: number) {
  const d = new Date(ts + TH_OFFSET_MS);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime() - TH_OFFSET_MS;
}

export const DAY_MS = 24 * 60 * 60 * 1000;
