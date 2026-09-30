import { cx } from "./ui";

/**
 * A coloured badge for a delivery app, recognised from the channel's name, so staff find the
 * right button at a glance. Plain initials in the app's colour — not the apps' trademarked logos.
 */
const BRANDS: { match: RegExp; short: string; bg: string; fg: string }[] = [
  { match: /line\s*man|ไลน์แมน|wongnai/i, short: "LM", bg: "#06c755", fg: "#fff" },
  { match: /grab|แกร็บ|แกรบ/i, short: "G", bg: "#00b14f", fg: "#fff" },
  { match: /shopee|ช้อปปี้/i, short: "S", bg: "#ee4d2d", fg: "#fff" },
  { match: /panda|แพนด้า/i, short: "fp", bg: "#d70f64", fg: "#fff" },
  { match: /robinhood|โรบินฮู้ด/i, short: "R", bg: "#6c2bd9", fg: "#fff" },
  { match: /lineman|line/i, short: "L", bg: "#06c755", fg: "#fff" },
];

export function deliveryBrand(name: string) {
  return BRANDS.find((b) => b.match.test(name)) ?? null;
}

export function DeliveryLogo({ name, className }: { name: string; className?: string }) {
  const b = deliveryBrand(name);
  return (
    <span
      aria-hidden
      className={cx("inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold", !b && "bg-surface-2 text-muted", className)}
      style={b ? { background: b.bg, color: b.fg } : undefined}
    >
      {b?.short ?? "🛵"}
    </span>
  );
}
