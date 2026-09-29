import { bkkIsoDate, DAY_MS } from "../../shared/time";
import { cx, Input } from "./ui";
import { t } from "../lib/i18n";

export interface Range {
  from: string;
  to: string;
}

const today = () => bkkIsoDate(Date.now());
const daysAgo = (n: number) => bkkIsoDate(Date.now() - n * DAY_MS);
const monthStart = (iso: string) => iso.slice(0, 8) + "01";
function prevMonth(): Range {
  const first = monthStart(today());
  const lastOfPrev = bkkIsoDate(Date.parse(`${first}T00:00:00+07:00`) - DAY_MS);
  return { from: monthStart(lastOfPrev), to: lastOfPrev };
}

export const PRESETS: { key: string; label: string; range: () => Range }[] = [
  { key: "today", label: t("วันนี้"), range: () => ({ from: today(), to: today() }) },
  { key: "yesterday", label: t("เมื่อวาน"), range: () => ({ from: daysAgo(1), to: daysAgo(1) }) },
  { key: "7d", label: t("7 วัน"), range: () => ({ from: daysAgo(6), to: today() }) },
  { key: "30d", label: t("30 วัน"), range: () => ({ from: daysAgo(29), to: today() }) },
  { key: "mtd", label: t("เดือนนี้"), range: () => ({ from: monthStart(today()), to: today() }) },
  { key: "prev", label: t("เดือนก่อน"), range: prevMonth },
];

export function DateRange({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  const active = PRESETS.find((p) => {
    const r = p.range();
    return r.from === value.from && r.to === value.to;
  })?.key;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {PRESETS.map((p) => (
        <button
          key={p.key}
          onClick={() => onChange(p.range())}
          aria-pressed={active === p.key}
          className={cx("h-9 rounded-full px-3 text-sm", active === p.key ? "bg-fg text-bg" : "border border-line bg-surface")}
        >
          {p.label}
        </button>
      ))}
      <div className="flex items-center gap-1">
        <Input type="date" className="h-9 w-40" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} aria-label={t("ตั้งแต่")} />
        <span className="text-muted">–</span>
        <Input type="date" className="h-9 w-40" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} aria-label={t("ถึง")} />
      </div>
    </div>
  );
}
