import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate } from "react-router";
import { api } from "../../lib/api";
import { baht } from "../../lib/format";
import { Badge, cx } from "../../components/ui";
import { LangSwitch } from "../../components/LangSwitch";
import { highlights, MenuBadges } from "../../components/MenuBadges";
import { MadeBy } from "../../components/MadeBy";
import { ln, t } from "../../lib/i18n";

interface Site {
  shop: {
    name: string;
    logoUrl: string | null;
    about: string | null;
    hours: string | null;
    mapUrl: string | null;
    phone: string | null;
    address: string | null;
    reviewUrl: string | null;
    lineUrl: string | null;
    open: boolean;
    queueOpen: boolean;
  };
  branches: { id: string; name: string; address: string | null; phone: string | null }[];
  menu: {
    categories: { id: string; name: string; nameEn: string | null }[];
    products: { id: string; categoryId: string | null; name: string; nameEn: string | null; price: number; imageUrl: string | null; description: string | null; recommended: boolean; soldOut: boolean; bestSellerRank: number | null; variants: { name: string; nameEn: string | null; priceDelta: number }[] }[];
  };
}

/**
 * The shop's free public page at /s/{slug}: menu and prices, hours, map, branches,
 * "add us on LINE" and "take a queue number". Staff sign in from the link at the bottom.
 */
