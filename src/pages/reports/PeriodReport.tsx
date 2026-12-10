import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { baht } from "../../lib/format";
import { csvBaht, downloadCsv } from "../../lib/csv";
import { Button, Card, cx, Empty } from "../../components/ui";
import { ColumnChart } from "../../components/ColumnChart";
import { useBranches } from "../../components/BranchSwitch";
import { LOCALE, t } from "../../lib/i18n";
import { ROLE_LABELS, type Role } from "../../../shared/permissions";

type Row = {
  period: string;
  count: number;
  sales: number;
  discount: number;
  vat: number;
  refundCount: number;
  refunds: number;
  net: number;
  avgBill: number;
  voids: number;
  /** net sales of the period before (last month / last year) */
  prevNet: number;
  /** month view: net sales of the same month a year earlier */
  lastYearNet?: number;
};

/** Growth against an earlier period, or null when there is nothing to compare with. */
const growth = (now: number, before: number | undefined) => (before ? (now - before) / before : null);
const pctText = (g: number | null) => (g === null ? "—" : `${g > 0 ? "+" : ""}${(g * 100).toFixed(1)}%`);
function Change({ g }: { g: number | null }) {
  if (g === null) return <span className="text-muted">—</span>;
  return <span className={g >= 0 ? "text-ok" : "text-danger"}>{g >= 0 ? "▲" : "▼"} {pctText(g).replace("+", "")}</span>;
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const axisBaht = (satang: number) => t("฿{0}", compact.format(satang / 100));
const monthName = new Intl.DateTimeFormat(LOCALE, { month: "short", timeZone: "UTC" });
const monthLong = new Intl.DateTimeFormat(LOCALE, { month: "long", year: "numeric", timeZone: "UTC" });

const thisYear = () => new Date(Date.now() + 7 * 3600_000).getUTCFullYear();
/** "2026" → Thai shops read Buddhist-era years (2569) */
const yearLabel = (y: number | string) => (LOCALE.startsWith("th") ? `${Number(y) + 543}` : `${y}`);
const periodLabel = (p: string, long = false) =>
  p.length === 4 ? yearLabel(p) : long ? monthLong.format(Date.parse(`${p}-01`)) : monthName.format(Date.parse(`${p}-01`));

/** Sales by month (pick a year) or by year: the TOR's monthly / yearly sales report. */
export function PeriodReport({ group }: { group: "month" | "year" }) {
  const [year, setYear] = useState(thisYear());
  const { data: branchData } = useBranches();
  const multiBranch = (branchData?.branches.length ?? 0) > 1;
  const [allBranches, setAllBranches] = useState(false);
  const qs = new URLSearchParams({ group, year: String(year), ...(allBranches && multiBranch ? { branch: "all" } : {}) });
  const { data, isFetching, error } = useQuery({
    queryKey: ["reports", "periods", group, year, allBranches && multiBranch],
    queryFn: () => api.get<{ rows: Row[] }>(`/reports/periods?${qs}`),
    placeholderData: (p) => p,
  });
  const rows = data?.rows ?? [];
  const sum = (k: keyof Row) => rows.reduce((s, r) => s + (r[k] as number), 0);
  const total = { count: sum("count"), sales: sum("sales"), refunds: sum("refunds"), net: sum("net") };
  // the whole year against the year before (month view)
  const yearGrowth = group === "month" ? growth(total.net, sum("lastYearNet")) : null;
  const best = rows.reduce<Row | null>((b, r) => (r.net > (b?.net ?? 0) ? r : b), null);

  return (
    <div className={cx("space-y-5 transition-opacity", isFetching && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-3">
        {group === "month" && (
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="lg" onClick={() => setYear(year - 1)} aria-label={t("ปีก่อน")}>
              ‹
            </Button>
            <span className="min-w-24 text-center text-xl font-semibold">{t("ปี {0}", yearLabel(year))}</span>
            <Button variant="secondary" size="lg" disabled={year >= thisYear()} onClick={() => setYear(year + 1)} aria-label={t("ปีถัดไป")}>
              ›
            </Button>
          </div>
        )}
        {multiBranch && (
          <div className="flex overflow-hidden rounded-full border border-line text-sm">
            {[false, true].map((all) => (
              <button key={String(all)} onClick={() => setAllBranches(all)} className={cx("h-10 px-4", allBranches === all ? "bg-fg text-bg" : "")}>
                {all ? t("ทุกสาขา") : t("สาขานี้")}
              </button>
            ))}
          </div>
        )}
      </div>
      {error && <p className="text-danger">{error.message}</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label={group === "month" ? t("ยอดขายสุทธิทั้งปี") : t("ยอดขายสุทธิทั้งหมด")}
          value={baht(total.net)}
          sub={yearGrowth !== null ? t("เทียบปีก่อน {0}", pctText(yearGrowth)) : undefined}
        />
        <Tile label={t("จำนวนบิล")} value={total.count.toLocaleString(LOCALE)} />
        <Tile label={t("คืนสินค้า")} value={baht(total.refunds)} />
        <Tile label={group === "month" ? t("เดือนที่ขายดีที่สุด") : t("ปีที่ขายดีที่สุด")} value={best ? periodLabel(best.period, true) : "—"} sub={best ? baht(best.net) : undefined} />
      </div>

      <Card>
        <h2 className="mb-3 font-semibold">{group === "month" ? t("ยอดขายรายเดือน") : t("ยอดขายรายปี")}</h2>
        {!total.count ? (
          <Empty>{t("ไม่มียอดขายในช่วงนี้")}</Empty>
        ) : (
          <ColumnChart
            ariaLabel={group === "month" ? t("ยอดขายรายเดือน") : t("ยอดขายรายปี")}
            formatValue={axisBaht}
            columns={rows.map((r) => ({
              key: r.period,
              label: periodLabel(r.period),
              value: r.net,
              detail: [periodLabel(r.period, true), t("ยอดขายสุทธิ {0}", baht(r.net)), t("{0} บิล", r.count)],
            }))}
          />
        )}
      </Card>

      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-left text-muted">
            <tr>
              <th className="p-3">{group === "month" ? t("เดือน") : t("ปี")}</th>
              <th className="p-3 text-right">{t("บิล")}</th>
              <th className="p-3 text-right">{t("ยอดขาย")}</th>
              <th className="p-3 text-right">{t("ส่วนลด")}</th>
              <th className="p-3 text-right">{t("คืนสินค้า")}</th>
              <th className="p-3 text-right">{t("ยอดสุทธิ")}</th>
              <th className="p-3 text-right">{group === "month" ? t("เทียบเดือนก่อน") : t("เทียบปีก่อน")}</th>
              {group === "month" && <th className="p-3 text-right">{t("เทียบเดือนเดียวกันปีก่อน")}</th>}
              <th className="p-3 text-right">{t("เฉลี่ย/บิล")}</th>
              <th className="p-3 text-right">{t("ยกเลิก")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line tabular-nums">
            {rows.map((r) => (
              <tr key={r.period} className={r.count ? "" : "text-muted"}>
                <td className="p-3">{periodLabel(r.period, true)}</td>
                <td className="p-3 text-right">{r.count.toLocaleString(LOCALE)}</td>
                <td className="p-3 text-right">{baht(r.sales)}</td>
                <td className="p-3 text-right">{baht(r.discount)}</td>
                <td className="p-3 text-right">{r.refunds ? `-${baht(r.refunds)}` : "—"}</td>
                <td className="p-3 text-right font-semibold">{baht(r.net)}</td>
                <td className="p-3 text-right">
                  <Change g={growth(r.net, r.prevNet)} />
                </td>
                {group === "month" && (
                  <td className="p-3 text-right">
                    <Change g={growth(r.net, r.lastYearNet)} />
                  </td>
                )}
                <td className="p-3 text-right">{baht(r.avgBill)}</td>
                <td className="p-3 text-right">{r.voids || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Button
        variant="secondary"
        onClick={() =>
          downloadCsv(
            `sales_${group === "month" ? year : "yearly"}.csv`,
            [
              group === "month" ? t("เดือน") : t("ปี"),
              t("บิล"),
              t("ยอดขาย"),
              t("ส่วนลด"),
              "VAT",
              t("คืนสินค้า"),
              t("ยอดสุทธิ"),
              group === "month" ? t("เทียบเดือนก่อน") : t("เทียบปีก่อน"),
              ...(group === "month" ? [t("เทียบเดือนเดียวกันปีก่อน")] : []),
              t("เฉลี่ย/บิล"),
              t("ยกเลิก"),
            ],
            rows.map((r) => [
              r.period,
              r.count,
              csvBaht(r.sales),
              csvBaht(r.discount),
              csvBaht(r.vat),
              csvBaht(r.refunds),
              csvBaht(r.net),
              pctText(growth(r.net, r.prevNet)),
              ...(group === "month" ? [pctText(growth(r.net, r.lastYearNet))] : []),
              csvBaht(r.avgBill),
              r.voids,
            ]),
          )
        }
      >
        {t("ส่งออก CSV")}
      </Button>
    </div>
  );
}

export type StaffRow = {
  name: string;
  role: string | null;
  orders: number;
  sales: number;
  avgBill: number;
  voids: number;
  discounts: number;
  discountAmount: number;
  serviceQty: number;
  serviceAmount: number;
};

/** The TOR's "sales staff performance": bills each employee opened, sales, voids, discounts given and services performed. */
export function StaffPerformance({ rows, fileBase }: { rows: StaffRow[]; fileBase: string }) {
  const top = rows[0]?.sales ?? 0;
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">👥 {t("ผลงานพนักงานขาย")}</h2>
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            downloadCsv(
              `${fileBase}_staff.csv`,
              [t("พนักงาน"), t("ตำแหน่ง"), t("บิลที่เปิด"), t("ยอดขาย"), t("เฉลี่ย/บิล"), t("บิลที่ยกเลิก"), t("บิลที่ให้ส่วนลด"), t("ยอดส่วนลดที่ให้"), t("งานบริการ (รายการ)"), t("ยอดงานบริการ")],
              rows.map((r) => [
                r.name,
                r.role ? t(ROLE_LABELS[r.role as Role] ?? r.role) : "",
                r.orders,
                csvBaht(r.sales),
                csvBaht(r.avgBill),
                r.voids,
                r.discounts,
                csvBaht(r.discountAmount),
                r.serviceQty,
                csvBaht(r.serviceAmount),
              ]),
            )
          }
        >
          {t("ส่งออก CSV")}
        </Button>
      </div>
      <p className="mb-3 text-xs text-muted">{t("นับจากคนที่เปิดบิล (รับออเดอร์) — ส่วน “พนักงานรับชำระ” ด้านบนนับจากคนที่กดรับเงิน")}</p>
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={i}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium">
                {i === 0 && "🏆 "}
                {r.name}
                {r.role && <span className="ml-2 text-xs text-muted">{t(ROLE_LABELS[r.role as Role] ?? r.role)}</span>}
              </span>
              <span className="tabular-nums font-semibold">{baht(r.sales)}</span>
            </div>
            <div className="my-1 h-2 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-chart-1" style={{ width: `${top ? (r.sales / top) * 100 : 0}%` }} />
            </div>
            <div className="text-xs text-muted">
              {t("{0} บิล · เฉลี่ย {1}/บิล", r.orders, baht(r.avgBill))}
              {r.voids > 0 && ` · ${t("ยกเลิก {0} บิล", r.voids)}`}
              {r.discounts > 0 && ` · ${t("ให้ส่วนลด {0} บิล ({1})", r.discounts, baht(r.discountAmount))}`}
              {r.serviceQty > 0 && ` · ${t("งานบริการ {0} รายการ ({1})", r.serviceQty, baht(r.serviceAmount))}`}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card>
      <div className="text-sm text-muted">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </Card>
  );
}
