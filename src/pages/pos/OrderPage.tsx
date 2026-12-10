import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { toSatang } from "../../../shared/money";
import { api } from "../../lib/api";
import { useCan } from "../../lib/auth";
import { useRealtime } from "../../lib/realtime";
import { useChannels, useFloor, useMenu, useOrder, useSettings, useTodayOrders } from "../../lib/queries";
import { pricingOf } from "../../lib/channel-price";
import { channelUnitPrice } from "../../../shared/pricing";
import { baht, CHANNEL_LABEL, KITCHEN_LABEL } from "../../lib/format";
import type { Order, OrderItem, Product, Settings } from "../../lib/types";
import { Badge, Button, cx, ErrorText, Field, Input, Modal } from "../../components/ui";
import { Receipt, TaxInvoiceDoc } from "../../components/Receipt";
import { printKitchenTickets, usePref } from "../../lib/print";
import { publishDisplay, showThanks } from "../../lib/display";
import { useFeatures } from "../../lib/features";
import { PosHeader } from "./PosHeader";
import { needsOptions, ProductOptionsModal, type ItemSelection } from "./ProductOptionsModal";
import { PayModal } from "./PayModal";
import { MemberModal } from "./MemberModal";
import { ln, lnVariant, t } from "../../lib/i18n";
import { highlights, MenuBadges } from "../../components/MenuBadges";
import { confirmThen } from "../../components/Dialogs";

type Dialog = null | "pay" | "discount" | "void" | "move" | "receipt" | "member" | "coupon" | "split" | "merge" | "taxInvoice" | { voidItem: OrderItem };

