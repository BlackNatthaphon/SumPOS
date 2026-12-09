import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NavLink, Outlet } from "react-router";
import { api } from "../../lib/api";
import type { AdminStats } from "../../lib/types";
import { Badge, Button, cx } from "../../components/ui";
import { useAdminMe } from "./adminAuth";
import { LangSwitch } from "../../components/LangSwitch";
import { t } from "../../lib/i18n";
import { clearCache } from "../../lib/cache";

export const useAdminStats = () => useQuery({ queryKey: ["admin", "stats"], queryFn: () => api.get<AdminStats>("/admin/stats") });

export function PlatformLayout() {
  const { data: me } = useAdminMe();
  const { data: stats } = useAdminStats();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const logout = useMutation({
    mutationFn: () => api.post("/admin/auth/logout"),
    onSettled: () => {
      clearCache(qc);
      location.assign("/platform/login");
    },
  });

  const NAV = [
    { to: "/platform", label: t("ภาพรวม"), end: true },
    { to: "/platform/tenants", label: t("ร้านค้า") },
    { to: "/platform/renewals", label: t("รออนุมัติการชำระ"), badge: stats?.pendingCount },
    { to: "/platform/plans", label: t("แพ็กเกจ") },
    { to: "/platform/settings", label: t("บัญชีรับเงิน") },
    { to: "/platform/demo", label: t("ร้านตัวอย่าง") },
    { to: "/platform/areas", label: t("ศูนย์อาหาร") },
    { to: "/platform/backups", label: t("สำรองข้อมูล") },
  ];

  const nav = (
    <nav className="space-y-1">
      {NAV.map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          end={n.end}
          onClick={() => setOpen(false)}
          className={({ isActive }) => cx("flex items-center justify-between rounded-lg px-3 py-2", isActive ? "bg-surface-2 font-semibold" : "text-muted hover:text-fg")}
        >
          {n.label}
          {!!n.badge && <Badge tone="danger">{n.badge}</Badge>}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-full">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 overflow-y-auto overscroll-contain border-r border-line bg-surface p-4 lg:block">
        <div className="mb-6">
          <div className="font-bold">POS Cloud</div>
          <div className="text-xs text-muted">{t("ผู้ดูแลแพลตฟอร์ม")}</div>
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
        <header className="flex h-14 items-center gap-3 border-b border-line bg-surface px-4">
          <button className="rounded-lg p-2 lg:hidden" onClick={() => setOpen(true)} aria-label={t("เมนู")}>
            ☰
          </button>
          <div className="flex-1" />
          <LangSwitch />
          <span className="hidden text-sm text-muted sm:inline">{me?.email}</span>
          <Button variant="ghost" size="sm" onClick={() => logout.mutate()}>
            {t("ออก")}
          </Button>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
