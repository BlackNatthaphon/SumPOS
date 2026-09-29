import { Link } from "react-router";
import { baht } from "../../lib/format";
import { Card, Empty, PageHeader } from "../../components/ui";
import { useAdminStats } from "./PlatformLayout";
import { daysLeft, fmtDate, TenantStatusBadge } from "./shared";
import { t } from "../../lib/i18n";

export function PlatformDashboard() {
  const { data: s } = useAdminStats();
  if (!s) return null;
  const n = (status: string) => s.byStatus.find((b) => b.status === status)?.n ?? 0;

  const tiles = [
    { label: t("ร้านที่จ่ายแล้ว"), value: n("active") },
    { label: t("ทดลองใช้"), value: n("trial") },
    { label: t("หมดอายุ (ยังไม่ระงับ)"), value: s.expiredCount },
    { label: t("รายรับ 30 วัน"), value: baht(s.revenue30d) },
  ];

  return (
    <>
      <PageHeader title={t("ภาพรวมแพลตฟอร์ม")} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((it) => (
          <Card key={it.label}>
            <div className="text-sm text-muted">{it.label}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{it.value}</div>
          </Card>
        ))}
      </div>

      {s.pendingCount > 0 && (
        <Link to="/platform/renewals" className="mt-4 block rounded-xl border border-warn bg-warn/10 p-4 font-medium">
          {t("มีสลิปรอตรวจสอบ")}{" "}{s.pendingCount}{" "}{t("รายการ →")}
        </Link>
      )}

      <h2 className="mb-3 mt-8 font-semibold">{t("ใกล้หมดอายุใน 7 วัน")}</h2>
      {s.expiringSoon.length === 0 ? (
        <Empty>{t("ไม่มีร้านที่ใกล้หมดอายุ")}</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {s.expiringSoon.map((it) => (
            <li key={it.id}>
              <Link to={`/platform/tenants/${it.id}`} className="flex items-center justify-between gap-3 p-3 hover:bg-surface-2">
                <span>
                  <span className="font-medium">{it.name}</span> <span className="text-sm text-muted">/s/{it.slug}</span>
                </span>
                <span className="flex items-center gap-2 text-sm">
                  <span className="text-muted">{fmtDate(it.paidUntil)}</span>
                  <TenantStatusBadge status={it.status} paidUntil={it.paidUntil} />
                  <span className="sr-only">{t("เหลือ")}{" "}{daysLeft(it.paidUntil)}{" "}{t("วัน")}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
