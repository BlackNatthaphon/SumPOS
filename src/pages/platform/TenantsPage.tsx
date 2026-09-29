import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../../lib/api";
import { baht, fmtDateTime } from "../../lib/format";
import type { AdminTenantRow } from "../../lib/types";
import { Badge, Empty, Input, PageHeader, Select } from "../../components/ui";
import { fmtDate, TenantStatusBadge, useAdminPlans } from "./shared";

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
      <PageHeader title="ร้านค้า" />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="ค้นหาชื่อร้าน / URL" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">ทุกสถานะ</option>
          <option value="trial">ทดลองใช้</option>
          <option value="active">จ่ายแล้ว</option>
          <option value="expired">หมดอายุ</option>
          <option value="suspended">ระงับ</option>
        </Select>
      </div>

      {!tenants?.length ? (
        <Empty>ไม่พบร้านค้า</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-muted">
              <tr>
                <th className="p-3">ร้าน</th>
                <th className="p-3">แพ็กเกจ</th>
                <th className="p-3">สถานะ</th>
                <th className="p-3">หมดอายุ</th>
                <th className="p-3 text-right">ขาย 30 วัน</th>
                <th className="p-3">ขายล่าสุด</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {tenants.map((t) => (
                <tr key={t.id} className="hover:bg-surface-2">
                  <td className="p-3">
                    <Link to={`/platform/tenants/${t.id}`} className="font-medium hover:underline">
                      {t.name}
                    </Link>{" "}
                    {t.hasPending && <Badge tone="warn">รอตรวจสลิป</Badge>}
                    <div className="text-xs text-muted">
                      /s/{t.slug} · {t.ownerEmail}
                    </div>
                  </td>
                  <td className="p-3">{plans?.find((p) => p.id === t.planId)?.name ?? "—"}</td>
                  <td className="p-3">
                    <TenantStatusBadge status={t.status} paidUntil={t.paidUntil} />
                  </td>
                  <td className="p-3 tabular-nums">{fmtDate(t.paidUntil)}</td>
                  <td className="p-3 text-right tabular-nums">
                    {baht(t.sales30d)}
                    <div className="text-xs text-muted">{t.orders30d} บิล</div>
                  </td>
                  <td className="p-3 text-muted">{t.lastOrderAt ? fmtDateTime(t.lastOrderAt) : "ยังไม่มี"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
