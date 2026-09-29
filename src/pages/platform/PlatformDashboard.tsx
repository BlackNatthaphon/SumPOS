import { useState } from "react";
import { Link } from "react-router";
import { baht } from "../../lib/format";
import { Button, Card, Empty, PageHeader } from "../../components/ui";
import { ColumnChart } from "../../components/ColumnChart";
import { useAdminStats } from "./PlatformLayout";
import { daysLeft, fmtDate, TenantStatusBadge } from "./shared";
import { t, LOCALE } from "../../lib/i18n";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const monthFmt = new Intl.DateTimeFormat(LOCALE, { month: "short", year: "2-digit", timeZone: "UTC" });

/** The last 12 calendar months as YYYY-MM (Bangkok), oldest first. */
function lastMonths(n = 12) {
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (n - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

export function PlatformDashboard() {
  const { data: s } = useAdminStats();
  const [chart, setChart] = useState<"revenue" | "signups">("revenue");
  const [table, setTable] = useState(false);
  if (!s) return null;
  const n = (status: string) => s.byStatus.find((b) => b.status === status)?.n ?? 0;
  const months = lastMonths();
  const series = months.map((m) => ({
    month: m,
    revenue: s.revenueByMonth.find((r) => r.month === m)?.amount ?? 0,
    signups: s.signupsByMonth.find((r) => r.month === m)?.n ?? 0,
  }));
  const label = (m: string) => monthFmt.format(Date.parse(`${m}-01`));
  const backupAgeH = s.lastBackup ? (Date.now() - s.lastBackup.uploaded) / 3600_000 : null;

  const tiles = [
    { label: t("รายได้ประจำต่อเดือน (MRR)"), value: baht(s.mrr), sub: t("จาก {0} ร้านที่จ่ายแล้ว", s.payingCount) },
    { label: t("รายรับ 30 วัน"), value: baht(s.revenue30d) },
    { label: t("ทดลองใช้"), value: n("trial").toLocaleString(LOCALE) },
    { label: t("หมดอายุ (ยังไม่ระงับ)"), value: s.expiredCount.toLocaleString(LOCALE) },
  ];

  return (
    <>
      <PageHeader title={t("ภาพรวมแพลตฟอร์ม")} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((it) => (
          <Card key={it.label}>
            <div className="text-sm text-muted">{it.label}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{it.value}</div>
            {it.sub && <div className="text-xs text-muted">{it.sub}</div>}
          </Card>
        ))}
      </div>

      {s.pendingCount > 0 && (
        <Link to="/platform/renewals" className="mt-4 block rounded-xl border border-warn bg-warn/10 p-4 font-medium">
          {t("มีสลิปรอตรวจสอบ")} {s.pendingCount} {t("รายการ →")}
        </Link>
      )}
      {s.deleteRequests.map((r) => (
        <Link key={r.id} to={`/platform/tenants/${r.id}`} className="mt-4 block rounded-xl border border-danger/50 bg-danger/10 p-4">
          {t("ร้าน {0} (/s/{1}) ขอลบข้อมูล (PDPA) เมื่อ {2} →", r.name, r.slug, fmtDate(r.deleteRequestedAt))}
        </Link>
      ))}
      {(backupAgeH === null || backupAgeH > 30) && (
        <Link to="/platform/backups" className="mt-4 block rounded-xl border border-warn bg-warn/10 p-4">
          {s.lastBackup ? t("สำรองข้อมูลล่าสุดเกิน 30 ชั่วโมงแล้ว — ตรวจสอบ →") : t("ยังไม่มีไฟล์สำรองข้อมูล — สร้างตอนนี้ →")}
        </Link>
      )}

      <Card className="mt-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex overflow-hidden rounded-full border border-line text-sm">
            {(["revenue", "signups"] as const).map((k) => (
              <button key={k} onClick={() => setChart(k)} className={`h-9 px-3 ${chart === k ? "bg-fg text-bg" : ""}`}>
                {k === "revenue" ? t("รายรับรายเดือน") : t("ร้านสมัครใหม่รายเดือน")}
              </button>
            ))}
          </div>
          <Button variant="ghost" size="sm" onClick={() => setTable(!table)}>
            {table ? t("ดูกราฟ") : t("ดูเป็นตาราง")}
          </Button>
        </div>
        {table ? (
          <table className="w-full text-sm">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 font-medium">{t("เดือน")}</th>
                <th className="py-1 text-right font-medium">{t("รายรับ")}</th>
                <th className="py-1 text-right font-medium">{t("ร้านใหม่")}</th>
              </tr>
            </thead>
            <tbody>
              {series.map((r) => (
                <tr key={r.month} className="border-t border-line">
                  <td className="py-1">{label(r.month)}</td>
                  <td className="py-1 text-right tabular-nums">{baht(r.revenue)}</td>
                  <td className="py-1 text-right tabular-nums">{r.signups}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ColumnChart
            ariaLabel={chart === "revenue" ? t("รายรับรายเดือน") : t("ร้านสมัครใหม่รายเดือน")}
            formatValue={chart === "revenue" ? (v) => t("฿{0}", compact.format(v / 100)) : (v) => compact.format(v)}
            columns={series.map((r) => ({
              key: r.month,
              label: label(r.month),
              value: chart === "revenue" ? r.revenue : r.signups,
              detail: [label(r.month), t("รายรับ {0}", baht(r.revenue)), t("ร้านใหม่ {0}", r.signups)],
            }))}
          />
        )}
      </Card>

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
                  <span className="sr-only">
                    {t("เหลือ")} {daysLeft(it.paidUntil)} {t("วัน")}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
