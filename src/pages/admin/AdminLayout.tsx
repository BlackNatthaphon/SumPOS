import { useState } from "react";
import { NavLink, Outlet } from "react-router";
import type { Permission } from "../../../shared/permissions";
import { useCan, useMe, useTenant } from "../../lib/auth";
import { ShopLogo } from "../../components/ShopLogo";
import { UserMenu } from "../../components/UserMenu";
import { BranchSwitch } from "../../components/BranchSwitch";
import { cx } from "../../components/ui";
import { t } from "../../lib/i18n";
import { useFeatures } from "../../lib/features";
import type { Feature } from "../../../shared/features";

// `feature`: part of a paid feature (🔒 when the plan lacks it); `stock`: hidden when the shop turned stock off
type NavItem = { to: string; label: string; icon: string; perm?: Permission; end?: boolean; feature?: Feature; stock?: boolean };
// grouped by the job, in the words a restaurant owner uses
const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: t("ขายประจำวัน"),
    items: [
      { to: "/admin", label: t("ภาพรวม"), icon: "🏪", end: true },
      { to: "/admin/orders", label: t("บิล / คืนสินค้า"), icon: "🧾", perm: "pos" },
      { to: "/admin/shifts", label: t("กะ / ลิ้นชักเงินสด"), icon: "💵", perm: "shift.manage" },
      { to: "/admin/customers", label: t("สมาชิก"), icon: "👥", perm: "pos" },
      { to: "/admin/queue-desk", label: t("คิวหน้าร้าน"), icon: "🎫", perm: "pos", feature: "queue" },
    ],
  },
  {
    group: t("รายงาน / บัญชี"),
    items: [
      { to: "/admin/reports", label: t("รายงานยอดขาย"), icon: "📊", perm: "reports.view" },
      { to: "/admin/expenses", label: t("ค่าใช้จ่าย"), icon: "💸", perm: "reports.view" },
    ],
  },
  {
    group: t("เมนูและสต็อก"),
    items: [
      { to: "/admin/menu", label: t("เมนูอาหาร"), icon: "📋", perm: "menu.manage" },
      { to: "/admin/promotions", label: t("โปรโมชัน / คูปอง"), icon: "🎁", perm: "menu.manage", feature: "promotions" },
      { to: "/admin/stock", label: t("สต็อกวัตถุดิบ"), icon: "📦", perm: "stock.manage", feature: "stock", stock: true },
      { to: "/admin/recipes", label: t("สูตรอาหาร"), icon: "🥘", perm: "stock.manage", feature: "stock", stock: true },
    ],
  },
  {
    group: t("ร้านและพนักงาน"),
    items: [
      { to: "/admin/tables", label: t("โต๊ะ"), icon: "🪑", perm: "tables.manage" },
      { to: "/admin/users", label: t("พนักงาน / สิทธิ์"), icon: "🧑‍🍳", perm: "users.manage" },
      { to: "/admin/timeclock", label: t("ลงเวลาพนักงาน"), icon: "⏰", perm: "users.manage", feature: "timeclock" },
      { to: "/admin/channels", label: t("ช่องทางขาย"), icon: "🛵", perm: "settings.manage" },
      { to: "/admin/branches", label: t("สาขา"), icon: "🏢", perm: "settings.manage" },
      { to: "/admin/areas", label: t("ศูนย์อาหาร"), icon: "🏬", perm: "settings.manage" },
      { to: "/admin/settings", label: t("ตั้งค่าร้าน"), icon: "⚙️", perm: "settings.manage" },
      { to: "/admin/billing", label: t("แพ็กเกจ / ต่ออายุ"), icon: "💳", perm: "billing.manage" },
      { to: "/admin/guide", label: t("คู่มือการใช้งาน"), icon: "📖" },
    ],
  },
];

const DAY = 86_400_000;

