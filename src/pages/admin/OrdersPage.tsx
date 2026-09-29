import { useState } from "react";
import { Link } from "react-router";
import { useOrder, useSettings, useTodayOrders } from "../../lib/queries";
import { baht, CHANNEL_LABEL, fmtTime } from "../../lib/format";
import { Badge, Button, Empty, Modal, PageHeader } from "../../components/ui";
import { Receipt } from "../../components/Receipt";
import { t } from "../../lib/i18n";

const STATUS = { open: [t("เปิดอยู่"), "brand"], paid: [t("ชำระแล้ว"), "ok"], void: [t("ยกเลิก"), "danger"] } as const;

export function OrdersPage() {
  const { data: orders } = useTodayOrders();
  const [receiptId, setReceiptId] = useState<string | null>(null);

  return (
    <>
      <PageHeader title={t("ออเดอร์วันนี้")} />
      {!orders?.length ? (
        <Empty>{t("ยังไม่มีออเดอร์วันนี้")}</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-muted">
              <tr>
                <th className="p-3">{t("เลขที่")}</th>
                <th className="p-3">{t("เวลา")}</th>
                <th className="p-3">{t("ช่องทาง")}</th>
                <th className="p-3">{t("สถานะ")}</th>
                <th className="p-3 text-right">{t("ยอด")}</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="p-3">
                    <Link to={`/pos/order/${o.id}`} className="font-medium hover:underline">
                      #{o.orderNo}
                    </Link>
                    {o.receiptNo && <div className="text-xs text-muted">{o.receiptNo}</div>}
                  </td>
                  <td className="p-3 tabular-nums">{fmtTime(o.createdAt)}</td>
                  <td className="p-3">{CHANNEL_LABEL[o.channelType]}</td>
                  <td className="p-3">
                    <Badge tone={STATUS[o.status][1]}>{STATUS[o.status][0]}</Badge>
                  </td>
                  <td className="p-3 text-right tabular-nums">{baht(o.total)}</td>
                  <td className="p-3 text-right">
                    {o.status === "paid" && (
                      <Button size="sm" variant="ghost" onClick={() => setReceiptId(o.id)}>
                        {t("ใบเสร็จ")}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {receiptId && <ReceiptModal id={receiptId} onClose={() => setReceiptId(null)} />}
    </>
  );
}

function ReceiptModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: order } = useOrder(id);
  const { data: settings } = useSettings();
  return (
    <Modal open onClose={onClose} title={t("ใบเสร็จ")}>
      {order && settings && (
        <>
          <div className="max-h-[60vh] overflow-auto rounded-lg border border-line">
            <Receipt order={order} settings={settings} />
          </div>
          <Button className="mt-4 w-full" onClick={() => window.print()}>
            {t("พิมพ์ซ้ำ")}
          </Button>
        </>
      )}
    </Modal>
  );
}
