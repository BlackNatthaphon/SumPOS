import type { ReactNode } from "react";
import { Link } from "react-router";
import { useTenant } from "../../lib/auth";
import { ShopLogo } from "../../components/ShopLogo";
import { UserMenu } from "../../components/UserMenu";

export function PosHeader({ connected, children }: { connected: boolean; children?: ReactNode }) {
  const { data: tenant } = useTenant();
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-3">
      <Link to="/admin" className="flex min-w-0 items-center gap-2" title="หลังร้าน">
        <ShopLogo size={32} />
        <span className="hidden truncate font-semibold sm:inline">{tenant?.shopName}</span>
      </Link>
      <span
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${connected ? "bg-ok" : "bg-danger"}`}
        title={connected ? "เชื่อมต่อเรียลไทม์แล้ว" : "กำลังเชื่อมต่อ…"}
        aria-label={connected ? "ออนไลน์" : "ออฟไลน์"}
      />
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      <UserMenu />
    </header>
  );
}