export function AdminLayout() {
  const can = useCan();
  const { data: tenant } = useTenant();
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  const features = useFeatures();
  // only Pro has an end date; once it passes the shop carries on on Free for good
  const daysLeft = tenant?.onPaidPlan ? Math.ceil((tenant.paidUntil - Date.now()) / DAY) : null;

  const nav = (
    <nav className="space-y-4">
      <NavLink to="/home" className="flex h-12 items-center justify-center gap-2 rounded-xl bg-brand text-lg font-semibold text-brand-fg">
        🏠 {t("หน้าหลัก")}
      </NavLink>
      {(can("pos") || can("kds")) && (
        <div className="grid grid-cols-2 gap-2">
          {can("pos") && (
            <NavLink to="/pos" className="flex h-11 items-center justify-center rounded-xl border border-line font-medium">
              🍽️ {t("รับออเดอร์")}
            </NavLink>
          )}
          {can("kds") && (
            <NavLink to="/kds" className="flex h-11 items-center justify-center rounded-xl border border-line font-medium">
              👨‍🍳 {t("จอครัว")}
            </NavLink>
          )}
        </div>
      )}
      {NAV.map((g) => {
        const items = g.items.filter((n) => (!n.perm || can(n.perm)) && !(n.stock && features.has("stock") && !features.stockOn));
        if (!items.length) return null;
        return (
          <div key={g.group}>
            <div className="mb-1 px-3 text-xs font-semibold uppercase tracking-wide text-muted">{g.group}</div>
            {items.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  cx("flex h-11 items-center gap-3 rounded-xl px-3", isActive ? "bg-brand/10 font-semibold text-fg" : "text-fg/80 hover:bg-surface-2")
                }
              >
                <span className="w-6 text-center text-lg" aria-hidden>
                  {n.icon}
                </span>
                <span className="min-w-0 flex-1 truncate">{n.label}</span>
                {n.feature && !features.has(n.feature) && <span className="text-xs" aria-label={t("ต้องอัปเกรด")}>🔒</span>}
              </NavLink>
            ))}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-full">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 overflow-y-auto overscroll-contain border-r border-line bg-surface p-4 lg:block">
        <div className="mb-6 flex items-center gap-2">
          <ShopLogo />
          <span className="truncate font-semibold">{tenant?.shopName}</span>
        </div>
        {nav}
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setOpen(false)}>
          <aside className="h-full w-72 overflow-y-auto overscroll-contain bg-surface p-4 pb-8" onClick={(e) => e.stopPropagation()}>
            {nav}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {me?.impersonating && (
          <div className="bg-fg px-4 py-2 text-center text-sm text-bg">
            {t("คุณกำลังดูร้านนี้ในฐานะผู้ดูแลแพลตฟอร์ม — ทุกการกระทำถูกบันทึก (กด “ออก” เพื่อกลับ)")}
          </div>
        )}
        {daysLeft !== null && daysLeft <= 7 && daysLeft > -30 && (
          <div className={cx("px-4 py-2 text-center text-sm", daysLeft <= 0 ? "bg-surface-2" : "bg-warn/20")}>
            {daysLeft <= 0
              ? t("ตอนนี้ร้านใช้แพ็กเกจฟรี — ขายได้ตามปกติ แต่ฟีเจอร์ Pro ปิดอยู่ ")
              : t("{0}จะหมดในอีก {1} วัน แล้วร้านจะใช้แพ็กเกจฟรีต่อ ", tenant?.status === "trial" ? t("ช่วงทดลองใช้ Pro") : t("แพ็กเกจ Pro"), daysLeft)}
            {can("billing.manage") ? (
              <NavLink to="/admin/billing" className="font-semibold underline">
                {daysLeft <= 0 ? t("สมัคร Pro") : t("ต่ออายุ")}
              </NavLink>
            ) : (
              t("กรุณาแจ้งเจ้าของร้าน")
            )}
          </div>
        )}
        <header className="flex h-14 items-center justify-between gap-3 border-b border-line bg-surface px-4">
          <button className="flex h-11 items-center gap-2 rounded-xl border border-line px-3 font-medium lg:hidden" onClick={() => setOpen(true)} aria-label={t("เมนู")}>
            ☰ {t("เมนู")}
          </button>
          <NavLink to="/home" className="flex h-11 items-center rounded-xl border border-line px-3 font-medium lg:hidden">
            🏠
          </NavLink>
          <div className="flex-1" />
          <NavLink to="/admin/guide" className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-surface-2 hover:text-fg" title={t("📖 คู่มือการใช้งาน")}>
            📖 <span className="hidden sm:inline">{t("คู่มือ")}</span>
          </NavLink>
          <BranchSwitch />
          <UserMenu />
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
