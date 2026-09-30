import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { lineTotal } from "../../../shared/pricing";
import { api } from "../../lib/api";
import { ln, lnVariant, t } from "../../lib/i18n";
import { baht, KITCHEN_LABEL } from "../../lib/format";
import type { KitchenStatus, Menu, Product } from "../../lib/types";
import { Badge, Button, cx, ErrorText, Modal } from "../../components/ui";
import { LangSwitch } from "../../components/LangSwitch";
import { highlights, MenuBadges } from "../../components/MenuBadges";
import { needsOptions, ProductOptionsModal, type ItemSelection } from "../pos/ProductOptionsModal";

interface QrData {
  shop: { name: string; logoUrl: string | null };
  table: { name: string };
  mode: "auto" | "confirm";
  menu: Menu;
  /** names of automatic promotions running now */
  promotions?: string[];
  order: { orderNo: string; total: number; items: { name: string; nameEn?: string | null; variantName: string | null; variantNameEn?: string | null; qty: number; lineTotal: number; kitchenStatus: KitchenStatus }[] } | null;
}

type CartLine = ItemSelection & { key: string; label: string; detail: string; lineTotal: number };

/** Customer-facing menu behind a table's QR code. No login; the token in the URL identifies the table. */
export function QrOrderPage() {
  const { token } = useParams();
  const qc = useQueryClient();
  const { data, error, isLoading } = useQuery({
    queryKey: ["qr", token],
    queryFn: () => api.get<QrData>(`/qr/${token}`),
    refetchInterval: 20_000,
  });
  const [cart, setCart] = useState<CartLine[]>([]);
  const [category, setCategory] = useState("all");
  const [picking, setPicking] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [sent, setSent] = useState<{ auto: boolean } | null>(null);

  const submit = useMutation({
    mutationFn: () => api.post<{ sentToKitchen: boolean }>(`/qr/${token}/items`, { items: cart.map(({ productId, variantId, modifierIds, qty, note }) => ({ productId, variantId, modifierIds, qty, note })) }),
    onSuccess: (r) => {
      setCart([]);
      setCartOpen(false);
      setSent({ auto: r.sentToKitchen });
      qc.invalidateQueries({ queryKey: ["qr", token] });
    },
  });

  const products = useMemo(() => (data?.menu.products ?? []).filter((p) => category === "all" || p.categoryId === category), [data, category]);
  const featured = useMemo(() => highlights(data?.menu.products ?? []), [data]);

  if (isLoading) return <div className="p-10 text-center text-muted">{t("กำลังโหลด…")}</div>;
  if (error || !data) return <div className="p-10 text-center">{error?.message ?? t("ไม่พบข้อมูล")}</div>;
  const menu = data.menu;

  const add = (sel: ItemSelection) => {
    const p = menu.products.find((x) => x.id === sel.productId)!;
    const v = p.variants.find((x) => x.id === sel.variantId);
    const mods = menu.modifierGroups.flatMap((g) => g.modifiers).filter((m) => sel.modifierIds.includes(m.id));
    const price = lineTotal(p.price, v?.priceDelta ?? 0, mods.map((m) => m.priceDelta), sel.qty);
    setCart((c) => [
      ...c,
      { ...sel, key: crypto.randomUUID(), label: ln(p) + (v ? ` (${ln(v)})` : ""), detail: [mods.map((m) => ln(m)).join(", "), sel.note].filter(Boolean).join(" · "), lineTotal: price.lineTotal },
    ]);
    setPicking(null);
  };
  const setQty = (key: string, qty: number) =>
    setCart((c) => (qty <= 0 ? c.filter((i) => i.key !== key) : c.map((i) => (i.key === key ? { ...i, qty, lineTotal: (i.lineTotal / i.qty) * qty } : i))));
  const choose = (p: Product) => (needsOptions(p) ? setPicking(p) : add({ productId: p.id, variantId: null, modifierIds: [], qty: 1, note: null }));
  const cartTotal = cart.reduce((s, i) => s + i.lineTotal, 0);
  const cartCount = cart.reduce((s, i) => s + i.qty, 0);

  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col pb-28">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
        {data.shop.logoUrl && <img src={data.shop.logoUrl} alt="" className="h-10 w-10 rounded-lg object-contain" />}
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{data.shop.name}</div>
          <div className="text-sm text-muted">{t("โต๊ะ {0}", data.table.name)}</div>
        </div>
        <LangSwitch />
      </header>

      {!!data.promotions?.length && (
        <div className="border-b border-line bg-ok/10 px-4 py-2 text-sm">🎁 {t("โปรโมชันตอนนี้: {0}", data.promotions.join(" · "))}</div>
      )}

      {data.order && data.order.items.length > 0 && (
        <details className="border-b border-line bg-surface px-4 py-3">
          <summary className="cursor-pointer font-medium">
            {t("รายการที่สั่งแล้ว ({0})", data.order.items.reduce((s, i) => s + i.qty, 0))} · {baht(data.order.total)}
          </summary>
          <ul className="mt-2 space-y-1 text-sm">
            {data.order.items.map((i, n) => (
              <li key={n} className="flex items-center justify-between gap-2">
                <span>
                  {i.qty}× {ln(i)}
                  {lnVariant(i) && ` (${lnVariant(i)})`}
                </span>
                <Badge tone={i.kitchenStatus === "ready" || i.kitchenStatus === "served" ? "ok" : "neutral"}>
                  {i.kitchenStatus === "new" ? t("รอพนักงานยืนยัน") : KITCHEN_LABEL[i.kitchenStatus]}
                </Badge>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">{t("ชำระเงินที่เคาน์เตอร์หรือเรียกพนักงาน")}</p>
        </details>
      )}

      <div className="sticky top-[65px] z-10 flex gap-2 overflow-x-auto border-b border-line bg-bg px-4 py-2">
        {[{ id: "all", name: t("ทั้งหมด") }, ...menu.categories].map((c) => (
          <button key={c.id} onClick={() => setCategory(c.id)} className={cx("h-9 shrink-0 rounded-full px-4 text-sm", category === c.id ? "bg-brand text-brand-fg" : "border border-line bg-surface")}>
            {ln(c)}
          </button>
        ))}
      </div>

      {category === "all" && featured.length > 0 && (
        <section className="border-b border-line px-4 py-3">
          <h2 className="mb-2 font-semibold">{t("⭐ เมนูแนะนำ & ขายดี")}</h2>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
            {featured.map((p) => (
              <button key={p.id} onClick={() => choose(p)} className="relative w-36 shrink-0 overflow-hidden rounded-xl border border-line bg-surface text-left">
                <MenuBadges p={p} />
                {p.imageUrl ? (
                  <img src={p.imageUrl} alt="" loading="lazy" className="aspect-square w-full object-cover" />
                ) : (
                  <div className="flex aspect-square w-full items-center justify-center bg-surface-2 text-4xl text-muted">{ln(p).charAt(0)}</div>
                )}
                <div className="p-2">
                  <div className="line-clamp-2 text-sm font-medium leading-tight">{ln(p)}</div>
                  <div className="text-sm text-muted">{baht(p.price)}</div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      <ul className="divide-y divide-line">
        {products.map((p) => (
          <li key={p.id}>
            <button disabled={p.soldOut} onClick={() => choose(p)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2 disabled:opacity-60">
              <span className={cx("relative shrink-0", p.soldOut && "grayscale")}>
                {p.imageUrl ? (
                  <img src={p.imageUrl} alt="" loading="lazy" className="h-20 w-20 rounded-lg object-cover" />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-lg bg-surface-2 text-2xl text-muted">{ln(p).charAt(0)}</div>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{ln(p)}</span>
                {p.description && <span className="line-clamp-2 block text-sm text-muted">{p.description}</span>}
                <span className="mt-0.5 flex flex-wrap items-center gap-1 text-sm">
                  <span className="text-muted">{baht(p.price)}</span>
                  {p.soldOut ? (
                    <Badge tone="danger">{t("หมด")}</Badge>
                  ) : (
                    <>
                      {p.recommended && <Badge tone="warn">{t("⭐ แนะนำ")}</Badge>}
                      {p.bestSellerRank && <Badge tone="danger">{t("🔥 ขายดี")}</Badge>}
                    </>
                  )}
                </span>
              </span>
              {!p.soldOut && (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-xl text-brand-fg" aria-hidden>
                  +
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>

      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface p-3">
          <div className="mx-auto max-w-2xl">
            <Button size="lg" className="w-full justify-between" onClick={() => setCartOpen(true)}>
              <span>{t("ตะกร้า {0} รายการ", cartCount)}</span>
              <span>{baht(cartTotal)}</span>
            </Button>
          </div>
        </div>
      )}

      {picking && <ProductOptionsModal product={picking} groups={menu.modifierGroups} pending={false} onClose={() => setPicking(null)} onAdd={add} />}

      {cartOpen && (
        <Modal open onClose={() => setCartOpen(false)} title={t("ตะกร้า")}>
          <ul className="divide-y divide-line">
            {cart.map((i) => (
              <li key={i.key} className="flex items-start justify-between gap-2 py-2">
                <div className="min-w-0">
                  <div className="font-medium">{i.label}</div>
                  {i.detail && <div className="text-sm text-muted">{i.detail}</div>}
                </div>
                <div className="shrink-0 text-right">
                  <div className="tabular-nums">{baht(i.lineTotal)}</div>
                  <div className="mt-1 flex items-center gap-1">
                    <button onClick={() => setQty(i.key, i.qty - 1)} aria-label={t("ลด")} className="h-8 w-8 rounded-lg border border-line">
                      −
                    </button>
                    <span className="w-6 text-center tabular-nums">{i.qty}</span>
                    <button onClick={() => setQty(i.key, i.qty + 1)} aria-label={t("เพิ่ม")} className="h-8 w-8 rounded-lg border border-line">
                      +
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex justify-between text-lg font-bold">
            <span>{t("รวม")}</span>
            <span>{baht(cartTotal)}</span>
          </div>
          <p className="text-xs text-muted">{t("ราคายังไม่รวมค่าบริการ/VAT (ถ้ามี)")}</p>
          <ErrorText error={submit.error} />
          <Button size="lg" className="mt-3 w-full" loading={submit.isPending} onClick={() => submit.mutate()}>
            {t("ยืนยันสั่งอาหาร")}
          </Button>
        </Modal>
      )}

      {sent && (
        <Modal open onClose={() => setSent(null)} title={t("ส่งออเดอร์แล้ว")}>
          <p className="text-center text-lg">{sent.auto ? t("ครัวได้รับออเดอร์แล้ว 🍳") : t("พนักงานจะยืนยันออเดอร์ให้ในไม่ช้า")}</p>
          <Button className="mt-4 w-full" onClick={() => setSent(null)}>
            {t("สั่งเพิ่ม")}
          </Button>
        </Modal>
      )}
    </div>
  );
}
