import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useTenant } from "../../lib/auth";
import { useOnline } from "../../lib/online";
import { discard, retry, syncNow, useOutbox } from "../../lib/outbox";
import { baht, fmtDateTime } from "../../lib/format";
import { ShopLogo } from "../../components/ShopLogo";
import { UserMenu } from "../../components/UserMenu";
import { Badge, Button, Empty, Modal } from "../../components/ui";

export function PosHeader({ connected, children }: { connected: boolean; children?: ReactNode }) {
  const { data: tenant } = useTenant();
  const online = useOnline();
  const live = online && connected;
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-3">
      <Link to="/admin" className="flex min-w-0 items-center gap-2" title="หลังร้าน">
        <ShopLogo size={32} />
        <span className="hidden truncate font-semibold sm:inline">{tenant?.shopName}</span>
      </Link>
      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted" title={live ? "เชื่อมต่อเรียลไทม์แล้ว" : online ? "กำลังเชื่อมต่อ…" : "ออฟไลน์"}>
        <span className={`h-2.5 w-2.5 rounded-full ${live ? "bg-ok" : online ? "bg-warn" : "bg-danger"}`} aria-hidden />
        <span className={live ? "sr-only" : ""}>{live ? "ออนไลน์" : online ? "กำลังเชื่อมต่อ" : "ออฟไลน์"}</span>
      </span>
      <SyncBadge />
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      <UserMenu />
    </header>
  );
}

/** Shows bills waiting on this device; opens a list to retry or review rejected ones. */
function SyncBadge() {
  const { entries, pending, failed, syncing } = useOutbox();
  const [open, setOpen] = useState(false);
  if (!entries.length) return null;
  return (
    <>
      <button onClick={() => setOpen(true)} className="shrink-0">
        <Badge tone={failed ? "danger" : "warn"}>{syncing ? "กำลังซิงก์…" : failed ? `ซิงก์ไม่ผ่าน ${failed}` : `รอซิงก์ ${pending}`}</Badge>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="บิลที่รอส่งขึ้นระบบ">
        {!entries.length ? (
          <Empty>ซิงก์ครบแล้ว</Empty>
        ) : (
          <>
            <ul className="max-h-[55vh] divide-y divide-line overflow-auto">
              {entries.map((e) => (
                <li key={e.sale.id} className="space-y-1 py-2 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">
                      #{e.sale.orderNo} · {fmtDateTime(e.sale.paidAt)}
                    </span>
                    <span className="tabular-nums">{baht(e.sale.total)}</span>
                  </div>
                  {e.status === "failed" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-danger">ระบบไม่รับ: {e.error}</span>
                      <Button size="sm" variant="secondary" onClick={() => retry(e.sale.id)}>
                        ลองอีกครั้ง
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger"
                        onClick={() => confirm("ลบบิลนี้ออกจากเครื่อง? ยอดขายนี้จะไม่ถูกบันทึกในระบบ") && discard(e.sale.id)}
                      >
                        ลบทิ้ง
                      </Button>
                    </div>
                  ) : (
                    <span className="text-muted">รอส่ง{e.attempts ? ` (ลองแล้ว ${e.attempts} ครั้ง)` : ""}</span>
                  )}
                </li>
              ))}
            </ul>
            <Button className="mt-4 w-full" loading={syncing} onClick={() => syncNow()}>
              ซิงก์ตอนนี้
            </Button>
          </>
        )}
      </Modal>
    </>
  );
}
