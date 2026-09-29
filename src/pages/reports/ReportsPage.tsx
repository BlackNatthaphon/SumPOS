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

interface Summary {
  totals: { orders: number; subtotal: number; discount: number; serviceCharge: number; voidCount: number; voidAmount: number };
  pnl: Pnl;
  byMethod: { method: keyof typeof PAY_LABEL; count: number; amount: number }[];
  byChannel: { name: string; count: number; amount: number; gp: number }[];
  daily: { day: string; count: number; amount: number; netSales: number; gp: number; cogs: number }[];
  hourly: { hour: number; count: number; amount: number }[];
  byProduct: { productId: string; name: string; qty: number; amount: number }[];
  byCategory: { name: string; qty: number; amount: number }[];
  byStaff: { name: string; count: number; amount: number }[];
  shrinkage: { type: "waste" | "adjust" | "count"; cost: number }[];
  expenses: { category: string; amount: number; count: number }[];
  purchases: { amount: number; count: number };
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const axisBaht = (satang: number) => `฿${compact.format(satang / 100)}`;
const pct = (n: number | null) => (n === null ? "—" : `${(n * 100).toFixed(1)}%`);
const shortDay = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", timeZone: "UTC" });
const SHRINK_LABEL = { waste: "ของเสีย", adjust: "ปรับยอด", count: "ส่วนต่างตรวจนับ" };

export function ReportsPage() {
  const [range, setRange] = useState<Range>(PRESETS.find((p) => p.key === "7d")!.range());
  const [showTable, setShowTable] = useState(false);
  const [allProducts, setAllProducts] = useState(false);
  const { data: tenant } = useTenant();
  const qs = new URLSearchParams({ from: range.from, to: range.to });
  const { data: s, isFetching, error } = useQuery({
    queryKey: ["reports", range],
    queryFn: () => api.get<Summary>(`/reports/summary?${qs}`),
    placeholderData: (p) => p,
  });

  const fileBase = `${tenant?.slug ?? "report"}_${range.from}_${range.to}`;
  const exportOrders = async () => {
    const { orders } = await api.get<{ orders: Record<string, string | number | null>[] }>(`/reports/orders?${qs}`);
    downloadCsv(
      `${fileBase}_bills.csv`,
      ["เลขที่ใบเสร็จ", "ออเดอร์", "สถานะ", "เวลาเปิด", "เวลาชำระ", "ช่องทาง", "โต๊ะ", "ยอดก่อนส่วนลด", "ส่วนลด", "Service", "VAT", "ยอดสุทธิ", "GP", "ชำระโดย", "เหตุผลยกเลิก"],
      orders.map((o) => [
        o.receiptNo, o.orderNo, o.status === "paid" ? "ชำระแล้ว" : "ยกเลิก", fmtDateTime(Number(o.createdAt)), o.paidAt ? fmtDateTime(Number(o.paidAt)) : "",
        o.channel, o.table, csvBaht(Number(o.subtotal)), csvBaht(Number(o.discount)), csvBaht(Number(o.serviceCharge)), csvBaht(Number(o.vat)),
        csvBaht(Number(o.total)), csvBaht(Number(o.gp)), o.method, o.voidReason,
      ]),
    );
  };

  const days = s ? bkkDays(range.from, range.to).map((d) => ({ day: d, ...(s.daily.find((x) => x.day === d) ?? { count: 0, amount: 0, netSales: 0, gp: 0, cogs: 0 }) })) : [];

  return (
    <>
      <PageHeader title="รายงาน" />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <DateRange value={range} onChange={setRange} />
        {isFetching && <span className="text-sm text-muted">กำลังโหลด…</span>}
      </div>
      {error && <p className="text-danger">{error.message}</p>}

      {s && (
        <div className={cx("space-y-5 transition-opacity", isFetching && "opacity-60")}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Tile label="ยอดขาย (รวม VAT)" value={baht(s.pnl.sales)} />
            <Tile label="จำนวนบิล" value={s.totals.orders.toLocaleString("th-TH")} sub={s.totals.voidCount ? `ยกเลิก ${s.totals.voidCount} บิล` : undefined} />
            <Tile label="เฉลี่ยต่อบิล" value={baht(s.totals.orders ? Math.round(s.pnl.sales / s.totals.orders) : 0)} />
            <Tile label="กำไรขั้นต้น" value={baht(s.pnl.grossProfit)} sub={`${pct(s.pnl.grossMargin)} ของยอดขายสุทธิ`} />
            <Tile label="กำไรสุทธิ" value={baht(s.pnl.netProfit)} sub={`${pct(s.pnl.netMargin)} ของยอดขายสุทธิ`} tone={s.pnl.netProfit < 0 ? "danger" : undefined} />
          </div>

          <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
            <Card>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="font-semibold">{days.length > 1 ? "ยอดขายรายวัน" : "ยอดขายตามชั่วโมง"}</h2>
                <Button variant="ghost" size="sm" onClick={() => setShowTable(!showTable)}>
                  {showTable ? "ดูกราฟ" : "ดูเป็นตาราง"}
                </Button>
              </div>
              {s.totals.orders === 0 ? (
                <Empty>ไม่มียอดขายในช่วงนี้</Empty>
              ) : showTable ? (
                <DailyTable days={days} />
              ) : days.length > 1 ? (
                <ColumnChart
                  ariaLabel="ยอดขายรายวัน"
                  formatValue={axisBaht}
                  columns={days.map((d) => ({
                    key: d.day,
                    label: shortDay.format(Date.parse(d.day)),
                    value: d.amount,
                    detail: [shortDay.format(Date.parse(d.day)), `ยอดขาย ${baht(d.amount)}`, `${d.count} บิล`],
                  }))}
                />
              ) : (
                <HourlyChart hourly={s.hourly} />
              )}
            </Card>

            <Card>
              <h2 className="mb-3 font-semibold">กำไร-ขาดทุน</h2>
              <Statement pnl={s.pnl} />
            </Card>
          </div>

          {days.length > 1 && s.totals.orders > 0 && (
            <Card>
              <h2 className="mb-3 font-semibold">ช่วงเวลาขายดี (รวมทุกวัน)</h2>
              <HourlyChart hourly={s.hourly} />
            </Card>
          )}

          <div className="grid gap-5 md:grid-cols-2">
            <Breakdown
              title="ช่องทางขาย"
              rows={s.byChannel.map((c) => ({ label: c.name, value: c.amount, sub: `${c.count} บิล${c.gp ? ` · GP ${baht(c.gp)}` : ""}` }))}
            />
            <Breakdown title="วิธีชำระเงิน" rows={s.byMethod.map((m) => ({ label: PAY_LABEL[m.method] ?? m.method, value: m.amount, sub: `${m.count} บิล` }))} />
            <Breakdown title="หมวดหมู่" note="ยอดก่อนส่วนลดท้ายบิล" rows={s.byCategory.map((c) => ({ label: c.name, value: c.amount, sub: `${c.qty} รายการ` }))} />
            <Breakdown title="พนักงานรับชำระ" rows={s.byStaff.map((x) => ({ label: x.name, value: x.amount, sub: `${x.count} บิล` }))} />
          </div>

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">เมนูขายดี</h2>
              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => downloadCsv(`${fileBase}_menu.csv`, ["เมนู", "จำนวน", "ยอดขาย (ก่อนส่วนลดท้ายบิล)"], s.byProduct.map((p) => [p.name, p.qty, csvBaht(p.amount)]))}
                >
                  ส่งออก CSV
                </Button>
              </div>
            </div>
            <BarTable rows={(allProducts ? s.byProduct : s.byProduct.slice(0, 10)).map((p) => ({ label: p.name, value: p.amount, sub: `${p.qty} ที่` }))} />
            {s.byProduct.length > 10 && (
              <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAllProducts(!allProducts)}>
                {allProducts ? "แสดง 10 อันดับ" : `แสดงทั้งหมด (${s.byProduct.length})`}
              </Button>
            )}
          </Card>

          <div className="grid gap-5 md:grid-cols-2">
            <Breakdown title="ค่าใช้จ่าย" rows={s.expenses.map((e) => ({ label: e.category, value: e.amount, sub: `${e.count} รายการ` }))} empty="ยังไม่มีค่าใช้จ่ายในช่วงนี้" />
            <Card>
              <h2 className="mb-3 font-semibold">สต็อก</h2>
              <div className="space-y-2 text-sm">
                <Line l={`ซื้อวัตถุดิบเข้า (${s.purchases.count} บิล)`} r={baht(s.purchases.amount)} />
                {s.shrinkage.map((x) => (
                  <Line key={x.type} l={SHRINK_LABEL[x.type]} r={x.cost >= 0 ? `-${baht(x.cost)}` : `+${baht(-x.cost)}`} />
                ))}
                <p className="pt-2 text-xs text-muted">ค่าซื้อวัตถุดิบไม่นับเป็นค่าใช้จ่ายในงบ เพราะคิดเป็นต้นทุนเมื่อขายออกไปแล้ว (COGS)</p>
              </div>
            </Card>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={exportOrders}>
              ส่งออกรายการบิล (CSV)
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                downloadCsv(
                  `${fileBase}_daily.csv`,
                  ["วันที่", "บิล", "ยอดขาย (รวม VAT)", "ยอดขายสุทธิ (ไม่รวม VAT)", "ต้นทุนวัตถุดิบ", "GP", "กำไรขั้นต้น"],
                  days.map((d) => [d.day, d.count, csvBaht(d.amount), csvBaht(d.netSales), csvBaht(d.cogs), csvBaht(d.gp), csvBaht(d.netSales - d.cogs - d.gp)]),
                )
              }
            >
              ส่งออกสรุปรายวัน (CSV)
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
      <Line l="ยอดขาย (รวม VAT)" r={baht(pnl.sales)} />
      <Line l="หัก VAT ขาย" r={neg(pnl.vat)} indent />
      <Line l="ยอดขายสุทธิ" r={baht(pnl.netSales)} bold />
      <Line l="ต้นทุนวัตถุดิบ (ตามสูตร)" r={neg(pnl.cogs)} indent />
      <Line l="ค่า GP Delivery" r={neg(pnl.gp)} indent />
      <div className="border-t border-line pt-1.5">
        <Line l="กำไรขั้นต้น" r={baht(pnl.grossProfit)} bold />
      </div>
      <Line l="ของเสีย / ส่วนต่างสต็อก" r={pnl.shrinkage >= 0 ? neg(pnl.shrinkage) : `+${baht(-pnl.shrinkage)}`} indent />
      <Line l="ค่าใช้จ่ายดำเนินงาน" r={neg(pnl.expenses)} indent />
      <div className="border-t border-line pt-1.5">
        <Line l="กำไรสุทธิ" r={baht(pnl.netProfit)} bold />
      </div>
      {pnl.sales > 0 && pnl.cogs === 0 && <p className="pt-2 text-xs text-warn">ต้นทุนเป็น 0 — ตั้งสูตรอาหารและรับของเข้าสต็อกเพื่อให้คำนวณกำไรได้จริง</p>}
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
      ariaLabel="ยอดขายตามชั่วโมง"
      formatValue={axisBaht}
      columns={hours.map((h) => {
        const x = hourly.find((y) => y.hour === h);
        return {
          key: String(h),
          label: `${String(h).padStart(2, "0")}:00`,
          value: x?.amount ?? 0,
          detail: [`${String(h).padStart(2, "0")}:00–${String(h).padStart(2, "0")}:59`, `ยอดขาย ${baht(x?.amount ?? 0)}`, `${x?.count ?? 0} บิล`],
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
            <th className="py-2">วันที่</th>
            <th className="py-2 text-right">บิล</th>
            <th className="py-2 text-right">ยอดขาย</th>
            <th className="py-2 text-right">ต้นทุน</th>
            <th className="py-2 text-right">กำไรขั้นต้น</th>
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

function Breakdown({ title, rows, note, empty = "ไม่มีข้อมูล" }: { title: string; rows: Row[]; note?: string; empty?: string }) {
  return (
    <Card>
      <h2 className="font-semibold">{title}</h2>
      {note && <p className="text-xs text-muted">{note}</p>}
      <div className="mt-3">{rows.length ? <BarTable rows={rows} /> : <p className="text-sm text-muted">{empty}</p>}</div>
    </Card>
  );
}