export function OrderPage() {
  const { id } = useParams();
  const connected = useRealtime();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const can = useCan();
  const features = useFeatures();
  const { data: order, error } = useOrder(id);
  const { data: menu } = useMenu();
  const { data: settings } = useSettings();
  const { data: channels } = useChannels();
  // delivery bills are priced at the app's prices
  const channel = channels?.find((c) => c.id === order?.channelId);
  const pricing = pricingOf(channel);
  const [category, setCategory] = useState<string | "all">("all");
  const [search, setSearch] = useState("");
  const [picking, setPicking] = useState<Product | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [cartOpen, setCartOpen] = useState(false);
  // service items record who performed them (shown in the staff report)
  const serviceIds = new Set((menu?.products ?? []).filter((p) => p.isService).map((p) => p.id));
  const hasService = !!order?.items.some((i) => serviceIds.has(i.productId) && i.kitchenStatus !== "void");
  const team = useQuery({
    queryKey: ["team"],
    queryFn: () => api.get<{ team: { id: string; name: string }[] }>("/auth/team").then((r) => r.team),
    enabled: hasService,
    staleTime: 5 * 60_000,
  });
  const setServedBy = useMutation({
    mutationFn: (v: { itemId: string; userId: string | null }) => api.post(`/orders/${id}/items/${v.itemId}/staff`, { userId: v.userId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["order", id] }),
  });
  // "ของหมด" mode: tapping a dish flips it sold out / back on sale instead of adding it
  const [soldOutMode, setSoldOutMode] = useState(false);
  const soldOut = useMutation({
    mutationFn: (p: Product) => api.put(`/menu/products/${p.id}/sold-out`, { soldOut: !p.soldOut }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["menu"] }),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["order", id] });
    qc.invalidateQueries({ queryKey: ["floor"] });
    qc.invalidateQueries({ queryKey: ["orders"] });
  };

  const addItem = useMutation({
    mutationFn: (sel: ItemSelection) => api.post(`/orders/${id}/items`, sel),
    onSuccess: () => {
      setPicking(null);
      refresh();
    },
  });
  const updateItem = useMutation({
    mutationFn: ({ itemId, qty }: { itemId: string; qty: number }) => api.patch(`/orders/${id}/items/${itemId}`, { qty }),
    onSuccess: refresh,
  });
  const [printKitchen] = usePref("printKitchen");
  const [autoPrintReceipt] = usePref("autoPrintReceipt");
  const send = useMutation({
    mutationFn: async () => {
      // the items being sent, captured before the server marks them as sent
      const fresh = order?.items.filter((i) => i.kitchenStatus === "new") ?? [];
      await api.post(`/orders/${id}/send`);
      return fresh;
    },
    onSuccess: (fresh) => {
      refresh();
      if (printKitchen && order && fresh.length) printKitchenTickets(order.orderNo, whereLabel(order), fresh);
    },
  });

  // customer-facing screen follows the bill while it is open, then says thank you
  useEffect(() => {
    if (!order) return;
    if (order.status === "paid") {
      showThanks(order.payments[0]?.change ?? null);
      return;
    }
    // while paying, the payment dialog owns the screen (PromptPay QR)
    if (order.status !== "open" || dialog === "pay") return;
    const items = order.items.filter((i) => i.kitchenStatus !== "void");
    publishDisplay({
      mode: "cart",
      orderNo: order.orderNo,
      items: items.map((i) => ({ name: i.name + (i.variantName ? ` (${i.variantName})` : ""), nameEn: i.nameEn ? i.nameEn + (i.variantNameEn ? ` (${i.variantNameEn})` : "") : null, qty: i.qty, lineTotal: i.lineTotal })),
      subtotal: order.subtotal,
      discount: order.discount + (order.promoDiscount ?? 0) + (order.stampDiscount ?? 0) + (order.loyaltyDiscount ?? 0),
      total: order.total,
      promptpay: null,
      change: null,
    });
  }, [order, dialog]);

  // print the receipt as soon as the payment is done, if this device is set to
  const printed = useRef(false);
  useEffect(() => {
    if (dialog === "receipt" && order?.status === "paid" && autoPrintReceipt && !printed.current) {
      printed.current = true;
      setTimeout(() => window.print(), 300);
    }
  }, [dialog, order?.status, autoPrintReceipt]);

  const products = useMemo(() => {
    const q = search.trim().toLowerCase();
    const active = (menu?.products ?? []).filter((p) => p.active);
    if (!q && category === "hot") return highlights(active);
    // menu order: category by category, and services (delivery fee, box…) after the food
    const catOrder = new Map((menu?.categories ?? []).map((c, i) => [c.id, i]));
    const rank = (p: (typeof active)[number]) => (p.isService ? 1000 : 0) + (catOrder.get(p.categoryId ?? "") ?? 999);
    return active
      .filter((p) => (q ? p.name.toLowerCase().includes(q) || !!p.nameEn?.toLowerCase().includes(q) || p.sku?.toLowerCase() === q : category === "all" || p.categoryId === category))
      .map((p, i) => ({ p, i }))
      .sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i)
      .map(({ p }) => p);
  }, [menu, category, search]);

  if (error) return <div className="p-10 text-center">{error.message}</div>;
  if (!order || !menu || !settings) return <div className="p-10 text-center text-muted">{t("กำลังโหลด…")}</div>;

  const isOpen = order.status === "open";
  const activeItems = order.items.filter((i) => i.kitchenStatus !== "void");
  const newCount = order.items.filter((i) => i.kitchenStatus === "new").length;

  const pick = (p: Product) => {
    if (!isOpen) return;
    if (needsOptions(p)) setPicking(p);
    else addItem.mutate({ productId: p.id, variantId: null, modifierIds: [], qty: 1, note: null });
  };

  const cart = (
    <div className="flex h-full flex-col">
      <div className="border-b border-line p-3">
        <div className="flex items-center justify-between">
          <div className="text-lg font-semibold">
            #{order.orderNo} {order.tableName ? t("· โต๊ะ {0}", order.tableName) : ""}
          </div>
          <OrderStatusBadge order={order} />
        </div>
        <div className="text-sm text-muted">
          {order.channel?.name ?? CHANNEL_LABEL[order.channelType]}
          {order.customerName && ` · ${order.customerName}`}
          {order.externalRef && ` · ${order.externalRef}`}
        </div>
        {order.customer && (
          <button onClick={() => isOpen && setDialog("member")} className="mt-1 text-left text-sm">
            <Badge tone="brand">{t("สมาชิก")}</Badge> {order.customer.name ?? order.customer.phone} · {t("{0} แต้ม", order.customer.points)}
            {!!order.pointsRedeemed && <span className="text-muted"> {t("(ใช้ {0} · หักตอนชำระเงิน)", order.pointsRedeemed)}</span>}
          </button>
        )}
      </div>

      <ul className="min-h-0 flex-1 divide-y divide-line overflow-auto">
        {order.items.map((i) => (
          <li key={i.id} className={cx("p-3", i.kitchenStatus === "void" && "opacity-50 line-through")}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium">
                  {ln(i)}
                  {lnVariant(i) && <span className="text-muted"> ({lnVariant(i)})</span>}
                </div>
                {i.modifiers.length > 0 && <div className="text-sm text-muted">+ {i.modifiers.map((m) => ln(m)).join(", ")}</div>}
                {i.note && <div className="text-sm text-warn">“{i.note}”</div>}
                <div className="mt-1">
                  <Badge tone={i.kitchenStatus === "new" ? "warn" : i.kitchenStatus === "ready" ? "ok" : "neutral"}>{KITCHEN_LABEL[i.kitchenStatus]}</Badge>{" "}
                  {i.source === "qr" && <Badge tone="brand">QR</Badge>}
                </div>
                {serviceIds.has(i.productId) && i.kitchenStatus !== "void" && (
                  <label className="mt-1 flex items-center gap-1 text-sm">
                    <span className="text-muted">👤 {t("ผู้ให้บริการ")}</span>
                    <select
                      className="h-8 max-w-[10rem] rounded-lg border border-line bg-surface px-2"
                      value={i.servedBy ?? ""}
                      onChange={(e) => setServedBy.mutate({ itemId: i.id, userId: e.target.value || null })}
                    >
                      <option value="">{t("— เลือก —")}</option>
                      {team.data?.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <div className="shrink-0 text-right">
                <div className="tabular-nums">{baht(i.lineTotal)}</div>
                {isOpen && i.kitchenStatus === "new" && (
                  <div className="mt-1 flex items-center gap-1">
                    <QtyBtn label={t("ลด")} onClick={() => updateItem.mutate({ itemId: i.id, qty: i.qty - 1 })}>−</QtyBtn>
                    <span className="w-6 text-center tabular-nums">{i.qty}</span>
                    <QtyBtn label={t("เพิ่ม")} onClick={() => updateItem.mutate({ itemId: i.id, qty: i.qty + 1 })}>+</QtyBtn>
                  </div>
                )}
                {i.kitchenStatus !== "new" && <div className="text-sm text-muted">x{i.qty}</div>}
                {isOpen && i.kitchenStatus !== "new" && i.kitchenStatus !== "void" && (
                  <button className="mt-1 text-xs text-danger underline" onClick={() => setDialog({ voidItem: i })}>
                    {t("ยกเลิกรายการ")}
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
        {order.items.length === 0 && <li className="p-6 text-center text-muted">{t("แตะเมนูเพื่อเพิ่มรายการ")}</li>}
      </ul>

      <div className="space-y-1 border-t border-line p-3 text-sm">
        <Row l={t("รวม")} r={baht(order.subtotal)} />
        {order.promotions?.map((p) => (
          <div key={p.id} className="flex justify-between text-ok">
            <span>🎁 {p.name}</span>
            <span className="tabular-nums">-{baht(p.amount)}</span>
          </div>
        ))}
        {order.discount > 0 && <Row l={t("ส่วนลด")} r={`-${baht(order.discount)}`} />}
        {!!order.stampDiscount && (
          <div className="flex justify-between text-ok">
            <span>🎁 {settings.stampRewardName || t("ของฟรีจากบัตรสะสม")}</span>
            <span className="tabular-nums">-{baht(order.stampDiscount)}</span>
          </div>
        )}
        {!!order.loyaltyDiscount && <Row l={t("ใช้แต้ม {0} แต้ม", order.pointsRedeemed)} r={`-${baht(order.loyaltyDiscount)}`} />}
        {order.serviceCharge > 0 && <Row l="Service charge" r={baht(order.serviceCharge)} />}
        {settings.vatMode === "excluded" && <Row l="VAT" r={baht(order.vat)} />}
        <div className="flex justify-between pt-1 text-xl font-bold">
          <span>{t("ยอดสุทธิ")}</span>
          <span className="tabular-nums">{baht(order.total)}</span>
        </div>
      </div>

      {isOpen ? (
        <div className="grid grid-cols-2 gap-2 border-t border-line p-3">
          <Button
            variant={can("order.pay") ? "secondary" : "primary"}
            size="lg"
            className={cx("h-16 whitespace-nowrap text-lg sm:text-xl", !can("order.pay") && "col-span-2")}
            disabled={!newCount}
            loading={send.isPending}
            onClick={() => send.mutate()}
          >
            🍳 {t("ส่งครัว")}{newCount ? ` (${newCount})` : ""}
          </Button>
          {can("order.pay") && (
            <Button size="lg" className="h-16 whitespace-nowrap text-lg sm:text-xl" disabled={!activeItems.length} onClick={() => setDialog("pay")}>
              💰 {t("ชำระเงิน")}
            </Button>
          )}
          {!can("order.pay") && newCount === 0 && activeItems.length > 0 && (
            <p className="col-span-2 rounded-lg bg-ok/10 p-2 text-center text-sm text-ok">✓ {t("ส่งครัวครบแล้ว — ลูกค้าจะชำระเงินที่แคชเชียร์")}</p>
          )}
          <div className="col-span-2 grid grid-cols-3 gap-2 [&>button]:h-11 [&>button]:border [&>button]:border-line [&>button]:text-sm">
            <Button variant="ghost" size="sm" onClick={() => setDialog("member")}>
              {t("สมาชิก")}
            </Button>
            {features.has("promotions") && (
              <Button variant="ghost" size="sm" onClick={() => setDialog("coupon")}>
                {order.couponCode ? t("คูปอง {0}", order.couponCode) : t("คูปอง")}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setDialog("discount")}>
              {t("ส่วนลด")}
            </Button>
            {order.channelType === "dine_in" && (
              <Button variant="ghost" size="sm" onClick={() => setDialog("move")}>
                {t("ย้ายโต๊ะ")}
              </Button>
            )}
            {activeItems.reduce((s, i) => s + i.qty, 0) > 1 && (
              <Button variant="ghost" size="sm" onClick={() => setDialog("split")}>
                {t("แยกบิล")}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setDialog("merge")}>
              {t("รวมบิล")}
            </Button>
            <Button variant="ghost" size="sm" className="text-danger" onClick={() => setDialog("void")}>
              {t("ยกเลิกบิล")}
            </Button>
          </div>
          <ErrorText error={send.error ?? updateItem.error ?? addItem.error} />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 border-t border-line p-3">
          {order.status === "paid" && (
            <Button variant="secondary" onClick={() => setDialog("receipt")}>
              {t("พิมพ์ใบเสร็จ")}
            </Button>
          )}
          <Button onClick={() => navigate("/pos")}>{t("กลับหน้าโต๊ะ")}</Button>
          {order.status === "paid" && settings.vatMode !== "none" && features.has("tax_invoice") && (
            <Button variant="ghost" className="col-span-2" onClick={() => setDialog("taxInvoice")}>
              {order.taxInvoice ? t("ใบกำกับภาษีเต็มรูป {0}", order.taxInvoice.invoiceNo) : t("ขอใบกำกับภาษีเต็มรูป")}
            </Button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-full flex-col">
      <PosHeader connected={connected}>
        <Link to="/pos" className="flex h-11 shrink-0 items-center whitespace-nowrap rounded-xl border border-line px-3 font-semibold hover:bg-surface-2">
          {t("← โต๊ะ")}
        </Link>
        {/* phones get the search box under the header instead */}
        <div className="hidden min-w-0 max-w-xs flex-1 sm:block">
          <Input type="search" placeholder={t("🔍 ค้นหาเมนู")} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <span className="hidden shrink-0 sm:block">
          <Button variant={soldOutMode ? "danger" : "ghost"} size="sm" className="whitespace-nowrap" onClick={() => setSoldOutMode(!soldOutMode)} title={t("แตะเมนูเพื่อสลับ หมด / มีขาย")}>
            {soldOutMode ? t("✓ เสร็จ") : t("ของหมด")}
          </Button>
        </span>
      </PosHeader>

      <div className="flex min-h-0 flex-1">
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="border-b border-line px-3 pt-3 sm:hidden">
            <Input type="search" placeholder={t("🔍 ค้นหาเมนู")} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="flex gap-2 overflow-x-auto border-b border-line p-3">
            <CatTab active={category === "all"} onClick={() => setCategory("all")}>
              {t("ทั้งหมด")}
            </CatTab>
            {highlights(menu.products.filter((p) => p.active)).length > 0 && (
              <CatTab active={category === "hot"} onClick={() => setCategory("hot")}>
                {t("⭐ เมนูเด่น")}
              </CatTab>
            )}
            {menu.categories.filter((c) => c.active).map((c) => (
              <CatTab key={c.id} active={category === c.id} onClick={() => setCategory(c.id)}>
                {ln(c)}
              </CatTab>
            ))}
          </div>
          <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2 overflow-auto p-3 pb-24 sm:gap-3 lg:pb-3">
            {products.map((p) => (
              <button
                key={p.id}
                disabled={soldOutMode ? soldOut.isPending : !isOpen || addItem.isPending || p.soldOut}
                onClick={() => (soldOutMode ? soldOut.mutate(p) : pick(p))}
                className={cx(
                  "relative flex flex-col overflow-hidden rounded-xl border bg-surface text-left transition hover:border-brand disabled:opacity-60",
                  soldOutMode ? "border-dashed border-danger" : "border-line",
                  p.soldOut && "grayscale",
                )}
              >
                {p.imageUrl ? (
                  <>
                    <MenuBadges p={p} />
                    <img src={p.imageUrl} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                    <div className="p-2">
                      <div className="line-clamp-2 font-medium leading-tight">{ln(p)}</div>
                      <div className="text-sm text-muted tabular-nums">{baht(channelUnitPrice(pricing, p.id, p.price))}</div>
                    </div>
                  </>
                ) : (
                  // no photo: a compact card with a big name, so more dishes fit on the screen
                  <div className="flex min-h-24 flex-1 flex-col justify-between gap-1 p-3">
                    <div>
                      <MenuBadges p={p} inline />
                      <div className="line-clamp-2 text-base font-semibold leading-snug">{ln(p)}</div>
                    </div>
                    <div className="font-medium text-brand tabular-nums">{baht(channelUnitPrice(pricing, p.id, p.price))}</div>
                  </div>
                )}
              </button>
            ))}
          </div>
        </section>

        <aside className="hidden w-96 shrink-0 border-l border-line bg-surface lg:block">{cart}</aside>
      </div>

      {/* Mobile: cart as a bottom sheet */}
      <button
        onClick={() => setCartOpen(true)}
        className="fixed inset-x-3 bottom-3 flex h-14 items-center justify-between rounded-xl bg-brand px-5 font-semibold text-brand-fg shadow-lg lg:hidden"
      >
        <span>{t("ดูรายการ (")}{activeItems.reduce((s, i) => s + i.qty, 0)})</span>
        <span className="tabular-nums">{baht(order.total)}</span>
      </button>
      {cartOpen && (
        <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setCartOpen(false)}>
          <div className="absolute inset-x-0 bottom-0 top-16 rounded-t-2xl bg-surface" onClick={(e) => e.stopPropagation()}>
            {cart}
          </div>
        </div>
      )}

      {picking && (
        <ProductOptionsModal product={picking} groups={menu.modifierGroups} pricing={pricing} pending={addItem.isPending} onClose={() => setPicking(null)} onAdd={(s) => addItem.mutate(s)} />
      )}
      {dialog === "pay" && (
        <PayModal
          order={order}
          settings={settings}
          onClose={() => setDialog(null)}
          onPay={(p) => api.post(`/orders/${order.id}/pay`, p)}
          onPaid={() => {
            refresh();
            qc.invalidateQueries({ queryKey: ["shift"] });
            setCartOpen(false);
            setDialog("receipt");
          }}
        />
      )}
      {dialog === "receipt" && order.status === "paid" && (
        <Modal open onClose={() => navigate("/pos")} title={t("ชำระแล้ว · {0}", order.receiptNo)}>
          {!!order.payments[0]?.change && <div className="mb-3 rounded-lg bg-ok/10 p-3 text-center text-2xl font-bold">{t("ทอน")}{" "}{baht(order.payments[0].change)}</div>}
          <div className="max-h-[50vh] overflow-auto rounded-lg border border-line">
            <Receipt order={order} settings={settings} />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => window.print()}>
              {t("พิมพ์")}
            </Button>
            <Button onClick={() => navigate("/pos")}>{t("เสร็จสิ้น")}</Button>
            {settings.vatMode !== "none" && features.has("tax_invoice") && (
              <Button variant="ghost" className="col-span-2" onClick={() => setDialog("taxInvoice")}>
                {t("ขอใบกำกับภาษีเต็มรูป")}
              </Button>
            )}
          </div>
        </Modal>
      )}
      {dialog === "taxInvoice" && order.status === "paid" && <TaxInvoiceModal order={order} settings={settings} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === "coupon" && <CouponModal order={order} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === "split" && (
        <SplitModal
          order={order}
          onClose={() => setDialog(null)}
          onDone={(newId) => {
            refresh();
            setDialog(null);
            navigate(`/pos/order/${newId}`);
          }}
        />
      )}
      {dialog === "merge" && <MergeModal order={order} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === "discount" && <DiscountModal order={order} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === "member" && <MemberModal order={order} settings={settings} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === "move" && <MoveTableModal order={order} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === "void" && (
        <ReasonModal
          title={t("ยกเลิกทั้งบิล")}
          path={`/orders/${order.id}/void`}
          onClose={() => setDialog(null)}
          onDone={() => {
            refresh();
            navigate("/pos");
          }}
        />
      )}
      {dialog && typeof dialog === "object" && (
        <ReasonModal
          title={t("ยกเลิก “{0}”", ln(dialog.voidItem))}
          path={`/orders/${order.id}/items/${dialog.voidItem.id}/void`}
          onClose={() => setDialog(null)}
          onDone={() => {
            refresh();
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}

function OrderStatusBadge({ order }: { order: Order }) {
  if (order.status === "paid") return <Badge tone="ok">{t("ชำระแล้ว")}</Badge>;
  if (order.status === "void") return <Badge tone="danger">{t("ยกเลิก")}</Badge>;
  return <Badge tone="brand">{t("เปิดอยู่")}</Badge>;
}

function Row({ l, r }: { l: string; r: string }) {
  return (
    <div className="flex justify-between text-muted">
      <span>{l}</span>
      <span className="tabular-nums">{r}</span>
    </div>
  );
}

function QtyBtn({ onClick, label, children }: { onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-label={label} className="h-8 w-8 rounded-lg border border-line text-lg leading-none hover:border-brand">
      {children}
    </button>
  );
}

function CatTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cx("h-10 shrink-0 rounded-full px-4", active ? "bg-brand text-brand-fg" : "border border-line bg-surface")}>
      {children}
    </button>
  );
}

function DiscountModal({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<"amount" | "percent">("amount");
  const [value, setValue] = useState(order.discount ? String(order.discount / 100) : "");
  const amount = mode === "amount" ? toSatang(Number(value || 0)) : Math.round((order.subtotal * Number(value || 0)) / 100);
  const m = useMutation({
    mutationFn: () => api.post(`/orders/${order.id}/discount`, { amount }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={t("ส่วนลดท้ายบิล")}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {(["amount", "percent"] as const).map((k) => (
            <button key={k} onClick={() => setMode(k)} className={cx("h-10 rounded-lg border", mode === k ? "border-brand bg-brand text-brand-fg" : "border-line")}>
              {k === "amount" ? t("บาท") : "%"}
            </button>
          ))}
        </div>
        <Field label={mode === "amount" ? t("จำนวนเงิน (บาท)") : t("เปอร์เซ็นต์")}>
          <Input type="number" min={0} max={mode === "percent" ? 100 : undefined} step="0.01" autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        <p className="text-sm text-muted">{t("ส่วนลด")}{" "}{baht(Math.min(amount, order.subtotal))}</p>
        <ErrorText error={m.error} />
        <Button className="w-full" loading={m.isPending} onClick={() => m.mutate()}>
          {t("บันทึก")}
        </Button>
      </div>
    </Modal>
  );
}

function MoveTableModal({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: () => void }) {
  const { data: floor } = useFloor();
  const m = useMutation({
    mutationFn: (tableId: string) => api.post(`/orders/${order.id}/table`, { tableId }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  const free = floor?.tables.filter((it) => it.active && !it.openOrder) ?? [];
  return (
    <Modal open onClose={onClose} title={t("ย้ายไปโต๊ะ")}>
      <div className="grid grid-cols-4 gap-2">
        {free.map((it) => (
          <Button key={it.id} variant="secondary" size="lg" onClick={() => m.mutate(it.id)} disabled={m.isPending}>
            {it.name}
          </Button>
        ))}
      </div>
      {free.length === 0 && <p className="text-muted">{t("ไม่มีโต๊ะว่าง")}</p>}
      <ErrorText error={m.error} />
    </Modal>
  );
}

/** Where the order goes, as printed on a kitchen ticket. */
function whereLabel(order: Order) {
  if (order.tableName) return t("โต๊ะ {0}", order.tableName);
  return [order.channel?.name ?? CHANNEL_LABEL[order.channelType], order.customerName, order.externalRef].filter(Boolean).join(" · ");
}

function CouponModal({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: () => void }) {
  const [code, setCode] = useState(order.couponCode ?? "");
  const m = useMutation({
    mutationFn: (value: string | null) => api.post(`/orders/${order.id}/coupon`, { code: value }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={t("ใช้คูปอง")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate(code.trim() || null);
        }}
      >
        <Field label={t("โค้ดคูปอง")}>
          <Input autoFocus value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={30} placeholder="WELCOME10" className="uppercase" />
        </Field>
        <ErrorText error={m.error} />
        <div className="grid grid-cols-2 gap-2">
          {order.couponCode ? (
            <Button type="button" variant="ghost" className="text-danger" loading={m.isPending} onClick={() => m.mutate(null)}>
              {t("เอาคูปองออก")}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" loading={m.isPending} disabled={!code.trim()}>
            {t("ใช้คูปอง")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Moves chosen items (or part of a line) to a new bill, e.g. friends paying separately. */
function SplitModal({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: (newId: string) => void }) {
  const items = order.items.filter((i) => i.kitchenStatus !== "void");
  const [pick, setPick] = useState<Record<string, number>>({});
  const moved = items.reduce((s, i) => s + (pick[i.id] ?? 0) * i.unitPrice, 0);
  const m = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>(`/orders/${order.id}/split`, {
        items: Object.entries(pick)
          .filter(([, qty]) => qty > 0)
          .map(([itemId, qty]) => ({ itemId, qty })),
      }),
    onSuccess: (r) => onDone(r.id),
  });
  const setQty = (id: string, qty: number, max: number) => setPick((p) => ({ ...p, [id]: Math.max(0, Math.min(max, qty)) }));
  return (
    <Modal open onClose={onClose} title={t("แยกบิล — เลือกรายการที่จะย้ายไปบิลใหม่")}>
      <ul className="max-h-[50vh] divide-y divide-line overflow-auto">
        {items.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="font-medium">
                {ln(i)}
                {lnVariant(i) && <span className="text-muted"> ({lnVariant(i)})</span>}
              </div>
              <div className="text-sm text-muted">
                {baht(i.unitPrice)} × {i.qty}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <QtyBtn label={t("ลด")} onClick={() => setQty(i.id, (pick[i.id] ?? 0) - 1, i.qty)}>
                −
              </QtyBtn>
              <span className="w-10 text-center tabular-nums">
                {pick[i.id] ?? 0}/{i.qty}
              </span>
              <QtyBtn label={t("เพิ่ม")} onClick={() => setQty(i.id, (pick[i.id] ?? 0) + 1, i.qty)}>
                +
              </QtyBtn>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">{t("ย้ายไปบิลใหม่ประมาณ {0} (ก่อนส่วนลด/ภาษี)", baht(moved))}</p>
      <ErrorText error={m.error} />
      <Button className="mt-3 w-full" size="lg" loading={m.isPending} disabled={!moved} onClick={() => m.mutate()}>
        {t("สร้างบิลใหม่")}
      </Button>
    </Modal>
  );
}

/** Pulls another open bill (e.g. the table that was joined) into this one. */
function MergeModal({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: () => void }) {
  const { data: open } = useTodayOrders("open");
  const { data: floor } = useFloor();
  const others = (open ?? []).filter((o) => o.id !== order.id && o.status === "open");
  const m = useMutation({
    mutationFn: (fromId: string) => api.post(`/orders/${order.id}/merge`, { orderId: fromId }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  const tableName = (id: string | null) => floor?.tables.find((x) => x.id === id)?.name;
  return (
    <Modal open onClose={onClose} title={t("รวมบิลอื่นเข้ามาในบิลนี้")}>
      <ul className="space-y-2">
        {others.map((o) => (
          <li key={o.id}>
            <button
              disabled={m.isPending}
              onClick={() => confirmThen(t("ย้ายทุกรายการของบิล #{0} มารวมที่บิลนี้?", o.orderNo), () => m.mutate(o.id))}
              className="flex w-full items-center justify-between rounded-lg border border-line p-3 text-left hover:border-brand"
            >
              <span>
                <span className="font-semibold">#{o.orderNo}</span> {tableName(o.tableId) ? t("โต๊ะ {0}", tableName(o.tableId)) : CHANNEL_LABEL[o.channelType]}
                {o.customerName && ` · ${o.customerName}`}
              </span>
              <span className="tabular-nums">{baht(o.total)}</span>
            </button>
          </li>
        ))}
      </ul>
      {others.length === 0 && <p className="text-muted">{t("ไม่มีบิลอื่นที่เปิดอยู่")}</p>}
      <ErrorText error={m.error} />
    </Modal>
  );
}

/** Collects the buyer's details, then shows the full tax invoice ready to print. */
function TaxInvoiceModal({ order, settings, onClose, onDone }: { order: Order; settings: Settings; onClose: () => void; onDone: () => void }) {
  const inv = order.taxInvoice;
  const [editing, setEditing] = useState(!inv);
  const [f, setF] = useState({
    buyerName: inv?.buyerName ?? "",
    buyerTaxId: inv?.buyerTaxId ?? "",
    headOffice: !inv || inv.buyerBranch === "00000",
    buyerBranch: inv && inv.buyerBranch !== "00000" ? inv.buyerBranch : "",
    buyerAddress: inv?.buyerAddress ?? "",
  });
  const m = useMutation({
    mutationFn: () =>
      api.post(`/orders/${order.id}/tax-invoice`, {
        buyerName: f.buyerName,
        buyerTaxId: f.buyerTaxId,
        buyerBranch: f.headOffice ? "00000" : f.buyerBranch.padStart(5, "0"),
        buyerAddress: f.buyerAddress,
      }),
    onSuccess: () => {
      onDone();
      setEditing(false);
    },
  });
  const taxIdOk = f.buyerTaxId.replace(/\D/g, "").length === 13;

  if (!editing && inv) {
    return (
      <Modal open onClose={onClose} title={t("ใบกำกับภาษีเต็มรูป {0}", inv.invoiceNo)}>
        <div className="max-h-[55vh] overflow-auto rounded-lg border border-line">
          <TaxInvoiceDoc order={order} settings={settings} />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => setEditing(true)}>
            {t("แก้ข้อมูลผู้ซื้อ")}
          </Button>
          <Button onClick={() => window.print()}>{t("พิมพ์")}</Button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal open onClose={onClose} title={t("ใบกำกับภาษีเต็มรูป — ข้อมูลผู้ซื้อ")}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label={t("ชื่อบริษัท / ชื่อผู้ซื้อ")}>
          <Input required autoFocus value={f.buyerName} onChange={(e) => setF({ ...f, buyerName: e.target.value })} maxLength={200} />
        </Field>
        <Field label={t("เลขประจำตัวผู้เสียภาษี (13 หลัก)")} hint={f.buyerTaxId && !taxIdOk ? <span className="text-danger">{t("ต้องมี 13 หลัก")}</span> : undefined}>
          <Input required inputMode="numeric" value={f.buyerTaxId} onChange={(e) => setF({ ...f, buyerTaxId: e.target.value })} maxLength={17} />
        </Field>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2">
            <input type="radio" className="accent-brand" checked={f.headOffice} onChange={() => setF({ ...f, headOffice: true })} />
            {t("สำนักงานใหญ่")}
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" className="accent-brand" checked={!f.headOffice} onChange={() => setF({ ...f, headOffice: false })} />
            {t("สาขาที่")}
          </label>
          {!f.headOffice && (
            <Input className="w-28" inputMode="numeric" required placeholder="00001" value={f.buyerBranch} onChange={(e) => setF({ ...f, buyerBranch: e.target.value.replace(/\D/g, "").slice(0, 5) })} />
          )}
        </div>
        <Field label={t("ที่อยู่")}>
          <textarea
            required
            rows={3}
            maxLength={500}
            value={f.buyerAddress}
            onChange={(e) => setF({ ...f, buyerAddress: e.target.value })}
            className="w-full rounded-lg border border-line bg-surface px-3 py-2"
          />
        </Field>
        <ErrorText error={m.error} />
        <Button type="submit" className="w-full" loading={m.isPending} disabled={!taxIdOk}>
          {inv ? t("บันทึก") : t("ออกใบกำกับภาษี")}
        </Button>
      </form>
    </Modal>
  );
}

function ReasonModal({ title, path, onClose, onDone }: { title: string; path: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const m = useMutation({ mutationFn: () => api.post(path, { reason }), onSuccess: onDone });
  return (
    <Modal open onClose={onClose} title={title}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label={t("เหตุผล")}>
          <Input required autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder={t("เช่น ลูกค้าเปลี่ยนใจ, สั่งผิด")} />
        </Field>
        <ErrorText error={m.error} />
        <Button type="submit" variant="danger" className="w-full" loading={m.isPending}>
          {t("ยืนยันยกเลิก")}
        </Button>
      </form>
    </Modal>
  );
}
