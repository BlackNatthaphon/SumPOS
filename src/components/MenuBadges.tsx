import { t } from "../lib/i18n";

type Highlighted = { recommended?: boolean; bestSellerRank?: number | null; soldOut?: boolean };

/** "⭐ แนะนำ" / "🔥 ขายดี" / "หมด" chips laid over a menu photo's top-left corner. */
export function MenuBadges({ p, className = "" }: { p: Highlighted; className?: string }) {
  if (!p.recommended && !p.bestSellerRank && !p.soldOut) return null;
  return (
    <span className={`pointer-events-none absolute left-1.5 top-1.5 flex flex-wrap gap-1 ${className}`}>
      {p.soldOut && <span className="rounded-full bg-black/75 px-2 py-0.5 text-xs font-semibold text-white">{t("หมด")}</span>}
      {!p.soldOut && p.recommended && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-semibold text-black">{t("⭐ แนะนำ")}</span>}
      {!p.soldOut && p.bestSellerRank && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">{t("🔥 ขายดี")}</span>}
    </span>
  );
}

/** Recommended first, then best sellers by rank — the "เมนูเด่น" row customers see first. */
export function highlights<T extends Highlighted>(products: T[]): T[] {
  const score = (p: T) => (p.recommended ? 0 : 100) + (p.bestSellerRank ?? 50);
  return products.filter((p) => !p.soldOut && (p.recommended || p.bestSellerRank)).sort((a, b) => score(a) - score(b));
}
