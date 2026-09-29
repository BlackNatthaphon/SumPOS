import { useEffect, useRef, useState } from "react";

export interface Column {
  key: string;
  /** short axis label */
  label: string;
  value: number;
  /** tooltip lines */
  detail: string[];
}

const HEIGHT = 220;
const PAD = { top: 12, right: 8, bottom: 28, left: 56 };
const MAX_BAR = 24;

/** Rounds the axis max up to 1 / 2 / 2.5 / 5 × 10ⁿ and returns 4 clean ticks. */
function niceTicks(max: number) {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

/**
 * Single-series column chart: thin bars with a 4px rounded top, square at the baseline,
 * recessive grid, hover tooltip on a hit target the full width of each band.
 */
export function ColumnChart({ columns, formatValue, ariaLabel }: { columns: Column[]; formatValue: (v: number) => string; ariaLabel: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const ticks = niceTicks(Math.max(...columns.map((c) => c.value), 0));
  const yMax = ticks[ticks.length - 1];
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = plotW / Math.max(columns.length, 1);
  const barW = Math.max(2, Math.min(MAX_BAR, band - 2));
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;
  // show at most ~12 axis labels so they never collide
  const labelEvery = Math.ceil(columns.length / Math.max(1, Math.floor(plotW / 48)));
  const h = hover !== null ? columns[hover] : null;

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
      <svg width={width} height={HEIGHT} role="img" aria-label={ariaLabel} className="block">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--chart-axis)" : "var(--chart-grid)"} strokeWidth={1} />
            <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--muted)" style={{ fontVariantNumeric: "tabular-nums" }}>
              {formatValue(t)}
            </text>
          </g>
        ))}
        {columns.map((c, i) => {
          const x = PAD.left + i * band + (band - barW) / 2;
          const top = y(c.value);
          const hgt = PAD.top + plotH - top;
          const r = Math.min(4, barW / 2, hgt);
          return (
            <g key={c.key}>
              {c.value > 0 && (
                <path
                  d={`M${x},${top + hgt} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${top + hgt} Z`}
                  fill="var(--chart-1)"
                  opacity={hover === null || hover === i ? 1 : 0.45}
                />
              )}
              {i % labelEvery === 0 && (
                <text x={PAD.left + i * band + band / 2} y={HEIGHT - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">
                  {c.label}
                </text>
              )}
              {/* hit target: the whole band, taller than the bar */}
              <rect x={PAD.left + i * band} y={PAD.top} width={band} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
            </g>
          );
        })}
      </svg>
      {h && hover !== null && (
        <div
          role="tooltip"
          className="pointer-events-none absolute z-10 rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg"
          style={{
            left: Math.min(Math.max(PAD.left + hover * band + band / 2, 80), width - 80),
            top: Math.max(0, y(h.value) - 8),
            transform: "translate(-50%, -100%)",
          }}
        >
          {h.detail.map((line, i) => (
            <div key={i} className={i === 0 ? "font-semibold" : "text-muted"}>
              {line}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
