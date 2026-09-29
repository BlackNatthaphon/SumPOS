import { Link } from "react-router";
import { baht } from "../../lib/format";
import { Card, Empty, PageHeader } from "../../components/ui";
import { useAdminStats } from "./PlatformLayout";
import { daysLeft, fmtDate, TenantStatusBadge } from "./shared";

export function PlatformDashboard() {
  const { data: s } = useAdminStats();
  if (!s) return null;
  const n = (status: string) => s.byStatus.find((b) => b.status === status)?.n ?? 0;

  const tiles = [
    { label: "ร้านที่จ่ายแล้ว", value: n("active") },
    { label: "ทดลองใช้", value: n("trial") },
    { label: "หมดอายุ (ยังไม่ระงับ)", value: s.expiredCount },
    { label: "รายรับ 30 วัน", value: baht(s.revenue30d) },
  ];

  return (
    <>
      <PageHeader title="ภาพรวมแพลตฟอร์ม" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label}>
            <div className="text-sm text-muted">{t.label}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{t.value}</div>
          </Card>
        ))}
      </div>

      {s.pendingCount > 0 && (
        <Link to="/platform/renewals" className="mt-4 block rounded-xl border border-warn bg-warn/10 p-4 font-medium">
          มีสลิปรอตรวจสอบ {s.pendingCount} รายการ →
        </Link>
      )}

      <h2 className="mb-3 mt-8 font-semibold">ใกล้หมดอายุใน 7 วัน</h2>
      {s.expiringSoon.length === 0 ? (
        <Empty>ไม่มีร้านที่ใกล้หมดอายุ</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {s.expiringSoon.map((t) => (
            <li key={t.id}>
              <Link to={`/platform/tenants/${t.id}`} className="flex items-center justify-between gap-3 p-3 hover:bg-surface-2">
                <span>
                  <span className="font-medium">{t.name}</span> <span className="text-sm text-muted">/s/{t.slug}</span>
                </span>
                <span className="flex items-center gap-2 text-sm">
                  <span className="text-muted">{fmtDate(t.paidUntil)}</span>
                  <TenantStatusBadge status={t.status} paidUntil={t.paidUntil} />
                  <span className="sr-only">เหลือ {daysLeft(t.paidUntil)} วัน</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
