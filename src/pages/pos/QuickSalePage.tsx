import { useEffect, useMemo, useRef, useState } from "react";
import { printKitchenTickets, usePref } from "../../lib/print";
import { publishDisplay, showThanks, type DisplayState } from "../../lib/display";
import { useFeatures } from "../../lib/features";
import { Link } from "react-router";
import { channelUnitPrice, computeTotals, lineTotal, type ChannelPricing } from "../../../shared/pricing";
import { pricingOf } from "../../lib/channel-price";
import { applyPromotions } from "../../../shared/promotions";
import { newClaimToken } from "../../../shared/line-bot";
import type { Sale, SaleItem } from "../../../shared/sale";
import { bkkDateKey } from "../../../shared/time";
import { useCan } from "../../lib/auth";
import { useOnline } from "../../lib/online";
import { enqueue, receiptNoFor, syncNow, useOutbox } from "../../lib/outbox";
import { useChannels, useCurrentShift, useFloor, useMenu, useSettings } from "../../lib/queries";
import { useRealtime } from "../../lib/realtime";
import { TENANT_SLUG } from "../../lib/tenant";
import { baht } from "../../lib/format";
import type { Channel, Menu, Order, Product } from "../../lib/types";
import { Button, cx, Input, Modal, Select } from "../../components/ui";
import { Receipt } from "../../components/Receipt";
import { toSatang } from "../../../shared/money";
import { PosHeader } from "./PosHeader";
import { PayModal, type PayInput } from "./PayModal";
import { needsOptions, ProductOptionsModal, type ItemSelection } from "./ProductOptionsModal";
import { ln, lnVariant, t } from "../../lib/i18n";
import { MenuBadges } from "../../components/MenuBadges";

type CartItem = SaleItem & { key: string };

/** Short per-device, per-day call number (Q001…). Not a receipt number — that comes from the server. */
function nextQuickNo() {
  const key = `pos-qno-${TENANT_SLUG}-${bkkDateKey(Date.now())}`;
  let n = 1;
  try {
    n = Number(localStorage.getItem(key) ?? 0) + 1;
    localStorage.setItem(key, String(n));
  } catch {
    n = Math.floor(Math.random() * 900) + 100;
  }
  return `Q${String(n).padStart(3, "0")}`;
}

function buildItem(menu: Menu, sel: ItemSelection, pricing: ChannelPricing | null, key: string = crypto.randomUUID()): CartItem {
  const p = menu.products.find((x) => x.id === sel.productId)!;
  const v = p.variants.find((x) => x.id === sel.variantId) ?? null;
  const mods = menu.modifierGroups.flatMap((g) => g.modifiers).filter((m) => sel.modifierIds.includes(m.id));
  const price = lineTotal(p.price, v?.priceDelta ?? 0, mods.map((m) => m.priceDelta), sel.qty, { pricing, productId: p.id });
  return {
    key,
    productId: p.id,
    variantId: v?.id ?? null,
    name: p.name,
    variantName: v?.name ?? null,
    nameEn: p.nameEn ?? null,
    variantNameEn: v?.nameEn ?? null,
    modifiers: mods.map((m) => ({ id: m.id, name: m.name, nameEn: m.nameEn ?? null, priceDelta: m.priceDelta })),
    unitPrice: price.unitPrice,
    qty: sel.qty,
    lineTotal: price.lineTotal,
    note: sel.note,
    station: menu.categories.find((c) => c.id === p.categoryId)?.station ?? "kitchen",
  };
}

