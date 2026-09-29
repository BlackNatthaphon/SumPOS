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

/** YYYY-MM-DD (Bangkok) → epoch ms of that day's 00:00 Bangkok. */
export const bkkDayStart = (iso: string) => Date.parse(`${iso}T00:00:00+07:00`);

/** YYYY-MM-DD in Bangkok time */
export const bkkIsoDate = (ts: number) => new Date(ts + TH_OFFSET_MS).toISOString().slice(0, 10);

/** Inclusive Bangkok date range → [start, end) epoch ms. */
export function bkkRange(from: string, to: string) {
  return { start: bkkDayStart(from), end: bkkDayStart(to) + DAY_MS };
}

/** Every YYYY-MM-DD from..to inclusive (for filling empty days in charts). */
export function bkkDays(from: string, to: string) {
  const days: string[] = [];
  for (let t = bkkDayStart(from); t <= bkkDayStart(to); t += DAY_MS) days.push(bkkIsoDate(t));
  return days;
}
