import { useState } from "react";
import { Link } from "react-router";
import { useCan, useMe } from "../../lib/auth";
import { useTodayOrders } from "../../lib/queries";
import { baht } from "../../lib/format";
import { Card, PageHeader } from "../../components/ui";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { fmtQty } from "../stock/stockShared";
import { t, LOCALE } from "../../lib/i18n";
import { useFeatures } from "../../lib/features";

export function Dashboard() {
  const can = useCan();
  const { data: me } = useMe();
  const { data: orders } = useTodayOrders();
  const features = useFeatures();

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
      {can("settings.manage") && <GettingStarted />}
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
      {can("stock.manage") && features.stockOn && <LowStock />}
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {can("pos") && <QuickLink to="/pos" title={t("หน้าขาย")} desc={t("รับออเดอร์ รับชำระเงิน")} />}
        {can("kds") && <QuickLink to="/kds" title={t("จอครัว")} desc={t("ดูและอัปเดตออเดอร์ที่ต้องทำ")} />}
        {can("menu.manage") && <QuickLink to="/admin/menu" title={t("จัดการเมนู")} desc={t("เพิ่ม/แก้ไขเมนู ราคา ตัวเลือก")} />}
        {can("settings.manage") && <QuickLink to="/admin/settings" title={t("ตั้งค่าร้าน")} desc={t("โลโก้ สีธีม VAT PromptPay")} />}
      </div>
    </>
  );
}

type Step = "info" | "logo" | "promptpay" | "menu" | "staff" | "line" | "sale";

const STEPS: { key: Step; title: string; desc: string; to: string }[] = [
  { key: "info", title: t("ใส่ที่อยู่และเบอร์โทรร้าน"), desc: t("แสดงบนใบเสร็จ"), to: "/admin/settings" },
  { key: "logo", title: t("อัปโหลดโลโก้ร้าน"), desc: t("ขึ้นบนหน้าจอ ใบเสร็จ และ QR สั่งอาหาร"), to: "/admin/settings" },
  { key: "promptpay", title: t("ตั้ง PromptPay"), desc: t("ลูกค้าสแกนจ่ายตามยอดบิลได้ทันที"), to: "/admin/settings" },
  { key: "menu", title: t("เพิ่มเมนูของร้าน"), desc: t("พิมพ์เองหรือนำเข้าจาก Excel ทีเดียวทั้งร้าน"), to: "/admin/menu" },
  { key: "staff", title: t("เพิ่มพนักงาน"), desc: t("ให้แคชเชียร์เข้าด้วย PIN"), to: "/admin/users" },
  { key: "line", title: t("เชื่อม LINE แจ้งเตือน"), desc: t("สรุปยอดทุกเช้า ปิดกะ ของใกล้หมด"), to: "/admin/settings" },
  { key: "sale", title: t("ขายบิลแรก"), desc: t("เปิดกะแล้วลองขายที่หน้าขาย"), to: "/pos" },
];

const HIDE_KEY = "pos-onboarding-hidden";

/** Checklist for a new shop; disappears when everything is done (or when dismissed). */
function GettingStarted() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const { data } = useQuery({
    queryKey: ["onboarding"],
    queryFn: () => api.get<{ steps: Record<Step, boolean> }>("/settings/onboarding").then((r) => r.steps),
    enabled: !hidden,
  });
  if (hidden || !data) return null;
  const done = STEPS.filter((s) => data[s.key]).length;
  if (done === STEPS.length) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(HIDE_KEY, "1");
    } catch {
      // storage unavailable: hidden until reload
    }
  };
  return (
    <Card className="mb-5 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{t("เริ่มต้นใช้งาน")}</h2>
          <p className="text-sm text-muted">{t("ทำครบ {0}/{1} ขั้น — ร้านพร้อมขายเต็มรูปแบบ", done, STEPS.length)}</p>
        </div>
        <button onClick={hide} className="text-sm text-muted underline">
          {t("ซ่อน")}
        </button>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${(done / STEPS.length) * 100}%` }} />
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2">
        {STEPS.map((s) => (
          <li key={s.key}>
            <Link to={s.to} className={`flex items-start gap-3 rounded-lg border p-3 transition hover:border-brand ${data[s.key] ? "border-line opacity-60" : "border-line"}`}>
              <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${data[s.key] ? "bg-ok text-white" : "border border-line"}`} aria-hidden>
                {data[s.key] ? "✓" : ""}
              </span>
              <span>
                <span className={`block font-medium ${data[s.key] ? "line-through" : ""}`}>{s.title}</span>
                <span className="block text-sm text-muted">{s.desc}</span>
              </span>
              <span className="sr-only">{data[s.key] ? t("เสร็จแล้ว") : t("ยังไม่ได้ทำ")}</span>
            </Link>
          </li>
        ))}
      </ol>
    </Card>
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
