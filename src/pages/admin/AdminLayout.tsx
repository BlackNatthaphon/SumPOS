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
const NAV: { to: string; label: string; perm?: Permission; end?: boolean; feature?: Feature; stock?: boolean }[] = [
  { to: "/admin", label: t("ภาพรวม"), end: true },
  { to: "/admin/orders", label: t("ออเดอร์วันนี้"), perm: "pos" },
  { to: "/admin/reports", label: t("รายงาน"), perm: "reports.view" },
  { to: "/admin/expenses", label: t("ค่าใช้จ่าย"), perm: "reports.view" },
  { to: "/admin/shifts", label: t("กะ / ลิ้นชักเงินสด"), perm: "shift.manage" },
  { to: "/admin/menu", label: t("เมนูอาหาร"), perm: "menu.manage" },
  { to: "/admin/promotions", label: t("โปรโมชัน / คูปอง"), perm: "menu.manage", feature: "promotions" },
  { to: "/admin/stock", label: t("สต็อกวัตถุดิบ"), perm: "stock.manage", feature: "stock", stock: true },
  { to: "/admin/recipes", label: t("สูตรอาหาร"), perm: "stock.manage", feature: "stock", stock: true },
  { to: "/admin/tables", label: t("โต๊ะ"), perm: "tables.manage" },
  { to: "/admin/channels", label: t("ช่องทางขาย"), perm: "settings.manage" },
  { to: "/admin/users", label: t("พนักงาน"), perm: "users.manage" },
  { to: "/admin/timeclock", label: t("ลงเวลาพนักงาน"), perm: "users.manage", feature: "timeclock" },
  { to: "/admin/queue-desk", label: t("คิวหน้าร้าน"), perm: "pos", feature: "queue" },
  { to: "/admin/customers", label: t("สมาชิก"), perm: "pos" },
  { to: "/admin/branches", label: t("สาขา"), perm: "settings.manage" },
  { to: "/admin/settings", label: t("ตั้งค่าร้าน"), perm: "settings.manage" },
  { to: "/admin/billing", label: t("แพ็กเกจ / ต่ออายุ"), perm: "billing.manage" },
  { to: "/admin/guide", label: t("📖 คู่มือการใช้งาน") },
];

const DAY = 86_400_000;

export function AdminLayout() {
  const can = useCan();
  const { data: tenant } = useTenant();
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  const features = useFeatures();
  const daysLeft = tenant ? Math.ceil((tenant.paidUntil - Date.now()) / DAY) : null;

  const nav = (
    <nav className="space-y-1">
      {can("pos") && (
        <NavLink to="/pos" className="mb-2 flex h-11 items-center justify-center rounded-lg bg-brand font-semibold text-brand-fg">
          {t("เปิดหน้าขาย (POS)")}
        </NavLink>
      )}
      {can("kds") && (
        <div className="mb-4 grid grid-cols-2 gap-2">
          <NavLink to="/kds" className="flex h-10 items-center justify-center rounded-lg border border-line text-sm font-medium">
            {t("จอครัว (KDS)")}
          </NavLink>
          <NavLink to="/queue" className="flex h-10 items-center justify-center rounded-lg border border-line text-sm font-medium">
            {t("จอเรียกคิว")}
            {!features.has("queue") && " 🔒"}
          </NavLink>
        </div>
      )}
      {NAV.filter((n) => (!n.perm || can(n.perm)) && !(n.stock && features.has("stock") && !features.stockOn)).map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          end={n.end}
          onClick={() => setOpen(false)}
          className={({ isActive }) => cx("block rounded-lg px-3 py-2", isActive ? "bg-surface-2 font-semibold text-fg" : "text-muted hover:text-fg")}
        >
          {n.label}
          {n.feature && !features.has(n.feature) && <span className="ml-1 text-xs" aria-label={t("ต้องอัปเกรด")}>🔒</span>}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-full">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 overflow-y-auto overscroll-contain border-r border-line bg-surface p-4 lg:block">
        <div className="mb-6 flex items-center gap-2">
          <ShopLogo />
          <span className="truncate font-semibold">{tenant?.shopName}</span>
        </div>
        {nav}
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setOpen(false)}>
          <aside className="h-full w-64 overflow-y-auto overscroll-contain bg-surface p-4 pb-8" onClick={(e) => e.stopPropagation()}>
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
        {daysLeft !== null && daysLeft <= 7 && (
          <div className={cx("px-4 py-2 text-center text-sm", daysLeft <= 0 ? "bg-danger text-white" : "bg-warn/20")}>
            {daysLeft <= 0
              ? t("แพ็กเกจหมดอายุแล้ว ไม่สามารถรับออเดอร์ได้ ")
              : t("{0}จะหมดในอีก {1} วัน ", tenant?.status === "trial" ? t("ช่วงทดลองใช้") : t("แพ็กเกจ"), daysLeft)}
            {can("billing.manage") ? (
              <NavLink to="/admin/billing" className="font-semibold underline">
                {t("ต่ออายุ")}
              </NavLink>
            ) : (
              t("กรุณาแจ้งเจ้าของร้าน")
            )}
          </div>
        )}
        <header className="flex h-14 items-center justify-between gap-3 border-b border-line bg-surface px-4">
          <button className="rounded-lg p-2 lg:hidden" onClick={() => setOpen(true)} aria-label={t("เมนู")}>
            ☰
          </button>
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
