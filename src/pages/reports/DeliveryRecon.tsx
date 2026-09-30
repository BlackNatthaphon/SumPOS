import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { baht, fmtDateTime } from "../../lib/format";
import { csvBaht, downloadCsv } from "../../lib/csv";
import { Button, Card, cx } from "../../components/ui";
import { DeliveryLogo } from "../../components/DeliveryLogo";
import { LOCALE, t } from "../../lib/i18n";

interface Recon {
  channels: {
    channelId: string;
    name: string;
    gpRate: number;
    count: number;
    sales: number;
    gp: number;
    net: number;
    missingRef: number;
    days: { day: string; count: number; sales: number; gp: number; net: number }[];
  }[];
  orders: { id: string; orderNo: string; receiptNo: string | null; externalRef: string | null; customerName: string | null; paidAt: number | null; total: number; gp: number; net: number; channelId: string; channel: string | null }[];
}

const shortDay = new Intl.DateTimeFormat(LOCALE, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/**
 * "กระทบยอดเดลิเวอรี": per app, what it should transfer (sales − GP), day by day and bill by bill
 * with the app's order number — to tick off against the payout statement from LINE MAN, Grab…
 */
export function DeliveryRecon({ qs, fileBase }: { qs: URLSearchParams; fileBase: string }) {
  const { data } = useQuery({
    queryKey: ["reports", "delivery", qs.toString()],
    queryFn: () => api.get<Recon>(`/reports/delivery?${qs}`),
    placeholderData: (p) => p,
  });
  const [open, setOpen] = useState<string | null>(null);
  if (!data?.channels.length) return null;

  const exportCsv = () =>
    downloadCsv(
      `${fileBase}_delivery.csv`,
      [t("แอป"), t("เวลาชำระ"), t("เลขออเดอร์จากแอป"), t("ออเดอร์"), t("เลขที่ใบเสร็จ"), t("ลูกค้า"), t("ยอดขาย"), "GP", t("ยอดที่ควรได้รับ")],
      data.orders.map((o) => [o.channel, o.paidAt ? fmtDateTime(o.paidAt) : "", o.externalRef, o.orderNo, o.receiptNo, o.customerName, csvBaht(o.total), csvBaht(o.gp), csvBaht(o.net)]),
    );

  return (
    <Card>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{t("🛵 กระทบยอดเดลิเวอรี")}</h2>
        <Button variant="ghost" size="sm" onClick={exportCsv}>
          {t("ส่งออก CSV (ทุกบิล)")}
        </Button>
      </div>
      <p className="mb-4 text-sm text-muted">{t("ยอดที่แต่ละแอปควรโอนให้ร้าน (ยอดขาย − GP) — เทียบกับรายงานการโอนเงินของแอปทีละวัน")}</p>

      <div className="space-y-3">
        {data.channels.map((ch) => {
          const isOpen = open === ch.channelId;
          const bills = data.orders.filter((o) => o.channelId === ch.channelId);
          return (
            <div key={ch.channelId} className="overflow-hidden rounded-xl border border-line">
              <button onClick={() => setOpen(isOpen ? null : ch.channelId)} className="flex w-full flex-wrap items-center gap-3 p-3 text-left hover:bg-surface-2" aria-expanded={isOpen}>
                <DeliveryLogo name={ch.name} />
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{ch.name}</span>
                  <span className="block text-sm text-muted">
                    {t("{0} บิล", ch.count)} · {t("ยอดขาย {0}", baht(ch.sales))} · GP {baht(ch.gp)}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-xs text-muted">{t("ควรได้รับ")}</span>
                  <span className="text-lg font-semibold tabular-nums">{baht(ch.net)}</span>
                </span>
                <span className={cx("text-muted transition", isOpen && "rotate-180")} aria-hidden>
                  ▾
                </span>
              </button>
              {ch.missingRef > 0 && (
                <p className="border-t border-line bg-warn/10 px-3 py-2 text-sm">{t("⚠️ {0} บิลไม่มีเลขออเดอร์จากแอป — จับคู่กับรายงานของแอปได้ยาก", ch.missingRef)}</p>
              )}
              {isOpen && (
                <div className="space-y-4 border-t border-line p-3">
                  <table className="w-full text-sm">
                    <thead className="text-left text-muted">
                      <tr>
                        <th className="py-1 font-medium">{t("วันที่")}</th>
                        <th className="py-1 text-right font-medium">{t("บิล")}</th>
                        <th className="py-1 text-right font-medium">{t("ยอดขาย")}</th>
                        <th className="py-1 text-right font-medium">GP</th>
                        <th className="py-1 text-right font-medium">{t("ควรได้รับ")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line tabular-nums">
                      {ch.days.map((d) => (
                        <tr key={d.day}>
                          <td className="py-1.5">{shortDay.format(Date.parse(d.day))}</td>
                          <td className="py-1.5 text-right">{d.count}</td>
                          <td className="py-1.5 text-right">{baht(d.sales)}</td>
                          <td className="py-1.5 text-right text-muted">-{baht(d.gp)}</td>
                          <td className="py-1.5 text-right font-medium">{baht(d.net)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <details>
                    <summary className="cursor-pointer text-sm font-medium">{t("ดูทีละบิล ({0})", bills.length)}</summary>
                    <div className="mt-2 max-h-72 overflow-auto">
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-surface text-left text-muted">
                          <tr>
                            <th className="py-1 font-medium">{t("เลขออเดอร์จากแอป")}</th>
                            <th className="py-1 font-medium">{t("เวลา")}</th>
                            <th className="py-1 text-right font-medium">{t("ยอดขาย")}</th>
                            <th className="py-1 text-right font-medium">{t("ควรได้รับ")}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line tabular-nums">
                          {bills.map((o) => (
                            <tr key={o.id}>
                              <td className="py-1.5">{o.externalRef ?? <span className="text-warn">{t("— ไม่มี — (#{0})", o.orderNo)}</span>}</td>
                              <td className="py-1.5 text-muted">{o.paidAt ? fmtDateTime(o.paidAt) : ""}</td>
                              <td className="py-1.5 text-right">{baht(o.total)}</td>
                              <td className="py-1.5 text-right">{baht(o.net)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
