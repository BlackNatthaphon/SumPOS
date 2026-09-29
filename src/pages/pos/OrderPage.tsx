import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { toSatang } from "../../../shared/money";
import { api } from "../../lib/api";
import { useCan } from "../../lib/auth";
import { useRealtime } from "../../lib/realtime";
import { useFloor, useMenu, useOrder, useSettings } from "../../lib/queries";
import { baht, CHANNEL_LABEL, KITCHEN_LABEL } from "../../lib/format";
import type { Order, OrderItem, Product } from "../../lib/types";
import { Badge, Button, cx, ErrorText, Field, Input, Modal } from "../../components/ui";
import { Receipt } from "../../components/Receipt";
import { PosHeader } from "./PosHeader";
import { needsOptions, ProductOptionsModal, type ItemSelection } from "./ProductOptionsModal";
import { PayModal } from "./PayModal";
import { MemberModal } from "./MemberModal";
import { t } from "../../lib/i18n";

type Dialog = null | "pay" | "discount" | "void" | "move" | "receipt" | "member" | { voidItem: OrderItem };

export function OrderPage() {
  const { id } = useParams();
  const connected = useRealtime();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const can = useCan();
  const { data: order, error } = useOrder(id);
  const { data: menu } = useMenu();
  const { data: settings } = useSettings();
  const [category, setCategory] = useState<string | "all">("all");
  const [search, setSearch] = useState("");
  const [picking, setPicking] = useState<Product | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [cartOpen, setCartOpen] = useState(false);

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
  const send = useMutation({ mutationFn: () => api.post(`/orders/${id}/send`), onSuccess: refresh });

  const products = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (menu?.products ?? []).filter(
      (p) => p.active && (q ? p.name.toLowerCase().includes(q) || p.sku?.toLowerCase() === q : category === "all" || p.categoryId === category),
    );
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
          </button>
        )}
      </div>

      <ul className="min-h-0 flex-1 divide-y divide-line overflow-auto">
        {order.items.map((i) => (
          <li key={i.id} className={cx("p-3", i.kitchenStatus === "void" && "opacity-50 line-through")}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium">
                  {i.name}
                  {i.variantName && <span className="text-muted"> ({i.variantName})</span>}
                </div>
                {i.modifiers.length > 0 && <div className="text-sm text-muted">+ {i.modifiers.map((m) => m.name).join(", ")}</div>}
                {i.note && <div className="text-sm text-warn">“{i.note}”</div>}
                <div className="mt-1">
                  <Badge tone={i.kitchenStatus === "new" ? "warn" : i.kitchenStatus === "ready" ? "ok" : "neutral"}>{KITCHEN_LABEL[i.kitchenStatus]}</Badge>{" "}
                  {i.source === "qr" && <Badge tone="brand">QR</Badge>}
                </div>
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
                {isOpen && i.kitchenStatus !== "new" && i.kitchenStatus !== "void" && can("order.void") && (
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
        {order.discount > 0 && <Row l={t("ส่วนลด")} r={`-${baht(order.discount)}`} />}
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
          <Button variant="secondary" size="lg" disabled={!newCount} loading={send.isPending} onClick={() => send.mutate()}>
            {t("ส่งครัว")}{newCount ? ` (${newCount})` : ""}
          </Button>
          <Button size="lg" disabled={!activeItems.length} onClick={() => setDialog("pay")}>
            {t("ชำระเงิน")}
          </Button>
          <div className="col-span-2 flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={() => setDialog("member")}>
              {t("สมาชิก")}
            </Button>
            {can("order.discount") && (
              <Button variant="ghost" size="sm" onClick={() => setDialog("discount")}>
                {t("ส่วนลด")}
              </Button>
            )}
            {order.channelType === "dine_in" && (
              <Button variant="ghost" size="sm" onClick={() => setDialog("move")}>
                {t("ย้ายโต๊ะ")}
              </Button>
            )}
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
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-full flex-col">
      <PosHeader connected={connected}>
        <Link to="/pos" className="rounded-lg px-2 py-1 hover:bg-surface-2">
          {t("← โต๊ะ")}
        </Link>
        <Input className="max-w-xs" placeholder={t("ค้นหาเมนู / SKU")} value={search} onChange={(e) => setSearch(e.target.value)} />
      </PosHeader>

      <div className="flex min-h-0 flex-1">
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex gap-2 overflow-x-auto border-b border-line p-3">
            <CatTab active={category === "all"} onClick={() => setCategory("all")}>
              {t("ทั้งหมด")}
            </CatTab>
            {menu.categories.filter((c) => c.active).map((c) => (
              <CatTab key={c.id} active={category === c.id} onClick={() => setCategory(c.id)}>
                {c.name}
              </CatTab>
            ))}
          </div>
          <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 overflow-auto p-3 pb-24 lg:pb-3">
            {products.map((p) => (
              <button
                key={p.id}
                disabled={!isOpen || addItem.isPending}
                onClick={() => pick(p)}
                className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface text-left transition hover:border-brand disabled:opacity-60"
              >
                {p.imageUrl ? (
                  <img src={p.imageUrl} alt="" className="aspect-[4/3] w-full object-cover" />
                ) : (
                  <div className="flex aspect-[4/3] w-full items-center justify-center bg-surface-2 text-3xl text-muted">{p.name.charAt(0)}</div>
                )}
                <div className="p-2">
                  <div className="line-clamp-2 font-medium leading-tight">{p.name}</div>
                  <div className="text-sm text-muted tabular-nums">{baht(p.price)}</div>
                </div>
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
        <ProductOptionsModal product={picking} groups={menu.modifierGroups} pending={addItem.isPending} onClose={() => setPicking(null)} onAdd={(s) => addItem.mutate(s)} />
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
          </div>
        </Modal>
      )}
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
          title={t("ยกเลิก “{0}”", dialog.voidItem.name)}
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
