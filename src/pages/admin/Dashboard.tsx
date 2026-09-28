import { Link } from "react-router";
import { useCan, useMe } from "../../lib/auth";
import { useTodayOrders } from "../../lib/queries";
import { baht } from "../../lib/format";
import { Card, PageHeader } from "../../components/ui";

export function Dashboard() {
  const can = useCan();
  const { data: me } = useMe();
  const { data: orders } = useTodayOrders();

  const paid = orders?.filter((o) => o.status === "paid") ?? [];
  const sales = paid.reduce((s, o) => s + o.total, 0);
  const open = orders?.filter((o) => o.status === "open").length ?? 0;

  const stats = [
    { label: "ยอดขายวันนี้", value: baht(sales) },
    { label: "จำนวนบิล", value: paid.length.toLocaleString("th-TH") },
    { label: "เฉลี่ยต่อบิล", value: baht(paid.length ? Math.round(sales / paid.length) : 0) },
    { label: "ออเดอร์ค้าง", value: open.toLocaleString("th-TH") },
  ];

  return (
    <>
      <PageHeader title={`สวัสดี ${me?.name ?? ""}`} />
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
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {can("pos") && <QuickLink to="/pos" title="หน้าขาย" desc="รับออเดอร์ รับชำระเงิน" />}
        {can("kds") && <QuickLink to="/kds" title="จอครัว" desc="ดูและอัปเดตออเดอร์ที่ต้องทำ" />}
        {can("menu.manage") && <QuickLink to="/admin/menu" title="จัดการเมนู" desc="เพิ่ม/แก้ไขเมนู ราคา ตัวเลือก" />}
        {can("settings.manage") && <QuickLink to="/admin/settings" title="ตั้งค่าร้าน" desc="โลโก้ สีธีม VAT PromptPay" />}
      </div>
    </>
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
