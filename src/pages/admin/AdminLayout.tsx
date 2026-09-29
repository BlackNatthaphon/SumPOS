import { useState } from "react";
import { NavLink, Outlet } from "react-router";
import type { Permission } from "../../../shared/permissions";
import { useCan, useMe, useTenant } from "../../lib/auth";
import { ShopLogo } from "../../components/ShopLogo";
import { UserMenu } from "../../components/UserMenu";
import { cx } from "../../components/ui";

const NAV: { to: string; label: string; perm?: Permission; end?: boolean }[] = [
  { to: "/admin", label: "ภาพรวม", end: true },
  { to: "/admin/orders", label: "ออเดอร์วันนี้", perm: "pos" },
  { to: "/admin/reports", label: "รายงาน", perm: "reports.view" },
  { to: "/admin/expenses", label: "ค่าใช้จ่าย", perm: "reports.view" },
  { to: "/admin/shifts", label: "กะ / ลิ้นชักเงินสด", perm: "shift.manage" },
  { to: "/admin/menu", label: "เมนูอาหาร", perm: "menu.manage" },
  { to: "/admin/stock", label: "สต็อกวัตถุดิบ", perm: "stock.manage" },
  { to: "/admin/recipes", label: "สูตรอาหาร", perm: "stock.manage" },
  { to: "/admin/tables", label: "โต๊ะ", perm: "tables.manage" },
  { to: "/admin/channels", label: "ช่องทางขาย", perm: "settings.manage" },
  { to: "/admin/users", label: "พนักงาน", perm: "users.manage" },
  { to: "/admin/settings", label: "ตั้งค่าร้าน", perm: "settings.manage" },
  { to: "/admin/billing", label: "แพ็กเกจ / ต่ออายุ", perm: "billing.manage" },
];

const DAY = 86_400_000;

export function AdminLayout() {
  const can = useCan();
  const { data: tenant } = useTenant();
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  const daysLeft = tenant ? Math.ceil((tenant.paidUntil - Date.now()) / DAY) : null;

  const nav = (
    <nav className="space-y-1">
      {can("pos") && (
        <NavLink to="/pos" className="mb-2 flex h-11 items-center justify-center rounded-lg bg-brand font-semibold text-brand-fg">
          เปิดหน้าขาย (POS)
        </NavLink>
      )}
      {can("kds") && (
        <NavLink to="/kds" className="mb-4 flex h-10 items-center justify-center rounded-lg border border-line font-medium">
          จอครัว (KDS)
        </NavLink>
      )}
      {NAV.filter((n) => !n.perm || can(n.perm)).map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          end={n.end}
          onClick={() => setOpen(false)}
          className={({ isActive }) => cx("block rounded-lg px-3 py-2", isActive ? "bg-surface-2 font-semibold text-fg" : "text-muted hover:text-fg")}
        >
          {n.label}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-full">
      <aside className="hidden w-60 shrink-0 border-r border-line bg-surface p-4 lg:block">
        <div className="mb-6 flex items-center gap-2">
          <ShopLogo />
          <span className="truncate font-semibold">{tenant?.shopName}</span>
        </div>
        {nav}
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setOpen(false)}>
          <aside className="h-full w-64 bg-surface p-4" onClick={(e) => e.stopPropagation()}>
            {nav}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {me?.impersonating && (
          <div className="bg-fg px-4 py-2 text-center text-sm text-bg">
            คุณกำลังดูร้านนี้ในฐานะผู้ดูแลแพลตฟอร์ม — ทุกการกระทำถูกบันทึก (กด “ออก” เพื่อกลับ)
          </div>
        )}
        {daysLeft !== null && daysLeft <= 7 && (
          <div className={cx("px-4 py-2 text-center text-sm", daysLeft <= 0 ? "bg-danger text-white" : "bg-warn/20")}>
            {daysLeft <= 0
              ? "แพ็กเกจหมดอายุแล้ว ไม่สามารถรับออเดอร์ได้ "
              : `${tenant?.status === "trial" ? "ช่วงทดลองใช้" : "แพ็กเกจ"}จะหมดในอีก ${daysLeft} วัน `}
            {can("billing.manage") ? (
              <NavLink to="/admin/billing" className="font-semibold underline">
                ต่ออายุ
              </NavLink>
            ) : (
              "กรุณาแจ้งเจ้าของร้าน"
            )}
          </div>
        )}
        <header className="flex h-14 items-center justify-between gap-3 border-b border-line bg-surface px-4">
          <button className="rounded-lg p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="เมนู">
            ☰
          </button>
          <div className="flex-1" />
          <UserMenu />
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
