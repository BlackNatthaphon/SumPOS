import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useCan, useMe, useTenant } from "../lib/auth";
import { useCurrentShift, useTodayOrders } from "../lib/queries";
import { baht } from "../lib/format";
import { ShopLogo } from "../components/ShopLogo";
import { UserMenu } from "../components/UserMenu";
import { BranchSwitch } from "../components/BranchSwitch";
import { cx } from "../components/ui";
import { LOCALE, t } from "../lib/i18n";
import { ROLE_LABELS } from "../../shared/permissions";
import type { Permission } from "../../shared/permissions";

type Tile = { to: string; icon: string; title: string; sub: string; perm?: Permission; tone: string; onClick?: () => void };

const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage unavailable
  }
};

const todayIso = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/**
 * The first screen after signing in: a few big buttons, each one a job a person in a
 * restaurant does ("take an order", "cook", "take the money"). Staff only see the jobs
 * their position allows, so a waiter or cook has nothing to get lost in.
 */
export function HomePage() {
  const { data: me } = useMe();
  const { data: tenant } = useTenant();
  const can = useCan();
  const now = useClock();

  const all: Tile[] = [
    { to: "/pos", icon: "🍽️", title: t("รับออเดอร์"), sub: t("เลือกโต๊ะ สั่งอาหาร ส่งเข้าครัว"), perm: "pos", tone: "bg-brand text-brand-fg" },
    { to: "/pos/quick", icon: "💰", title: t("ขายหน้าร้าน / เก็บเงิน"), sub: t("ขายกลับบ้าน รับเงินสด / สแกนจ่าย"), perm: "order.pay", tone: "bg-emerald-600 text-white" },
    { to: "/kds", icon: "👨‍🍳", title: t("จอครัว"), sub: t("ดูรายการที่ต้องทำ กดเมื่อทำเสร็จ"), perm: "kds", tone: "bg-orange-500 text-white", onClick: () => remember("kds-view", "cook") },
    { to: "/kds", icon: "🛎️", title: t("อาหารพร้อมเสิร์ฟ"), sub: t("ดูจานที่ครัวทำเสร็จ ยกไปเสิร์ฟ"), perm: "pos", tone: "bg-amber-400 text-black", onClick: () => remember("kds-view", "serve") },
    { to: "/admin/orders", icon: "🧾", title: t("บิล / คืนสินค้า"), sub: t("ดูบิลย้อนหลัง พิมพ์ซ้ำ รับคืนสินค้า"), perm: "pos", tone: "bg-surface border-2 border-line" },
    { to: "/admin/customers", icon: "👥", title: t("สมาชิก"), sub: t("แต้มสะสม ประวัติการซื้อของลูกค้า"), perm: "pos", tone: "bg-surface border-2 border-line" },
    { to: "/admin/menu", icon: "📋", title: t("เมนูอาหาร"), sub: t("เพิ่ม/แก้เมนู ราคา รูป ของหมด"), perm: "menu.manage", tone: "bg-surface border-2 border-line" },
    { to: "/admin/reports", icon: "📊", title: t("ยอดขาย / รายงาน"), sub: t("รายวัน รายเดือน รายปี เมนูขายดี"), perm: "reports.view", tone: "bg-surface border-2 border-line" },
    { to: "/admin", icon: "⚙️", title: t("จัดการร้าน"), sub: t("พนักงาน โต๊ะ สต็อก ตั้งค่าร้าน"), perm: "menu.manage", tone: "bg-surface border-2 border-line" },
  ];
  const tiles = all.filter((x) => !x.perm || can(x.perm));

  // a cook has exactly one job: go straight to the kitchen screen
  if (me && me.role === "kitchen") return <Navigate to="/kds" replace />;

  return (
    <div className="min-h-full bg-bg">
      <header className="flex h-16 items-center gap-3 border-b border-line bg-surface px-4">
        <ShopLogo size={40} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-bold">{tenant?.shopName}</div>
          <div className="truncate text-sm text-muted">
            <span className="hidden sm:inline">{now.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" })} · </span>
            {now.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" })}
          </div>
        </div>
        <BranchSwitch />
        <UserMenu />
      </header>

      <main className="mx-auto max-w-5xl p-4 sm:p-6">
        <h1 className="mb-1 text-2xl font-bold sm:text-3xl">{t("สวัสดี {0} 👋", me?.name ?? "")}</h1>
        <p className="mb-5 text-muted">
          {me && t(ROLE_LABELS[me.role])} · {t("วันนี้ทำอะไรดี? แตะปุ่มด้านล่างได้เลย")}
        </p>

        {can("order.pay") && <ShiftNotice />}
        {can("reports.view") && <Today />}

        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          {tiles.map((x) => (
            <Link
              key={x.title}
              to={x.to}
              onClick={x.onClick}
              className={cx("flex min-h-36 flex-col justify-between rounded-3xl p-4 shadow-sm transition active:scale-[0.98] sm:min-h-44 sm:p-5", x.tone)}
            >
              <span className="text-5xl sm:text-6xl" aria-hidden>
                {x.icon}
              </span>
              <span>
                <span className="block text-xl font-bold leading-tight sm:text-2xl">{x.title}</span>
                <span className="mt-1 block text-sm leading-snug opacity-80">{x.sub}</span>
              </span>
            </Link>
          ))}
        </div>

        <p className="mt-6 text-center text-sm text-muted">
          {t("หลายคนใช้เครื่องเดียวกัน? แตะชื่อของคุณมุมขวาบน แล้วเลือก “สลับผู้ใช้” ใส่ PIN")}
        </p>
      </main>
    </div>
  );
}

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const it = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(it);
  }, []);
  return now;
}

/** Cashiers can't take money until a shift is open: say so before they reach the till. */
function ShiftNotice() {
  const { data: shift, isLoading } = useCurrentShift();
  if (isLoading || shift) return null;
  return (
    <Link to="/pos" className="mb-4 flex items-center gap-3 rounded-2xl bg-warn/15 p-4">
      <span className="text-3xl">🔑</span>
      <span className="flex-1">
        <span className="block font-semibold">{t("ยังไม่ได้เปิดกะ")}</span>
        <span className="text-sm text-muted">{t("ต้องเปิดกะ (ใส่เงินทอนตั้งต้น) ก่อนรับเงินลูกค้า — แตะที่นี่")}</span>
      </span>
      <span className="text-2xl">›</span>
    </Link>
  );
}

/** Today at a glance for the owner / manager. */
function Today() {
  const d = todayIso();
  const { data } = useQuery({
    queryKey: ["reports", "today-tile", d],
    queryFn: () => api.get<{ pnl: { sales: number }; totals: { orders: number } }>(`/reports/summary?from=${d}&to=${d}`),
    refetchInterval: 60_000,
  });
  const { data: open } = useTodayOrders("open");
  return (
    <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
      <Stat className="col-span-2 sm:col-span-1" label={t("ยอดขายวันนี้")} value={data ? baht(data.pnl.sales) : "…"} />
      <Stat label={t("บิลวันนี้")} value={data ? String(data.totals.orders) : "…"} />
      <Stat label={t("โต๊ะ/บิลที่เปิดอยู่")} value={open ? String(open.length) : "…"} />
    </div>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cx("rounded-2xl border border-line bg-surface p-3 sm:p-4", className)}>
      <div className="text-xs text-muted sm:text-sm">{label}</div>
      <div className="mt-1 truncate text-xl font-bold tabular-nums sm:text-2xl">{value}</div>
    </div>
  );
}
