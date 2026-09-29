import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useCurrentShift } from "../../lib/queries";
import { baht, fmtDateTime, PAY_LABEL } from "../../lib/format";
import type { Shift } from "../../lib/types";
import { Button, Card, PageHeader } from "../../components/ui";
import { CloseShiftModal, OpenShiftModal } from "../../components/ShiftModals";
import { t } from "../../lib/i18n";

export function ShiftsPage() {
  const { data: current } = useCurrentShift();
  const history = useQuery({
    queryKey: ["shift", "history"],
    queryFn: () => api.get<{ shifts: Shift[] }>("/shifts").then((r) => r.shifts),
  });
  const [opening, setOpening] = useState(false);
  // snapshot so the close result stays visible after the current shift query clears
  const [closing, setClosing] = useState<Shift | null>(null);

  return (
    <>
      <PageHeader title={t("กะ / ลิ้นชักเงินสด")} actions={!current && <Button onClick={() => setOpening(true)}>{t("เปิดกะ")}</Button>} />

      {current ? (
        <Card className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm text-muted">{t("กะปัจจุบัน เปิดเมื่อ")}{" "}{fmtDateTime(current.openedAt)}</div>
              <div className="mt-1 text-2xl font-semibold">{t("เงินสดที่ควรมี")}{" "}{baht(current.summary?.expectedCash ?? current.openingCash)}</div>
              <div className="mt-2 flex flex-wrap gap-4 text-sm">
                {current.summary?.byMethod.map((m) => (
                  <span key={m.method}>
                    {PAY_LABEL[m.method as keyof typeof PAY_LABEL] ?? m.method}: <b className="tabular-nums">{baht(m.amount)}</b> ({m.count})
                  </span>
                ))}
              </div>
            </div>
            <Button variant="danger" onClick={() => setClosing(current)}>
              {t("ปิดกะ")}
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="mb-6 text-muted">{t("ยังไม่มีกะที่เปิดอยู่")}</Card>
      )}

      <h2 className="mb-3 font-semibold">{t("ประวัติกะ")}</h2>
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-left text-muted">
            <tr>
              <th className="p-3">{t("เปิด")}</th>
              <th className="p-3">{t("ปิด")}</th>
              <th className="p-3 text-right">{t("ตั้งต้น")}</th>
              <th className="p-3 text-right">{t("ควรมี")}</th>
              <th className="p-3 text-right">{t("นับได้")}</th>
              <th className="p-3 text-right">{t("ส่วนต่าง")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {history.data?.map((s) => {
              const diff = s.closingCash !== null && s.expectedCash !== null ? s.closingCash - s.expectedCash : null;
              return (
                <tr key={s.id}>
                  <td className="p-3">{fmtDateTime(s.openedAt)}</td>
                  <td className="p-3">{s.closedAt ? fmtDateTime(s.closedAt) : "—"}</td>
                  <td className="p-3 text-right tabular-nums">{baht(s.openingCash)}</td>
                  <td className="p-3 text-right tabular-nums">{s.expectedCash !== null ? baht(s.expectedCash) : "—"}</td>
                  <td className="p-3 text-right tabular-nums">{s.closingCash !== null ? baht(s.closingCash) : "—"}</td>
                  <td className={`p-3 text-right tabular-nums ${diff ? "text-warn" : ""}`}>{diff !== null ? baht(diff) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <OpenShiftModal open={opening} onClose={() => setOpening(false)} />
      {closing && <CloseShiftModal shift={closing} open onClose={() => setClosing(null)} />}
    </>
  );
}