export function ShopSitePage() {
  const { data, error, isLoading } = useQuery({ queryKey: ["site"], queryFn: () => api.get<Site>("/site"), retry: false });
  const [category, setCategory] = useState("all");

  if (isLoading) return <div className="p-10 text-center text-muted">{t("กำลังโหลด…")}</div>;
  // site turned off (or unavailable): straight to the staff side as before
  if (error || !data) return <Navigate to="/admin" replace />;

  const { shop, menu } = data;
  const products = menu.products.filter((p) => category === "all" || p.categoryId === category);
  const featured = highlights(menu.products);
  const priceLabel = (p: Site["menu"]["products"][number]) => {
    const min = p.price + Math.min(0, ...p.variants.map((v) => v.priceDelta));
    return p.variants.length > 1 ? t("เริ่ม {0}", baht(min)) : baht(p.price);
  };

  return (
    <div className="mx-auto min-h-full max-w-3xl pb-10">
      <header className="flex flex-col items-center gap-3 bg-brand px-4 pb-8 pt-10 text-center text-brand-fg">
        <div className="absolute right-4 top-4">
          <LangSwitch />
        </div>
        {shop.logoUrl ? (
          <img src={shop.logoUrl} alt="" className="h-24 w-24 rounded-2xl bg-white object-contain p-1 shadow" />
        ) : (
          <div className="flex h-24 w-24 items-center justify-center rounded-2xl bg-white/20 text-4xl font-bold">{shop.name.charAt(0)}</div>
        )}
        <h1 className="text-3xl font-bold">{shop.name}</h1>
        {shop.about && <p className="max-w-xl whitespace-pre-line opacity-90">{shop.about}</p>}
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {shop.lineUrl && (
            <a href={shop.lineUrl} className="rounded-full bg-[#06c755] px-5 py-2 font-semibold text-white shadow">
              {t("เพิ่มเพื่อน LINE · สะสมแต้ม")}
            </a>
          )}
          {shop.queueOpen && (
            <Link to="/q" className="rounded-full bg-white px-5 py-2 font-semibold text-brand shadow">
              {t("รับบัตรคิว")}
            </Link>
          )}
          {shop.mapUrl && (
            <a href={shop.mapUrl} target="_blank" rel="noreferrer" className="rounded-full bg-white/20 px-5 py-2 font-semibold">
              {t("📍 แผนที่")}
            </a>
          )}
        </div>
      </header>

      <section className="grid gap-3 p-4 sm:grid-cols-2">
        {shop.hours && (
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="text-sm font-semibold">{t("เวลาเปิด-ปิด")}</div>
            <div className="whitespace-pre-line text-sm text-muted">{shop.hours}</div>
          </div>
        )}
        {(shop.phone || shop.address) && (
          <div className="rounded-xl border border-line bg-surface p-4 text-sm">
            <div className="font-semibold">{t("ติดต่อ")}</div>
            {shop.address && <div className="text-muted">{shop.address}</div>}
            {shop.phone && (
              <a href={`tel:${shop.phone}`} className="text-brand underline">
                {shop.phone}
              </a>
            )}
          </div>
        )}
      </section>

      {featured.length > 0 && (
        <section className="mb-6 px-4">
          <h2 className="mb-3 text-xl font-bold">{t("⭐ เมนูแนะนำ & ขายดี")}</h2>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
            {featured.map((p) => (
              <div key={p.id} className="relative w-40 shrink-0 overflow-hidden rounded-xl border border-line bg-surface">
                <MenuBadges p={p} />
                {p.imageUrl ? (
                  <img src={p.imageUrl} alt="" loading="lazy" className="aspect-square w-full object-cover" />
                ) : (
                  <div className="flex aspect-square w-full items-center justify-center bg-surface-2 text-4xl text-muted">{ln(p).charAt(0)}</div>
                )}
                <div className="p-2">
                  <div className="line-clamp-2 text-sm font-medium leading-tight">{ln(p)}</div>
                  <div className="text-sm font-semibold text-brand tabular-nums">{priceLabel(p)}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="px-4">
        <h2 className="mb-3 text-xl font-bold">{t("เมนู")}</h2>
        <div className="mb-4 flex gap-2 overflow-x-auto">
          {[{ id: "all", name: t("ทั้งหมด"), nameEn: null }, ...menu.categories].map((c) => (
            <button key={c.id} onClick={() => setCategory(c.id)} className={cx("h-9 shrink-0 rounded-full px-4 text-sm", category === c.id ? "bg-brand text-brand-fg" : "border border-line bg-surface")}>
              {ln(c)}
            </button>
          ))}
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {products.map((p) => (
            <li key={p.id} className={cx("flex gap-3 rounded-xl border border-line bg-surface p-3", p.soldOut && "opacity-60")}>
              {p.imageUrl ? (
                <img src={p.imageUrl} alt="" loading="lazy" className="h-24 w-24 shrink-0 rounded-lg object-cover" />
              ) : (
                <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-2xl text-muted">{ln(p).charAt(0)}</div>
              )}
              <div className="min-w-0">
                <div className="font-medium">
                  {ln(p)}{" "}
                  {p.soldOut ? (
                    <Badge tone="danger">{t("หมด")}</Badge>
                  ) : (
                    <>
                      {p.recommended && <Badge tone="warn">{t("⭐ แนะนำ")}</Badge>} {p.bestSellerRank && <Badge tone="danger">{t("🔥 ขายดี")}</Badge>}
                    </>
                  )}
                </div>
                {p.description && <div className="line-clamp-2 text-sm text-muted">{p.description}</div>}
                {p.variants.length > 0 && <div className="text-xs text-muted">{p.variants.map((v) => ln(v)).join(" · ")}</div>}
                <div className="mt-1 font-semibold text-brand tabular-nums">{priceLabel(p)}</div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {data.branches.length > 1 && (
        <section className="mt-6 px-4">
          <h2 className="mb-3 text-xl font-bold">{t("สาขา")}</h2>
          <ul className="space-y-2">
            {data.branches.map((b) => (
              <li key={b.id} className="rounded-xl border border-line bg-surface p-3 text-sm">
                <div className="font-medium">{b.name}</div>
                {b.address && <div className="text-muted">{b.address}</div>}
                {b.phone && <div className="text-muted">{b.phone}</div>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {shop.reviewUrl && (
        <div className="mt-6 px-4 text-center">
          <a href={shop.reviewUrl} target="_blank" rel="noreferrer" className="text-brand underline">
            {t("⭐ รีวิวร้านบน Google")}
          </a>
        </div>
      )}

      <footer className="mt-10 text-center text-xs text-muted">
        <Link to="/login" className="underline">
          {t("สำหรับพนักงาน: เข้าสู่ระบบ")}
        </Link>
        <MadeBy className="mt-2" />
      </footer>
    </div>
  );
}
