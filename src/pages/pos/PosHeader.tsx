import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useTenant } from "../../lib/auth";
import { useOnline } from "../../lib/online";
import { discard, retry, syncNow, useOutbox } from "../../lib/outbox";
import { baht, fmtDateTime } from "../../lib/format";
import { ShopLogo } from "../../components/ShopLogo";
import { UserMenu } from "../../components/UserMenu";
import { BranchSwitch } from "../../components/BranchSwitch";
import { Badge, Button, Empty, Modal } from "../../components/ui";
import { t } from "../../lib/i18n";
import { PREF_LABEL, usePref } from "../../lib/print";
import { TimeClockButton } from "../../components/TimeClock";
import { useFeatures } from "../../lib/features";
import { confirmThen } from "../../components/Dialogs";

export function PosHeader({ connected, children }: { connected: boolean; children?: ReactNode }) {
  const { data: tenant } = useTenant();
  const online = useOnline();
  const live = online && connected;
  const features = useFeatures();
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-3">
      <Link to="/home" className="flex h-11 shrink-0 items-center gap-1 rounded-xl border border-line px-3 font-semibold hover:bg-surface-2" title={t("หน้าหลัก")}>
        🏠 <span className="hidden sm:inline">{t("หน้าหลัก")}</span>
      </Link>
      <Link to="/home" className="hidden min-w-0 items-center gap-2 md:flex" title={t("หน้าหลัก")}>
        <ShopLogo size={32} />
        <span className="hidden truncate font-semibold xl:inline">{tenant?.shopName}</span>
      </Link>
      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted" title={live ? t("เชื่อมต่อเรียลไทม์แล้ว") : online ? t("กำลังเชื่อมต่อ…") : t("ออฟไลน์")}>
        <span className={`h-2.5 w-2.5 rounded-full ${live ? "bg-ok" : online ? "bg-warn" : "bg-danger"}`} aria-hidden />
        <span className={live ? "sr-only" : ""}>{live ? t("ออนไลน์") : online ? t("กำลังเชื่อมต่อ") : t("ออฟไลน์")}</span>
      </span>
      <SyncBadge />
      <BranchSwitch />
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      {features.has("timeclock") && <TimeClockButton />}
      {/* printer settings belong to the counter tablet, not a waiter's phone */}
      <span className="hidden shrink-0 sm:block">
        <DeviceSettings />
      </span>
      <UserMenu />
    </header>
  );
}

/** Printing options that belong to this device (a counter tablet vs. the kitchen PC). */
function DeviceSettings() {
  const [open, setOpen] = useState(false);
  const [kitchen, setKitchen] = usePref("printKitchen");
  const [receipt, setReceipt] = usePref("autoPrintReceipt");
  const [display, setDisplay] = usePref("customerDisplay");
  const features = useFeatures();
  return (
    <>
      <button onClick={() => setOpen(true)} className="shrink-0 rounded-lg p-2 hover:bg-surface-2" aria-label={t("ตั้งค่าเครื่องนี้")} title={t("ตั้งค่าเครื่องนี้")}>
        🖨
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t("ตั้งค่าการพิมพ์ของเครื่องนี้")}>
        <div className="space-y-3">
          {([
            [kitchen, setKitchen, PREF_LABEL.printKitchen],
            [receipt, setReceipt, PREF_LABEL.autoPrintReceipt],
            ...(features.has("queue") ? ([[display, setDisplay, PREF_LABEL.customerDisplay]] as const) : []),
          ] as const).map(([v, set, label]) => (
            <label key={label} className="flex items-center gap-3">
              <input type="checkbox" className="h-5 w-5 accent-brand" checked={v} onChange={(e) => set(e.target.checked)} />
              {label}
            </label>
          ))}
          <p className="text-sm text-muted">
            {t("ใช้เครื่องพิมพ์ใบเสร็จ 80mm ที่ต่อกับเครื่องนี้ (USB/Bluetooth/LAN ที่ติดตั้งในระบบแล้ว) — เปิด Chrome ด้วย --kiosk-printing เพื่อพิมพ์ทันทีโดยไม่ต้องกดยืนยัน")}
          </p>
        </div>
      </Modal>
    </>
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
        <Badge tone={failed ? "danger" : "warn"}>{syncing ? t("กำลังซิงก์…") : failed ? t("ซิงก์ไม่ผ่าน {0}", failed) : t("รอซิงก์ {0}", pending)}</Badge>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t("บิลที่รอส่งขึ้นระบบ")}>
        {!entries.length ? (
          <Empty>{t("ซิงก์ครบแล้ว")}</Empty>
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
                      <span className="text-danger">{t("ระบบไม่รับ:")}{" "}{e.error}</span>
                      <Button size="sm" variant="secondary" onClick={() => retry(e.sale.id)}>
                        {t("ลองอีกครั้ง")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger"
                        onClick={() => confirmThen(t("ลบบิลนี้ออกจากเครื่อง? ยอดขายนี้จะไม่ถูกบันทึกในระบบ"), () => discard(e.sale.id), { danger: true })}
                      >
                        {t("ลบทิ้ง")}
                      </Button>
                    </div>
                  ) : (
                    <span className="text-muted">{t("รอส่ง")}{e.attempts ? t(" (ลองแล้ว {0} ครั้ง)", e.attempts) : ""}</span>
                  )}
                </li>
              ))}
            </ul>
            <Button className="mt-4 w-full" loading={syncing} onClick={() => syncNow()}>
              {t("ซิงก์ตอนนี้")}
            </Button>
          </>
        )}
      </Modal>
    </>
  );
}
