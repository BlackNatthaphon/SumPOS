import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../../lib/api";
import { baht, fmtDateTime } from "../../lib/format";
import type { RenewalRequest } from "../../lib/types";
import { Button, Card, Empty, ErrorText, Input, Modal, PageHeader } from "../../components/ui";
import { fmtDate, useAdminPlans } from "./shared";
import { t } from "../../lib/i18n";
import { confirmThen } from "../../components/Dialogs";

export function RenewalsPage() {
  const qc = useQueryClient();
  const { data: plans } = useAdminPlans();
  const { data: rows } = useQuery({
    queryKey: ["admin", "renewals"],
    queryFn: () => api.get<{ subscriptions: RenewalRequest[] }>("/admin/subscriptions").then((r) => r.subscriptions),
  });
  const [slip, setSlip] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const review = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "approve" | "reject" }) =>
      api.post(`/admin/subscriptions/${id}/${action}`, { note: notes[id]?.trim() || null }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin"] }),
  });

  return (
    <>
      <PageHeader title={t("รออนุมัติการชำระ")} />
      <ErrorText error={review.error} />
      {!rows?.length ? (
        <Empty>{t("ไม่มีสลิปรอตรวจสอบ")}</Empty>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <Card key={r.id} className="flex flex-col gap-4 sm:flex-row">
              {r.hasSlip && (
                <button onClick={() => setSlip(`/api/admin/subscriptions/${r.id}/slip`)} className="shrink-0" aria-label={t("ดูสลิป")}>
                  <img src={`/api/admin/subscriptions/${r.id}/slip`} alt={t("สลิป")} className="h-40 w-32 rounded-lg border border-line object-cover" />
                </button>
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <Link to={`/platform/tenants/${r.tenantId}`} className="text-lg font-semibold hover:underline">
                  {r.tenantName}
                </Link>
                <div className="text-sm text-muted">/s/{r.tenantSlug}{" "}{t("· ส่งเมื่อ")}{" "}{fmtDateTime(r.createdAt)}</div>
                <div>
                  {plans?.find((p) => p.id === r.planId)?.name} × {r.months}{" "}{t("เดือน —")}{" "}<b className="tabular-nums">{baht(r.amount)}</b>
                </div>
                <div className="text-sm text-muted">{t("หมดอายุปัจจุบัน")}{" "}{fmtDate(r.paidUntil)}</div>
                <Input
                  className="mt-2"
                  placeholder={t("หมายเหตุ (ถ้าปฏิเสธ ร้านจะเห็นข้อความนี้)")}
                  value={notes[r.id] ?? ""}
                  onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                  maxLength={500}
                />
              </div>
              <div className="flex shrink-0 gap-2 sm:flex-col">
                <Button loading={review.isPending && review.variables?.id === r.id && review.variables.action === "approve"} onClick={() => review.mutate({ id: r.id, action: "approve" })}>
                  {t("อนุมัติ")}
                </Button>
                <Button
                  variant="ghost"
                  className="text-danger"
                  onClick={() => confirmThen(t("ปฏิเสธรายการนี้?"), () => review.mutate({ id: r.id, action: "reject" }), { danger: true })}
                >
                  {t("ปฏิเสธ")}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      {slip && (
        <Modal open onClose={() => setSlip(null)} title={t("สลิป")}>
          <img src={slip} alt={t("สลิป")} className="mx-auto max-h-[75vh] rounded-lg" />
        </Modal>
      )}
    </>
  );
}