export function QuickSalePage() {
  const connected = useRealtime();
  const online = useOnline();
  const can = useCan();
  const features = useFeatures();
  const { data: menu } = useMenu();
  const { data: settings } = useSettings();
  const { data: channels } = useChannels();
  const { data: floor } = useFloor();
  const { data: shift } = useCurrentShift();
  useOutbox(); // re-render when a queued sale gets its receipt number

  const [cart, setCart] = useState<CartItem[]>([]);
  const [category, setCategory] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [channelId, setChannelId] = useState<string | null>(null);
  const [tableId, setTableId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [externalRef, setExternalRef] = useState("");
  const [discount, setDiscount] = useState(0);
  const [couponCode, setCouponCode] = useState("");
  const [memberPhone, setMemberPhone] = useState("");
  const [picking, setPicking] = useState<Product | null>(null);
  const [paying, setPaying] = useState(false);
  const [done, setDone] = useState<Sale | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [printKitchen] = usePref("printKitchen");
  const [autoPrintReceipt] = usePref("autoPrintReceipt");

  // customer-facing screen follows the cart (the totals are worked out further down each render)
  const displayRef = useRef<DisplayState | null>(null);
  useEffect(() => {
    // while paying, the payment dialog owns the screen (PromptPay QR)
    if (!done && !paying && displayRef.current) publishDisplay(displayRef.current);
  });

  // this device's print settings: kitchen tickets, then the receipt
  const doneId = done?.id;
  useEffect(() => {
    if (!done) return;
    showThanks(done.payment.change);
    if (printKitchen) {
      const where = done.tableId ? t("โต๊ะ {0}", floor?.tables.find((x) => x.id === done.tableId)?.name ?? "") : (done.customerName ?? t("ขายด่วน"));
      printKitchenTickets(done.orderNo, where, done.items.map((i, n) => ({ ...i, id: String(n) })));
    }
    if (autoPrintReceipt) setTimeout(() => window.print(), 400);
    // only once per finished sale
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneId]);

  const activeChannels = channels?.filter((c) => c.active) ?? [];
  const channel = activeChannels.find((c) => c.id === channelId) ?? activeChannels.find((c) => c.type === "takeaway") ?? activeChannels[0];
  const products = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (menu?.products ?? []).filter((p) => p.active && (q ? p.name.toLowerCase().includes(q) || !!p.nameEn?.toLowerCase().includes(q) : category === "all" || p.categoryId === category));
  }, [menu, category, search]);

  // delivery apps have their own prices; switching channel re-prices what's already in the cart
  const pricing = pricingOf(channel);
  const switchChannel = (c: Channel) => {
    setChannelId(c.id);
    if (menu) setCart((items) => items.map((i) => buildItem(menu, { productId: i.productId, variantId: i.variantId, modifierIds: i.modifiers.map((m) => m.id), qty: i.qty, note: i.note }, pricingOf(c), i.key)));
  };

  if (!menu || !settings || !channel) {
    return <div className="p-10 text-center text-muted">{online ? t("กำลังโหลด…") : t("ยังไม่มีข้อมูลเมนูในเครื่อง — ต้องเปิดหน้านี้ตอนออนไลน์อย่างน้อยหนึ่งครั้ง")}</div>;
  }

  // same promotion engine as the server, on the menu's cached promotions (works offline)
  const promo = applyPromotions(
    menu.promotions ?? [],
    cart.map((i) => ({ productId: i.productId, categoryId: menu.products.find((p) => p.id === i.productId)?.categoryId ?? null, unitPrice: i.unitPrice, qty: i.qty })),
    { now: Date.now(), couponCode },
  );
  const subtotal = cart.reduce((s, i) => s + i.lineTotal, 0);
  const staffDiscount = Math.min(discount, subtotal - promo.total);
  const totals = computeTotals({
    lineTotals: cart.map((i) => i.lineTotal),
    discount: promo.total + staffDiscount,
    channelType: channel.type,
    vatMode: settings.vatMode,
    vatRate: settings.vatRate,
    serviceChargeRate: settings.serviceChargeRate,
    gpRate: channel.gpRate,
  });
  const needShift = online && !shift;
  displayRef.current = {
    mode: "cart",
    orderNo: null,
    items: cart.map((i) => ({ name: i.name + (i.variantName ? ` (${i.variantName})` : ""), nameEn: i.nameEn ? i.nameEn + (i.variantNameEn ? ` (${i.variantNameEn})` : "") : null, qty: i.qty, lineTotal: i.lineTotal })),
    subtotal,
    discount: promo.total + staffDiscount,
    total: totals.total,
    promptpay: null,
    change: null,
  };

  const add = (sel: ItemSelection) => {
    setCart((c) => [...c, buildItem(menu, sel, pricing)]);
    setPicking(null);
  };
  const pick = (p: Product) => (needsOptions(p) ? setPicking(p) : add({ productId: p.id, variantId: null, modifierIds: [], qty: 1, note: null }));
  const setQty = (key: string, qty: number) =>
    setCart((c) => (qty <= 0 ? c.filter((i) => i.key !== key) : c.map((i) => (i.key === key ? { ...i, qty, lineTotal: i.unitPrice * qty } : i))));

  /** Saves the sale on the device first (so it can never be lost), then syncs if possible. */
  const pay = async (p: PayInput) => {
    const now = Date.now();
    const received = p.method === "cash" ? (p.received ?? totals.total) : null;
    const sale: Sale = {
      id: crypto.randomUUID(),
      orderNo: nextQuickNo(),
      channelId: channel.id,
      tableId: channel.type === "dine_in" && tableId ? tableId : null,
      customerName: customerName.trim() || null,
      externalRef: externalRef.trim() || null,
      shiftId: shift?.id ?? null,
      createdAt: now,
      paidAt: now,
      items: cart.map(({ key: _key, ...i }) => i),
      ...totals,
      discount: staffDiscount,
      promoDiscount: promo.total,
      promotions: promo.applied,
      couponCode: promo.applied.length && couponCode.trim() ? couponCode.trim().toUpperCase() : null,
      customerPhone: memberPhone.replace(/\D/g, "") || null,
      // the receipt QR: live order status, plus points/stamps to claim when no member was given
      claimToken: newClaimToken(),
      payment: { method: p.method, received, change: received !== null ? received - totals.total : null, ref: p.ref ?? null, slipRef: p.slipRef ?? null },
      live: online,
    };
    await enqueue(sale);
    void syncNow();
    return sale;
  };

  const reset = () => {
    setCart([]);
    setDiscount(0);
    setCouponCode("");
    setMemberPhone("");
    setCustomerName("");
    setExternalRef("");
    setTableId("");
    setDone(null);
    setCartOpen(false);
  };

  const cartPanel = (
    <div className="flex h-full flex-col">
      <div className="space-y-2 border-b border-line p-3">
        <div className="flex flex-wrap gap-1.5">
          {activeChannels.map((c) => (
            <button key={c.id} onClick={() => switchChannel(c)} className={cx("h-9 rounded-full px-3 text-sm", c.id === channel.id ? "bg-brand text-brand-fg" : "border border-line")}>
              {c.name}
            </button>
          ))}
        </div>
        {channel.type === "dine_in" && (
          <Select value={tableId} onChange={(e) => setTableId(e.target.value)} aria-label={t("โต๊ะ")}>
            <option value="">{t("— ไม่ระบุโต๊ะ —")}</option>
            {floor?.tables.filter((it) => it.active).map((it) => (
              <option key={it.id} value={it.id}>
                {t("โต๊ะ")}{" "}{it.name}
              </option>
            ))}
          </Select>
        )}
        {channel.type === "delivery" && (
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder={t("ชื่อลูกค้า")} value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
            <Input placeholder={t("เลขออเดอร์แอป")} value={externalRef} onChange={(e) => setExternalRef(e.target.value)} />
          </div>
        )}
      </div>

      <ul className="min-h-0 flex-1 divide-y divide-line overflow-auto">
        {cart.map((i) => (
          <li key={i.key} className="flex items-start justify-between gap-2 p-3">
            <div className="min-w-0">
              <div className="font-medium">
                {ln(i)}
                {lnVariant(i) && <span className="text-muted"> ({lnVariant(i)})</span>}
              </div>
              {i.modifiers.length > 0 && <div className="text-sm text-muted">+ {i.modifiers.map((m) => ln(m)).join(", ")}</div>}
              {i.note && <div className="text-sm text-warn">“{i.note}”</div>}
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
        {!cart.length && <li className="p-6 text-center text-muted">{t("แตะเมนูเพื่อเพิ่มรายการ")}</li>}
      </ul>

      <div className="space-y-1 border-t border-line p-3 text-sm">
        <div className="grid grid-cols-2 gap-2 pb-1">
          {features.has("promotions") && (
            <Input className="h-8 uppercase" placeholder={t("โค้ดคูปอง")} value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())} maxLength={30} />
          )}
          {settings.loyaltyEnabled && (
            <Input className="h-8" inputMode="tel" placeholder={t("เบอร์สมาชิก (สะสมแต้ม)")} value={memberPhone} onChange={(e) => setMemberPhone(e.target.value)} maxLength={15} />
          )}
        </div>
        {couponCode.trim() && !promo.applied.length && <p className="text-xs text-warn">{t("คูปองนี้ใช้กับบิลนี้ไม่ได้")}</p>}
        {promo.applied.map((p) => (
          <div key={p.id} className="flex justify-between text-ok">
            <span>🎁 {p.name}</span>
            <span className="tabular-nums">-{baht(p.amount)}</span>
          </div>
        ))}
        {can("order.discount") && (
          <div className="flex items-center justify-between gap-2 text-muted">
            <span>{t("ส่วนลด (บาท)")}</span>
            <Input
              type="number"
              min={0}
              step="0.01"
              className="h-8 w-28 text-right"
              value={discount ? discount / 100 : ""}
              onChange={(e) => setDiscount(Math.min(toSatang(Number(e.target.value || 0)), totals.subtotal))}
            />
          </div>
        )}
        {totals.serviceCharge > 0 && (
          <div className="flex justify-between text-muted">
            <span>Service charge</span>
            <span className="tabular-nums">{baht(totals.serviceCharge)}</span>
          </div>
        )}
        {settings.vatMode === "excluded" && (
          <div className="flex justify-between text-muted">
            <span>VAT</span>
            <span className="tabular-nums">{baht(totals.vat)}</span>
          </div>
        )}
        <div className="flex justify-between pt-1 text-xl font-bold">
          <span>{t("ยอดสุทธิ")}</span>
          <span className="tabular-nums">{baht(totals.total)}</span>
        </div>
      </div>
      <div className="border-t border-line p-3">
        {needShift ? (
          <p className="text-center text-sm text-warn">
            {t("ยังไม่ได้เปิดกะ —")}{" "}
            <Link to="/pos" className="underline">
              {t("เปิดกะที่หน้าโต๊ะ")}
            </Link>
          </p>
        ) : (
          <Button size="lg" className="w-full" disabled={!cart.length} onClick={() => setPaying(true)}>
            {t("ชำระเงิน")}{" "}{cart.length > 0 && baht(totals.total)}
          </Button>
        )}
      </div>
    </div>
  );

  // Receipt for a just-finished sale; the real receipt number arrives once synced.
  const receiptOrder = (s: Sale): Order => ({
    id: s.id,
    orderNo: s.orderNo,
    receiptNo: receiptNoFor(s.id),
    channelId: s.channelId,
    channelType: channel.type,
    tableId: s.tableId,
    status: "paid",
    customerName: s.customerName,
    externalRef: s.externalRef,
    subtotal: s.subtotal,
    discount: s.discount,
    promoDiscount: s.promoDiscount,
    promotions: s.promotions,
    claimToken: s.claimToken,
    serviceCharge: s.serviceCharge,
    vat: s.vat,
    total: s.total,
    gpAmount: s.gpAmount,
    createdAt: s.createdAt,
    paidAt: s.paidAt,
    voidReason: null,
    tableName: floor?.tables.find((it) => it.id === s.tableId)?.name ?? null,
    channel,
    items: s.items.map((i, n) => ({ ...i, id: String(n), kitchenStatus: "served", sentAt: s.paidAt })),
    payments: [{ id: "p", method: s.payment.method, amount: s.total, received: s.payment.received, change: s.payment.change, ref: s.payment.ref, createdAt: s.paidAt }],
  });

  return (
    <div className="flex h-full flex-col">
      <PosHeader connected={connected}>
        <Link to="/pos" className="rounded-lg px-2 py-1 hover:bg-surface-2">
          {t("← โต๊ะ")}
        </Link>
        <h1 className="hidden font-semibold sm:block">{t("ขายด่วน")}</h1>
        <Input className="max-w-xs" placeholder={t("ค้นหาเมนู")} value={search} onChange={(e) => setSearch(e.target.value)} />
      </PosHeader>
      {!online && <div className="bg-warn/20 px-4 py-2 text-center text-sm">{t("ออฟไลน์ — บิลจะถูกเก็บในเครื่องและส่งขึ้นระบบอัตโนมัติเมื่อเน็ตกลับมา (ครัวจะไม่เห็นออเดอร์ ให้แจ้งด้วยวาจาหรือกระดาษ)")}</div>}

      <div className="flex min-h-0 flex-1">
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex gap-2 overflow-x-auto border-b border-line p-3">
            {[{ id: "all", name: t("ทั้งหมด") }, ...menu.categories.filter((c) => c.active)].map((c) => (
              <button key={c.id} onClick={() => setCategory(c.id)} className={cx("h-10 shrink-0 rounded-full px-4", category === c.id ? "bg-brand text-brand-fg" : "border border-line bg-surface")}>
                {ln(c)}
              </button>
            ))}
          </div>
          <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 overflow-auto p-3 pb-24 lg:pb-3">
            {products.map((p) => (
              <button
                key={p.id}
                disabled={p.soldOut}
                onClick={() => pick(p)}
                className={cx("relative overflow-hidden rounded-xl border border-line bg-surface text-left transition hover:border-brand disabled:opacity-60", p.soldOut && "grayscale")}
              >
                <MenuBadges p={p} />
                {p.imageUrl && <img src={p.imageUrl} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />}
                <div className={cx("p-3", p.imageUrl && "pt-2", !p.imageUrl && !!(p.soldOut || p.recommended || p.bestSellerRank) && "pt-8")}>
                  <div className="line-clamp-2 font-medium leading-tight">{ln(p)}</div>
                  <div className="text-sm text-muted tabular-nums">{baht(channelUnitPrice(pricing, p.id, p.price))}</div>
                </div>
              </button>
            ))}
          </div>
        </section>
        <aside className="hidden w-96 shrink-0 border-l border-line bg-surface lg:block">{cartPanel}</aside>
      </div>

      <button
        onClick={() => setCartOpen(true)}
        className="fixed inset-x-3 bottom-3 flex h-14 items-center justify-between rounded-xl bg-brand px-5 font-semibold text-brand-fg shadow-lg lg:hidden"
      >
        <span>{t("ตะกร้า (")}{cart.reduce((s, i) => s + i.qty, 0)})</span>
        <span className="tabular-nums">{baht(totals.total)}</span>
      </button>
      {cartOpen && (
        <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setCartOpen(false)}>
          <div className="absolute inset-x-0 bottom-0 top-16 rounded-t-2xl bg-surface" onClick={(e) => e.stopPropagation()}>
            {cartPanel}
          </div>
        </div>
      )}

      {picking && <ProductOptionsModal product={picking} groups={menu.modifierGroups} pricing={pricing} pending={false} onClose={() => setPicking(null)} onAdd={add} />}
      {paying && (
        <PayModal
          order={{
            total: totals.total,
            channelType: channel.type,
            externalRef: externalRef || null,
            gpAmount: totals.gpAmount,
            channel,
            subtotal,
            discount: staffDiscount,
            promotions: promo.applied,
            serviceCharge: totals.serviceCharge,
            vat: totals.vat,
          }}
          settings={settings}
          onClose={() => setPaying(false)}
          onPay={async (p) => setDone(await pay(p))}
          onPaid={() => setPaying(false)}
        />
      )}
      {done && (
        <Modal open onClose={reset} title={t("ชำระแล้ว · #{0}", done.orderNo)}>
          {!!done.payment.change && <div className="mb-3 rounded-lg bg-ok/10 p-3 text-center text-2xl font-bold">{t("ทอน")}{" "}{baht(done.payment.change)}</div>}
          {!receiptNoFor(done.id) && (
            <p className="mb-3 text-center text-sm text-muted">{online ? t("กำลังส่งขึ้นระบบ…") : t("บันทึกในเครื่องแล้ว — จะได้เลขใบเสร็จเมื่อซิงก์")}</p>
          )}
          <div className="max-h-[50vh] overflow-auto rounded-lg border border-line">
            <Receipt order={receiptOrder(done)} settings={settings} />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => window.print()}>
              {t("พิมพ์")}
            </Button>
            <Button onClick={reset}>{t("ขายบิลถัดไป")}</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
