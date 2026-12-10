import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useOrder, useSettings } from "../../lib/queries";
import { baht, CHANNEL_LABEL, fmtDateTime, fmtTime } from "../../lib/format";
import { Badge, Button, cx, Empty, ErrorText, Field, Input, Modal, PageHeader } from "../../components/ui";
import { Receipt, RefundSlip } from "../../components/Receipt";
import { printNode } from "../../lib/print";
import { api } from "../../lib/api";
import type { Order, OrderSummary, Settings } from "../../lib/types";
import { t } from "../../lib/i18n";

const STATUS = { open: [t("เปิดอยู่"), "brand"], paid: [t("ชำระแล้ว"), "ok"], void: [t("ยกเลิก"), "danger"] } as const;

const todayIso = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

export function OrdersPage() {
  const [date, setDate] = useState(todayIso());
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const { data: orders, isLoading } = useQuery({
    queryKey: ["orders", "list", date, search],
    queryFn: () => api.get<{ orders: OrderSummary[] }>(`/orders?${search ? `q=${encodeURIComponent(search)}` : `date=${date}`}`).then((r) => r.orders),
  });
  const [receiptId, setReceiptId] = useState<string | null>(null);

  return (
    <>
      <PageHeader title={t("บิล / ใบเสร็จ")} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label={t("วันที่")}>
          <Input type="date" value={date} max={todayIso()} onChange={(e) => (setDate(e.target.value), setSearch(""), setQ(""))} className="h-12 text-base" />
        </Field>
        <form
          className="flex flex-1 items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(q.trim());
          }}
        >
          <Field label={t("ค้นหาเลขที่ใบเสร็จ / เลขออเดอร์")}>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("เช่น R2612-00012")} className="h-12 text-base" />
          </Field>
          <Button type="submit" size="lg" variant="secondary">
            🔍 {t("ค้นหา")}
          </Button>
          {search && (
            <Button type="button" size="lg" variant="ghost" onClick={() => (setSearch(""), setQ(""))}>
              {t("ล้าง")}
            </Button>
          )}
        </form>
      </div>

      {isLoading ? null : !orders?.length ? (
        <Empty>{search ? t("ไม่พบบิลที่ค้นหา") : t("ไม่มีบิลในวันนี้")}</Empty>
      ) : (
        <div className="grid gap-2">
          {orders.map((o) => {
            const body = (
              <>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-lg font-semibold">#{o.orderNo}</span>
                    <Badge tone={STATUS[o.status][1]}>{STATUS[o.status][0]}</Badge>
                  </div>
                  <div className="text-sm text-muted">
                    {search ? fmtDateTime(o.createdAt) : fmtTime(o.createdAt)} · {CHANNEL_LABEL[o.channelType]}
                    {o.receiptNo && ` · ${o.receiptNo}`}
                  </div>
                </div>
                <div className="text-right text-lg font-semibold tabular-nums">{baht(o.total)}</div>
                <span className="text-muted">›</span>
              </>
            );
            const cls = "flex items-center gap-3 rounded-xl border border-line bg-surface p-4 text-left hover:border-brand";
            return o.status === "open" ? (
              <Link key={o.id} to={`/pos/order/${o.id}`} className={cls}>
                {body}
              </Link>
            ) : (
              <button key={o.id} onClick={() => setReceiptId(o.id)} className={cls}>
                {body}
              </button>
            );
          })}
        </div>
      )}
      {receiptId && <ReceiptModal id={receiptId} onClose={() => setReceiptId(null)} />}
    </>
  );
}

function ReceiptModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: order } = useOrder(id);
  const { data: settings } = useSettings();
  const [refund, setRefund] = useState(false);
  const refunded = order?.refunds?.reduce((s, r) => s + r.amount, 0) ?? 0;
  return (
    <Modal open onClose={onClose} title={t("ใบเสร็จ")}>
      {order && settings && (
        <>
          <div className="max-h-[50vh] overflow-auto rounded-lg border border-line">
            <Receipt order={order} settings={settings} />
          </div>
          {!!order.refunds?.length && (
            <div className="mt-3 space-y-1 rounded-lg bg-warn/10 p-3 text-sm">
              <div className="font-semibold">↩️ {t("คืนสินค้าแล้ว {0}", baht(refunded))}</div>
              {order.refunds.map((r) => (
                <div key={r.id} className="flex items-start gap-2 text-muted">
                  <span className="min-w-0 flex-1">
                    {r.refundNo} · {fmtDateTime(r.createdAt)} · {r.items.map((i) => `${i.name} ×${i.qty}`).join(", ")} · {r.reason}
                    {r.approvedBy && ` · ${t("อนุมัติโดย {0}", order.staffNames?.[r.approvedBy] ?? "-")}`}
                  </span>
                  <Button size="sm" variant="secondary" onClick={() => printNode(<RefundSlip order={order} refund={r} settings={settings} />)}>
                    🖨️ {t("พิมพ์ใบรับคืน")}
                  </Button>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button size="lg" variant="secondary" onClick={() => window.print()}>
              🖨️ {t("พิมพ์ซ้ำ")}
            </Button>
            {order.status === "paid" && refunded < order.total && (
              <Button size="lg" variant="danger" onClick={() => setRefund(true)}>
                ↩️ {t("คืนสินค้า")}
              </Button>
            )}
          </div>
          {refund && <RefundModal order={order} onClose={() => setRefund(false)} />}
        </>
      )}
    </Modal>
  );
}

const REASONS = [t("ลูกค้าเปลี่ยนใจ"), t("อาหารไม่ถูกต้อง / ผิดเมนู"), t("อาหารมีปัญหา"), t("รอนานเกินไป"), t("คิดเงินผิด")];

function RefundModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const qc = useQueryClient();
  const items = order.items.filter((i) => i.kitchenStatus !== "void" && i.qty - (i.returnedQty ?? 0) > 0);
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState<"cash" | "transfer">("cash");
  const [restock, setRestock] = useState(false);
  const ratio = order.subtotal > 0 ? order.total / order.subtotal : 0;
  const estimate = items.reduce((s, i) => s + Math.round((i.lineTotal / i.qty) * (picks[i.id] ?? 0) * ratio), 0);
  const chosen = Object.entries(picks).filter(([, q]) => q > 0);

  const save = useMutation({
    mutationFn: () =>
      api.post<{ refundNo: string; amount: number }>(`/orders/${order.id}/refund`, {
        items: chosen.map(([itemId, qty]) => ({ itemId, qty })),
        reason,
        method,
        restock,
      }),
    onSuccess: async (r) => {
      // print the return slip for the customer straight away
      const fresh = await api.get<{ order: Order }>(`/orders/${order.id}`).then((x) => x.order).catch(() => null);
      const slip = fresh?.refunds?.find((x) => x.refundNo === r.refundNo);
      const settings = qc.getQueryData<Settings>(["settings"]);
      if (fresh && slip && settings) printNode(<RefundSlip order={fresh} refund={slip} settings={settings} />);
      qc.invalidateQueries({ queryKey: ["order", order.id] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["shift"] });
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title={t("คืนสินค้า บิล #{0}", order.orderNo)}>
      <p className="mb-2 font-medium">1. {t("เลือกรายการที่ลูกค้าคืน")}</p>
      <div className="space-y-2">
        {items.map((i) => {
          const left = i.qty - (i.returnedQty ?? 0);
          const n = picks[i.id] ?? 0;
          return (
            <div key={i.id} className={cx("flex items-center gap-3 rounded-xl border p-3", n ? "border-danger bg-danger/5" : "border-line")}>
              <div className="min-w-0 flex-1">
                <div className="font-medium">{i.name}{i.variantName && ` (${i.variantName})`}</div>
                <div className="text-sm text-muted">{t("ซื้อ {0} · คืนได้ {1}", i.qty, left)}</div>
              </div>
              <button className="h-12 w-12 rounded-xl border border-line text-2xl" onClick={() => setPicks({ ...picks, [i.id]: Math.max(0, n - 1) })} aria-label={t("ลด")}>
                −
              </button>
              <span className="w-8 text-center text-xl font-semibold tabular-nums">{n}</span>
              <button className="h-12 w-12 rounded-xl border border-line text-2xl" onClick={() => setPicks({ ...picks, [i.id]: Math.min(left, n + 1) })} aria-label={t("เพิ่ม")}>
                +
              </button>
            </div>
          );
        })}
      </div>

      <p className="mb-2 mt-5 font-medium">2. {t("เหตุผล")}</p>
      <div className="flex flex-wrap gap-2">
        {REASONS.map((r) => (
          <button key={r} onClick={() => setReason(r)} className={cx("rounded-full border px-4 py-2", reason === r ? "border-brand bg-brand text-brand-fg" : "border-line")}>
            {r}
          </button>
        ))}
      </div>
      <Input className="mt-2 h-12" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("หรือพิมพ์เหตุผลเอง")} />

      <p className="mb-2 mt-5 font-medium">3. {t("คืนเงินอย่างไร")}</p>
      <div className="grid grid-cols-2 gap-2">
        {(["cash", "transfer"] as const).map((m) => (
          <button key={m} onClick={() => setMethod(m)} className={cx("h-14 rounded-xl border text-lg font-medium", method === m ? "border-brand bg-brand text-brand-fg" : "border-line")}>
            {m === "cash" ? `💵 ${t("เงินสด")}` : `📱 ${t("โอนคืน")}`}
          </button>
        ))}
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-5 w-5" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
        {t("คืนวัตถุดิบเข้าสต็อก (เฉพาะของที่ยังไม่ได้เปิด/ไม่ได้ทำ)")}
      </label>

      <div className="mt-5 rounded-xl bg-surface-2 p-4 text-center">
        <div className="text-sm text-muted">{t("ยอดคืนเงินโดยประมาณ")}</div>
        <div className="text-3xl font-bold tabular-nums text-danger">{baht(estimate)}</div>
      </div>
      <ErrorText error={save.error} />
      <Button size="lg" variant="danger" className="mt-3 w-full" disabled={!chosen.length || !reason.trim()} onClick={() => save.mutate()}>
        {t("ยืนยันคืนสินค้า")}
      </Button>
    </Modal>
  );
}
