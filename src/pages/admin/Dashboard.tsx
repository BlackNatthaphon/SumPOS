import { Link } from "react-router";
import { useCan, useMe } from "../../lib/auth";
import { useTodayOrders } from "../../lib/queries";
import { baht } from "../../lib/format";
import { Card, PageHeader } from "../../components/ui";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { fmtQty } from "../stock/stockShared";
import { t, LOCALE } from "../../lib/i18n";

export function Dashboard() {
  const can = useCan();
  const { data: me } = useMe();
  const { data: orders } = useTodayOrders();

  const paid = orders?.filter((o) => o.status === "paid") ?? [];
  const sales = paid.reduce((s, o) => s + o.total, 0);
  const open = orders?.filter((o) => o.status === "open").length ?? 0;

  const stats = [
    { label: t("ยอดขายวันนี้"), value: baht(sales) },
    { label: t("จำนวนบิล"), value: paid.length.toLocaleString(LOCALE) },
    { label: t("เฉลี่ยต่อบิล"), value: baht(paid.length ? Math.round(sales / paid.length) : 0) },
    { label: t("ออเดอร์ค้าง"), value: open.toLocaleString(LOCALE) },
  ];

  return (
    <>
      <PageHeader title={t("สวัสดี {0}", me?.name ?? "")} />
      {can("pos") && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {stats.map((s) => (
            <Card key={s.label}>
              <div className="text-sm text-muted">{s.label}</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{s.value}</div>
            </Card>
          ))}
        </div>
      )}
      {can("stock.manage") && <LowStock />}
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {can("pos") && <QuickLink to="/pos" title={t("หน้าขาย")} desc={t("รับออเดอร์ รับชำระเงิน")} />}
        {can("kds") && <QuickLink to="/kds" title={t("จอครัว")} desc={t("ดูและอัปเดตออเดอร์ที่ต้องทำ")} />}
        {can("menu.manage") && <QuickLink to="/admin/menu" title={t("จัดการเมนู")} desc={t("เพิ่ม/แก้ไขเมนู ราคา ตัวเลือก")} />}
        {can("settings.manage") && <QuickLink to="/admin/settings" title={t("ตั้งค่าร้าน")} desc={t("โลโก้ สีธีม VAT PromptPay")} />}
      </div>
    </>
  );
}

function LowStock() {
  const { data: low } = useQuery({
    queryKey: ["stock", "low"],
    queryFn: () => api.get<{ low: { id: string; name: string; unit: string; onHand: number; minLevel: number }[] }>("/stock/low").then((r) => r.low),
  });
  if (!low?.length) return null;
  return (
    <Link to="/admin/stock" className="mt-4 block rounded-xl border border-danger/40 bg-danger/10 p-4">
      <div className="font-semibold text-danger">{t("วัตถุดิบใกล้หมด")}{" "}{low.length}{" "}{t("รายการ")}</div>
      <div className="mt-1 text-sm">
        {low
          .slice(0, 6)
          .map((i) => `${i.name} (${fmtQty(i.onHand)} ${i.unit})`)
          .join(" · ")}
        {low.length > 6 && " …"}
      </div>
    </Link>
  );
}

function QuickLink({ to, title, desc }: { to: string; title: string; desc: string }) {
  return (
    <Link to={to} className="rounded-xl border border-line bg-surface p-4 transition hover:border-brand">
      <div className="font-semibold">{title}</div>
      <div className="text-sm text-muted">{desc}</div>
    </Link>
  );
}
