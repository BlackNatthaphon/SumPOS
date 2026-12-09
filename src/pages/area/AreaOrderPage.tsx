// Customer page behind a food-court table QR: every shop's menu on one page, one cart.
// The cart is split per shop on the server; each shop cooks and bills its own part.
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
import { needsOptions, ProductOptionsModal, type ItemSelection } from "../pos/ProductOptionsModal";

interface Shop {
  id: string;
  name: string;
  logoUrl: string | null;
  menu: Menu;
  order: { orderNo: string; total: number; items: { name: string; nameEn?: string | null; variantName: string | null; variantNameEn?: string | null; qty: number; lineTotal: number; kitchenStatus: KitchenStatus }[] } | null;
}
interface AreaData {
  area: { name: string };
  table: { name: string };
  shops: Shop[];
}

type CartLine = ItemSelection & { key: string; shopId: string; label: string; detail: string; lineTotal: number };

export function AreaOrderPage() {
  const { slug, token } = useParams();
  const qc = useQueryClient();
  const key = ["area-qr", slug, token];
  const { data, error, isLoading } = useQuery({ queryKey: key, queryFn: () => api.get<AreaData>(`/area-public/${slug}/t/${token}`), refetchInterval: 20_000 });
  const [cart, setCart] = useState<CartLine[]>([]);
  const [shopFilter, setShopFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [picking, setPicking] = useState<{ shop: Shop; product: Product } | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [sent, setSent] = useState<{ shopId: string; orderNo: string; sentToKitchen: boolean }[] | null>(null);

  const submit = useMutation({
    mutationFn: () =>
      api.post<{ orders: { shopId: string; orderNo: string; sentToKitchen: boolean }[] }>(`/area-public/${slug}/t/${token}/items`, {
        items: cart.map(({ shopId, productId, variantId, modifierIds, qty, note }) => ({ shopId, productId, variantId, modifierIds, qty, note })),
      }),
    onSuccess: (r) => {
      setCart([]);
      setCartOpen(false);
      setSent(r.orders);
      qc.invalidateQueries({ queryKey: key });
    },
  });

  const shops = data?.shops ?? [];
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shops
      .filter((s) => shopFilter === "all" || s.id === shopFilter)
      .map((s) => ({ shop: s, products: s.menu.products.filter((p) => !q || ln(p).toLowerCase().includes(q) || p.name.toLowerCase().includes(q)) }))
      .filter((x) => x.products.length);
  }, [shops, shopFilter, search]);

  if (isLoading) return <div className="p-10 text-center text-muted">{t("กำลังโหลด…")}</div>;
  if (error || !data) return <div className="p-10 text-center">{error?.message ?? t("ไม่พบข้อมูล")}</div>;
  const shopName = (id: string) => shops.find((s) => s.id === id)?.name ?? "";

  const add = (shop: Shop, sel: ItemSelection) => {
    const p = shop.menu.products.find((x) => x.id === sel.productId)!;
    const v = p.variants.find((x) => x.id === sel.variantId);
    const mods = shop.menu.modifierGroups.flatMap((g) => g.modifiers).filter((m) => sel.modifierIds.includes(m.id));
    const price = lineTotal(p.price, v?.priceDelta ?? 0, mods.map((m) => m.priceDelta), sel.qty);
    setCart((c) => [
      ...c,
      { ...sel, key: crypto.randomUUID(), shopId: shop.id, label: ln(p) + (v ? ` (${ln(v)})` : ""), detail: [mods.map((m) => ln(m)).join(", "), sel.note].filter(Boolean).join(" · "), lineTotal: price.lineTotal },
    ]);
    setPicking(null);
  };
  const choose = (shop: Shop, p: Product) => (needsOptions(p) ? setPicking({ shop, product: p }) : add(shop, { productId: p.id, variantId: null, modifierIds: [], qty: 1, note: null }));
  const setQty = (k: string, qty: number) =>
    setCart((c) => (qty <= 0 ? c.filter((i) => i.key !== k) : c.map((i) => (i.key === k ? { ...i, qty, lineTotal: (i.lineTotal / i.qty) * qty } : i))));
  const cartTotal = cart.reduce((s, i) => s + i.lineTotal, 0);
  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  const cartShops = [...new Set(cart.map((i) => i.shopId))];
  const ordered = shops.filter((s) => s.order && s.order.items.length);

  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col pb-28">
      <header className="sticky top-0 z-10 border-b border-line bg-surface px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="text-3xl">🏬</div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{data.area.name}</div>
            <div className="text-sm text-muted">{t("โต๊ะ {0} · สั่งได้ทุกร้าน", data.table.name)}</div>
          </div>
          <LangSwitch />
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("🔍 ค้นหาเมนู")}
          className="mt-2 h-10 w-full rounded-xl border border-line bg-bg px-3 text-base"
        />
        <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4">
          {[{ id: "all", name: t("ทุกร้าน") }, ...shops].map((s) => (
            <button key={s.id} onClick={() => setShopFilter(s.id)} className={cx("h-9 shrink-0 rounded-full px-4 text-sm", shopFilter === s.id ? "bg-brand text-brand-fg" : "border border-line bg-surface")}>
              {s.name}
            </button>
          ))}
        </div>
      </header>

      {ordered.length > 0 && (
        <details className="border-b border-line bg-surface px-4 py-3">
          <summary className="cursor-pointer font-medium">{t("รายการที่สั่งแล้ว — แยกจ่ายที่แต่ละร้าน")}</summary>
          {ordered.map((s) => (
            <div key={s.id} className="mt-3">
              <div className="flex justify-between font-semibold">
                <span>
                  {s.name} · #{s.order!.orderNo}
                </span>
                <span className="tabular-nums">{baht(s.order!.total)}</span>
              </div>
              <ul className="mt-1 space-y-1 text-sm">
                {s.order!.items.map((i, n) => (
                  <li key={n} className="flex items-center justify-between gap-2">
                    <span>
                      {i.qty}× {ln(i)}
                      {lnVariant(i) && ` (${lnVariant(i)})`}
                    </span>
                    <Badge tone={i.kitchenStatus === "ready" || i.kitchenStatus === "served" ? "ok" : "neutral"}>
                      {i.kitchenStatus === "new" ? t("รอร้านยืนยัน") : KITCHEN_LABEL[i.kitchenStatus]}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="mt-3 text-xs text-muted">{t("ชำระเงินที่หน้าร้านแต่ละร้าน แจ้งเลขโต๊ะหรือเลขออเดอร์")}</p>
        </details>
      )}

      {shops.length === 0 && <div className="p-10 text-center text-muted">{t("ยังไม่มีร้านเปิดรับออเดอร์")}</div>}
      {shown.map(({ shop, products }) => (
        <section key={shop.id}>
          <h2 className="flex items-center gap-2 border-y border-line bg-surface-2 px-4 py-2 font-semibold">
            {shop.logoUrl && <img src={shop.logoUrl} alt="" className="h-7 w-7 rounded object-contain" />}
            {shop.name}
          </h2>
          <ul className="divide-y divide-line">
            {products.map((p) => (
              <li key={p.id}>
                <button disabled={p.soldOut} onClick={() => choose(shop, p)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2 disabled:opacity-60">
                  {p.imageUrl ? (
                    <img src={p.imageUrl} alt="" loading="lazy" className={cx("h-16 w-16 shrink-0 rounded-lg object-cover", p.soldOut && "grayscale")} />
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-2xl text-muted">{ln(p).charAt(0)}</div>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{ln(p)}</span>
                    {p.description && <span className="line-clamp-1 block text-sm text-muted">{p.description}</span>}
                    <span className="mt-0.5 flex flex-wrap items-center gap-1 text-sm">
                      <span className="text-muted">{baht(p.price)}</span>
                      {p.soldOut && <Badge tone="danger">{t("หมด")}</Badge>}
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
        </section>
      ))}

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

      {picking && <ProductOptionsModal product={picking.product} groups={picking.shop.menu.modifierGroups} pending={false} onClose={() => setPicking(null)} onAdd={(sel) => add(picking.shop, sel)} />}

      {cartOpen && (
        <Modal open onClose={() => setCartOpen(false)} title={t("ตะกร้า")}>
          {cartShops.map((sid) => (
            <div key={sid} className="mb-3">
              <div className="font-semibold">{shopName(sid)}</div>
              <ul className="divide-y divide-line">
                {cart
                  .filter((i) => i.shopId === sid)
                  .map((i) => (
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
            </div>
          ))}
          <div className="mt-2 flex justify-between text-lg font-bold">
            <span>{t("รวม")}</span>
            <span>{baht(cartTotal)}</span>
          </div>
          {cartShops.length > 1 && <p className="text-sm text-warn">{t("สั่งจาก {0} ร้าน — แยกจ่ายที่แต่ละร้าน", cartShops.length)}</p>}
          <p className="text-xs text-muted">{t("ราคายังไม่รวมค่าบริการ/VAT (ถ้ามี)")}</p>
          <ErrorText error={submit.error} />
          <Button size="lg" className="mt-3 w-full" loading={submit.isPending} onClick={() => submit.mutate()}>
            {t("ยืนยันสั่งอาหาร")}
          </Button>
        </Modal>
      )}

      {sent && (
        <Modal open onClose={() => setSent(null)} title={t("ส่งออเดอร์แล้ว")}>
          <ul className="space-y-2">
            {sent.map((o) => (
              <li key={o.shopId} className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2">
                <span className="font-medium">
                  {shopName(o.shopId)} · #{o.orderNo}
                </span>
                <span className="text-sm">{o.sentToKitchen ? t("ครัวได้รับแล้ว 🍳") : t("รอร้านยืนยัน")}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-center text-sm text-muted">{t("ชำระเงินที่หน้าร้านแต่ละร้าน แจ้งเลขโต๊ะหรือเลขออเดอร์")}</p>
          <Button className="mt-4 w-full" onClick={() => setSent(null)}>
            {t("สั่งเพิ่ม")}
          </Button>
        </Modal>
      )}
    </div>
  );
}
