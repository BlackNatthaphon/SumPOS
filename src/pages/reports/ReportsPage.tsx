import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { bkkDays } from "../../../shared/time";
import type { Pnl } from "../../../shared/reports";
import { api } from "../../lib/api";
import { baht, fmtDateTime, PAY_LABEL } from "../../lib/format";
import { csvBaht, downloadCsv } from "../../lib/csv";
import { useTenant } from "../../lib/auth";
import { Button, Card, cx, Empty, PageHeader } from "../../components/ui";
import { ColumnChart } from "../../components/ColumnChart";
import { DateRange, PRESETS, type Range } from "../../components/DateRange";
import { t, LOCALE } from "../../lib/i18n";
import { useBranches } from "../../components/BranchSwitch";
import { DeliveryRecon } from "./DeliveryRecon";
import { PeriodReport, StaffPerformance } from "./PeriodReport";

interface Summary {
  totals: { orders: number; subtotal: number; discount: number; promoDiscount: number; loyaltyDiscount: number; serviceCharge: number; voidCount: number; voidAmount: number; refundCount?: number; refundAmount?: number };
  staffPerformance?: { name: string; role: string | null; orders: number; sales: number; avgBill: number; voids: number }[];
  pnl: Pnl;
  byBranch: { name: string; count: number; amount: number }[];
  byMethod: { method: keyof typeof PAY_LABEL; count: number; amount: number }[];
  byChannel: { name: string; count: number; amount: number; gp: number }[];
  daily: { day: string; count: number; amount: number; netSales: number; gp: number; cogs: number }[];
  hourly: { hour: number; count: number; amount: number }[];
  byProduct: { productId: string; name: string; qty: number; amount: number }[];
  byCategory: { name: string | null; qty: number; amount: number }[];
  byStaff: { name: string; count: number; amount: number }[];
  shrinkage: { type: "waste" | "adjust" | "count"; cost: number }[];
  expenses: { category: string; amount: number; count: number }[];
  purchases: { amount: number; count: number };
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const axisBaht = (satang: number) => t("฿{0}", compact.format(satang / 100));
const pct = (n: number | null) => (n === null ? "—" : `${(n * 100).toFixed(1)}%`);
const shortDay = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", timeZone: "UTC" });
const SHRINK_LABEL = { waste: t("ของเสีย"), adjust: t("ปรับยอด"), count: t("ส่วนต่างตรวจนับ") };

export function ReportsPage() {
  const [mode, setMode] = useState<"range" | "month" | "year">("range");
  const MODES = [
    ["range", t("📅 รายวัน / เลือกช่วง")],
    ["month", t("🗓️ รายเดือน")],
    ["year", t("📆 รายปี")],
  ] as const;
  return (
    <>
      <PageHeader title={t("รายงาน")} />
      <div className="mb-5 grid grid-cols-3 gap-2 sm:inline-grid">
        {MODES.map(([k, label]) => (
          <button key={k} onClick={() => setMode(k)} className={cx("h-12 rounded-xl border px-4 font-medium", mode === k ? "border-brand bg-brand text-brand-fg" : "border-line bg-surface")}>
            {label}
          </button>
        ))}
      </div>
      {mode === "range" ? <RangeReport /> : <PeriodReport group={mode} />}
    </>
  );
}

function RangeReport() {
  const [range, setRange] = useState<Range>(PRESETS.find((p) => p.key === "7d")!.range());
  const [showTable, setShowTable] = useState(false);
  const [allProducts, setAllProducts] = useState(false);
  const { data: tenant } = useTenant();
  const { data: branchData } = useBranches();
  const multiBranch = (branchData?.branches.length ?? 0) > 1;
  const [allBranches, setAllBranches] = useState(false);
  const qs = new URLSearchParams({ from: range.from, to: range.to, ...(allBranches && multiBranch ? { branch: "all" } : {}) });
  const { data: s, isFetching, error } = useQuery({
    queryKey: ["reports", range, allBranches && multiBranch],
    queryFn: () => api.get<Summary>(`/reports/summary?${qs}`),
    placeholderData: (p) => p,
  });

  const fileBase = `${tenant?.slug ?? "report"}_${range.from}_${range.to}`;
  const exportOrders = async () => {
    const { orders } = await api.get<{ orders: Record<string, string | number | null>[] }>(`/reports/orders?${qs}`);
    downloadCsv(
      `${fileBase}_bills.csv`,
      [t("สาขา"), t("เลขที่ใบเสร็จ"), t("ออเดอร์"), t("สถานะ"), t("เวลาเปิด"), t("เวลาชำระ"), t("ช่องทาง"), t("โต๊ะ"), t("ยอดก่อนส่วนลด"), t("โปรโมชัน"), t("ส่วนลด"), "Service", "VAT", t("ยอดสุทธิ"), "GP", t("ชำระโดย"), t("เหตุผลยกเลิก")],
      orders.map((o) => [
        o.branch, o.receiptNo, o.orderNo, o.status === "paid" ? t("ชำระแล้ว") : t("ยกเลิก"), fmtDateTime(Number(o.createdAt)), o.paidAt ? fmtDateTime(Number(o.paidAt)) : "",
        o.channel, o.table, csvBaht(Number(o.subtotal)), csvBaht(Number(o.promoDiscount ?? 0)), csvBaht(Number(o.discount)), csvBaht(Number(o.serviceCharge)), csvBaht(Number(o.vat)),
        csvBaht(Number(o.total)), csvBaht(Number(o.gp)), o.method, o.voidReason,
      ]),
    );
  };

  const days = s ? bkkDays(range.from, range.to).map((d) => ({ day: d, ...(s.daily.find((x) => x.day === d) ?? { count: 0, amount: 0, netSales: 0, gp: 0, cogs: 0 }) })) : [];

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <DateRange value={range} onChange={setRange} />
        <div className="flex items-center gap-3">
          {isFetching && <span className="text-sm text-muted">{t("กำลังโหลด…")}</span>}
          {multiBranch && (
            <div className="flex overflow-hidden rounded-full border border-line text-sm">
              {[false, true].map((all) => (
                <button key={String(all)} onClick={() => setAllBranches(all)} className={cx("h-9 px-3", allBranches === all ? "bg-fg text-bg" : "")}>
                  {all ? t("ทุกสาขา") : t("สาขานี้")}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {error && <p className="text-danger">{error.message}</p>}

      {s && (
        <div className={cx("space-y-5 transition-opacity", isFetching && "opacity-60")}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Tile label={t("ยอดขาย (รวม VAT)")} value={baht(s.pnl.sales)} sub={s.totals.refundAmount ? t("หักคืนสินค้า {0} ({1} ครั้ง)", baht(s.totals.refundAmount), s.totals.refundCount ?? 0) : undefined} />
            <Tile label={t("จำนวนบิล")} value={s.totals.orders.toLocaleString(LOCALE)} sub={s.totals.voidCount ? t("ยกเลิก {0} บิล", s.totals.voidCount) : undefined} />
            <Tile label={t("เฉลี่ยต่อบิล")} value={baht(s.totals.orders ? Math.round(s.pnl.sales / s.totals.orders) : 0)} />
            <Tile label={t("กำไรขั้นต้น")} value={baht(s.pnl.grossProfit)} sub={t("{0} ของยอดขายสุทธิ", pct(s.pnl.grossMargin))} />
            <Tile label={t("กำไรสุทธิ")} value={baht(s.pnl.netProfit)} sub={t("{0} ของยอดขายสุทธิ", pct(s.pnl.netMargin))} tone={s.pnl.netProfit < 0 ? "danger" : undefined} />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_22rem]">
            <Card>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="font-semibold">{days.length > 1 ? t("ยอดขายรายวัน") : t("ยอดขายตามชั่วโมง")}</h2>
                <Button variant="ghost" size="sm" onClick={() => setShowTable(!showTable)}>
                  {showTable ? t("ดูกราฟ") : t("ดูเป็นตาราง")}
                </Button>
              </div>
              {s.totals.orders === 0 ? (
                <Empty>{t("ไม่มียอดขายในช่วงนี้")}</Empty>
              ) : showTable ? (
                <DailyTable days={days} />
              ) : days.length > 1 ? (
                <ColumnChart
                  ariaLabel={t("ยอดขายรายวัน")}
                  formatValue={axisBaht}
                  columns={days.map((d) => ({
                    key: d.day,
                    label: shortDay.format(Date.parse(d.day)),
                    value: d.amount,
                    detail: [shortDay.format(Date.parse(d.day)), t("ยอดขาย {0}", baht(d.amount)), t("{0} บิล", d.count)],
                  }))}
                />
              ) : (
                <HourlyChart hourly={s.hourly} />
              )}
            </Card>

            <Card>
              <h2 className="mb-3 font-semibold">{t("กำไร-ขาดทุน")}</h2>
              <Statement pnl={s.pnl} />
            </Card>
          </div>

          {days.length > 1 && s.totals.orders > 0 && (
            <Card>
              <h2 className="mb-3 font-semibold">{t("ช่วงเวลาขายดี (รวมทุกวัน)")}</h2>
              <HourlyChart hourly={s.hourly} />
            </Card>
          )}

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {allBranches && multiBranch && (
              <Breakdown title={t("เปรียบเทียบสาขา")} rows={s.byBranch.map((b) => ({ label: b.name, value: b.amount, sub: t("{0} บิล", b.count) }))} />
            )}
            {(s.totals.promoDiscount > 0 || s.totals.discount > 0 || s.totals.loyaltyDiscount > 0) && (
              <Breakdown
                title={t("ส่วนลดที่ให้ไป")}
                rows={[
                  { label: t("โปรโมชัน / คูปอง"), value: s.totals.promoDiscount, sub: "" },
                  { label: t("ส่วนลดโดยพนักงาน"), value: s.totals.discount, sub: "" },
                  { label: t("แลกแต้มสมาชิก"), value: s.totals.loyaltyDiscount, sub: "" },
                ].filter((r) => r.value > 0)}
              />
            )}
            <Breakdown
              title={t("ช่องทางขาย")}
              rows={s.byChannel.map((c) => ({ label: c.name, value: c.amount, sub: t("{0} บิล{1}", c.count, c.gp ? ` · GP ${baht(c.gp)}` : "") }))}
            />
            <Breakdown title={t("วิธีชำระเงิน")} rows={s.byMethod.map((m) => ({ label: PAY_LABEL[m.method] ?? m.method, value: m.amount, sub: t("{0} บิล", m.count) }))} />
            <Breakdown title={t("หมวดหมู่")} note={t("ยอดก่อนส่วนลดท้ายบิล")} rows={s.byCategory.map((c) => ({ label: c.name ?? t("ไม่มีหมวด"), value: c.amount, sub: t("{0} รายการ", c.qty) }))} />
            <Breakdown title={t("พนักงานรับชำระ")} rows={s.byStaff.map((x) => ({ label: x.name, value: x.amount, sub: t("{0} บิล", x.count) }))} />
          </div>

          {!!s.staffPerformance?.length && <StaffPerformance rows={s.staffPerformance} fileBase={fileBase} />}

          <DeliveryRecon qs={qs} fileBase={fileBase} />

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{t("เมนูขายดี")}</h2>
              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => downloadCsv(`${fileBase}_menu.csv`, [t("เมนู"), t("จำนวน"), t("ยอดขาย (ก่อนส่วนลดท้ายบิล)")], s.byProduct.map((p) => [p.name, p.qty, csvBaht(p.amount)]))}
                >
                  {t("ส่งออก CSV")}
                </Button>
              </div>
            </div>
            <BarTable rows={(allProducts ? s.byProduct : s.byProduct.slice(0, 10)).map((p) => ({ label: p.name, value: p.amount, sub: t("{0} ที่", p.qty) }))} />
            {s.byProduct.length > 10 && (
              <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAllProducts(!allProducts)}>
                {allProducts ? t("แสดง 10 อันดับ") : t("แสดงทั้งหมด ({0})", s.byProduct.length)}
              </Button>
            )}
          </Card>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Breakdown title={t("ค่าใช้จ่าย")} rows={s.expenses.map((e) => ({ label: e.category, value: e.amount, sub: t("{0} รายการ", e.count) }))} empty={t("ยังไม่มีค่าใช้จ่ายในช่วงนี้")} />
            <Card>
              <h2 className="mb-3 font-semibold">{t("สต็อก")}</h2>
              <div className="space-y-2 text-sm">
                <Line l={t("ซื้อวัตถุดิบเข้า ({0} บิล)", s.purchases.count)} r={baht(s.purchases.amount)} />
                {s.shrinkage.map((x) => (
                  <Line key={x.type} l={SHRINK_LABEL[x.type]} r={x.cost >= 0 ? `-${baht(x.cost)}` : `+${baht(-x.cost)}`} />
                ))}
                <p className="pt-2 text-xs text-muted">{t("ค่าซื้อวัตถุดิบไม่นับเป็นค่าใช้จ่ายในงบ เพราะคิดเป็นต้นทุนเมื่อขายออกไปแล้ว (COGS)")}</p>
              </div>
            </Card>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={exportOrders}>
              {t("ส่งออกรายการบิล (CSV)")}
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                downloadCsv(
                  `${fileBase}_daily.csv`,
                  [t("วันที่"), t("บิล"), t("ยอดขาย (รวม VAT)"), t("ยอดขายสุทธิ (ไม่รวม VAT)"), t("ต้นทุนวัตถุดิบ"), "GP", t("กำไรขั้นต้น")],
                  days.map((d) => [d.day, d.count, csvBaht(d.amount), csvBaht(d.netSales), csvBaht(d.cogs), csvBaht(d.gp), csvBaht(d.netSales - d.cogs - d.gp)]),
                )
              }
            >
              {t("ส่งออกสรุปรายวัน (CSV)")}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "danger" }) {
  return (
    <Card>
      <div className="text-sm text-muted">{label}</div>
      <div className={cx("mt-1 text-2xl font-semibold", tone === "danger" && "text-danger")}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </Card>
  );
}

function Line({ l, r, bold, indent }: { l: ReactNode; r: string; bold?: boolean; indent?: boolean }) {
  return (
    <div className={cx("flex justify-between gap-3", bold && "font-semibold", indent && "pl-3 text-muted")}>
      <span>{l}</span>
      <span className="tabular-nums">{r}</span>
    </div>
  );
}

function Statement({ pnl }: { pnl: Pnl }) {
  const neg = (n: number) => (n ? `-${baht(n)}` : baht(0));
  return (
    <div className="space-y-1.5 text-sm">
      <Line l={t("ยอดขาย (รวม VAT)")} r={baht(pnl.sales)} />
      <Line l={t("หัก VAT ขาย")} r={neg(pnl.vat)} indent />
      <Line l={t("ยอดขายสุทธิ")} r={baht(pnl.netSales)} bold />
      <Line l={t("ต้นทุนวัตถุดิบ (ตามสูตร)")} r={neg(pnl.cogs)} indent />
      <Line l={t("ค่า GP Delivery")} r={neg(pnl.gp)} indent />
      <div className="border-t border-line pt-1.5">
        <Line l={t("กำไรขั้นต้น")} r={baht(pnl.grossProfit)} bold />
      </div>
      <Line l={t("ของเสีย / ส่วนต่างสต็อก")} r={pnl.shrinkage >= 0 ? neg(pnl.shrinkage) : `+${baht(-pnl.shrinkage)}`} indent />
      <Line l={t("ค่าใช้จ่ายดำเนินงาน")} r={neg(pnl.expenses)} indent />
      <div className="border-t border-line pt-1.5">
        <Line l={t("กำไรสุทธิ")} r={baht(pnl.netProfit)} bold />
      </div>
      {pnl.sales > 0 && pnl.cogs === 0 && <p className="pt-2 text-xs text-warn">{t("ต้นทุนเป็น 0 — ตั้งสูตรอาหารและรับของเข้าสต็อกเพื่อให้คำนวณกำไรได้จริง")}</p>}
    </div>
  );
}

function HourlyChart({ hourly }: { hourly: Summary["hourly"] }) {
  const used = hourly.map((h) => h.hour);
  const from = Math.min(...used, 10);
  const to = Math.max(...used, 20);
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return (
    <ColumnChart
      ariaLabel={t("ยอดขายตามชั่วโมง")}
      formatValue={axisBaht}
      columns={hours.map((h) => {
        const x = hourly.find((y) => y.hour === h);
        return {
          key: String(h),
          label: `${String(h).padStart(2, "0")}:00`,
          value: x?.amount ?? 0,
          detail: [`${String(h).padStart(2, "0")}:00–${String(h).padStart(2, "0")}:59`, t("ยอดขาย {0}", baht(x?.amount ?? 0)), t("{0} บิล", x?.count ?? 0)],
        };
      })}
    />
  );
}

function DailyTable({ days }: { days: { day: string; count: number; amount: number; netSales: number; cogs: number; gp: number }[] }) {
  return (
    <div className="max-h-80 overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-surface text-left text-muted">
          <tr>
            <th className="py-2">{t("วันที่")}</th>
            <th className="py-2 text-right">{t("บิล")}</th>
            <th className="py-2 text-right">{t("ยอดขาย")}</th>
            <th className="py-2 text-right">{t("ต้นทุน")}</th>
            <th className="py-2 text-right">{t("กำไรขั้นต้น")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line tabular-nums">
          {days.map((d) => (
            <tr key={d.day}>
              <td className="py-1.5">{shortDay.format(Date.parse(d.day))}</td>
              <td className="py-1.5 text-right">{d.count}</td>
              <td className="py-1.5 text-right">{baht(d.amount)}</td>
              <td className="py-1.5 text-right">{baht(d.cogs)}</td>
              <td className="py-1.5 text-right">{baht(d.netSales - d.cogs - d.gp)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Row = { label: string; value: number; sub?: string };

/** Ranked rows with an in-cell bar; the number stays in text ink, the bar carries magnitude. */
function BarTable({ rows }: { rows: Row[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => (
        <li key={`${r.label}-${i}`} className="text-sm">
          <div className="flex justify-between gap-3">
            <span className="truncate">{r.label}</span>
            <span className="shrink-0 tabular-nums">
              {baht(r.value)} {r.sub && <span className="text-xs text-muted">· {r.sub}</span>}
            </span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-surface-2">
            <div className="h-1.5 rounded-full bg-chart-1" style={{ width: `${Math.max(1, (r.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Breakdown({ title, rows, note, empty = t("ไม่มีข้อมูล") }: { title: string; rows: Row[]; note?: string; empty?: string }) {
  return (
    <Card>
      <h2 className="font-semibold">{title}</h2>
      {note && <p className="text-xs text-muted">{note}</p>}
      <div className="mt-3">{rows.length ? <BarTable rows={rows} /> : <p className="text-sm text-muted">{empty}</p>}</div>
    </Card>
  );
}
