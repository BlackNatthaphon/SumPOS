import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../../lib/api";
import { baht, fmtDateTime } from "../../lib/format";
import type { AdminTenantRow } from "../../lib/types";
import { Badge, Empty, Input, PageHeader, Select } from "../../components/ui";
import { fmtDate, TenantStatusBadge, useAdminPlans } from "./shared";
import { t } from "../../lib/i18n";

export function TenantsPage() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const { data: plans } = useAdminPlans();
  const { data: tenants } = useQuery({
    queryKey: ["admin", "tenants", q, status],
    queryFn: () =>
      api.get<{ tenants: AdminTenantRow[] }>(`/admin/tenants?${new URLSearchParams({ q, status })}`).then((r) => r.tenants),
    placeholderData: (prev) => prev,
  });

  return (
    <>
      <PageHeader title={t("ร้านค้า")} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder={t("ค้นหาชื่อร้าน / URL")} value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t("ทุกสถานะ")}</option>
          <option value="trial">{t("ทดลองใช้")}</option>
          <option value="active">{t("จ่ายแล้ว")}</option>
          <option value="expired">{t("หมดอายุ")}</option>
          <option value="suspended">{t("ระงับ")}</option>
        </Select>
      </div>

      {!tenants?.length ? (
        <Empty>{t("ไม่พบร้านค้า")}</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-muted">
              <tr>
                <th className="p-3">{t("ร้าน")}</th>
                <th className="p-3">{t("แพ็กเกจ")}</th>
                <th className="p-3">{t("สถานะ")}</th>
                <th className="p-3">{t("หมดอายุ")}</th>
                <th className="p-3 text-right">{t("ขาย 30 วัน")}</th>
                <th className="p-3">{t("ขายล่าสุด")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {tenants.map((it) => (
                <tr key={it.id} className="hover:bg-surface-2">
                  <td className="p-3">
                    <Link to={`/platform/tenants/${it.id}`} className="font-medium hover:underline">
                      {it.name}
                    </Link>{" "}
                    {it.hasPending && <Badge tone="warn">{t("รอตรวจสลิป")}</Badge>}
                    <div className="text-xs text-muted">
                      /s/{it.slug} · {it.ownerEmail}
                    </div>
                  </td>
                  <td className="p-3">{plans?.find((p) => p.id === it.planId)?.name ?? "—"}</td>
                  <td className="p-3">
                    <TenantStatusBadge status={it.status} paidUntil={it.paidUntil} />
                  </td>
                  <td className="p-3 tabular-nums">{fmtDate(it.paidUntil)}</td>
                  <td className="p-3 text-right tabular-nums">
                    {baht(it.sales30d)}
                    <div className="text-xs text-muted">{it.orders30d}{" "}{t("บิล")}</div>
                  </td>
                  <td className="p-3 text-muted">{it.lastOrderAt ? fmtDateTime(it.lastOrderAt) : t("ยังไม่มี")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
