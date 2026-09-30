import { useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { KitchenTicket } from "../components/Receipt";
import type { OrderItem } from "./types";
import { t } from "./i18n";

/**
 * Prints something that is not on screen (e.g. kitchen tickets). While it is mounted, CSS
 * hides every other .print-area so an open receipt modal is not printed along with it.
 * With Chrome's --kiosk-printing flag this prints silently to the default printer.
 */
export function printNode(node: ReactNode) {
  const el = document.createElement("div");
  el.className = "print-host";
  document.body.appendChild(el);
  const root = createRoot(el);
  flushSync(() => root.render(node));
  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    root.unmount();
    el.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  requestAnimationFrame(() => {
    window.print();
    // some mobile browsers return before printing; afterprint (or this) cleans up
    setTimeout(cleanup, 60_000);
  });
}

type TicketItem = Pick<OrderItem, "id" | "qty" | "name" | "nameEn" | "variantName" | "variantNameEn" | "modifiers" | "note" | "station">;

/** One ticket per station (kitchen / bar) for the items just sent. */
export function printKitchenTickets(orderNo: string, where: string, items: TicketItem[]) {
  const stations = (["kitchen", "bar"] as const).filter((s) => items.some((i) => i.station === s));
  if (!stations.length) return;
  const at = Date.now();
  printNode(
    <>
      {stations.map((s) => (
        <KitchenTicket key={s} orderNo={orderNo} where={where} station={s} items={items.filter((i) => i.station === s)} at={at} />
      ))}
    </>,
  );
}

// ───────────── per-device preferences (this tablet/PC only) ─────────────

export type DevicePref = "printKitchen" | "autoPrintReceipt" | "kdsAutoPrint" | "customerDisplay";

export function readPref(key: DevicePref) {
  try {
    return localStorage.getItem(`pos-pref-${key}`) === "1";
  } catch {
    return false;
  }
}

export function usePref(key: DevicePref) {
  const [value, setValue] = useState(() => readPref(key));
  const set = (v: boolean) => {
    setValue(v);
    try {
      localStorage.setItem(`pos-pref-${key}`, v ? "1" : "0");
    } catch {
      // storage unavailable: the choice lasts until reload
    }
  };
  return [value, set] as const;
}

export const PREF_LABEL: Record<DevicePref, string> = {
  printKitchen: t("พิมพ์ใบสั่งเข้าครัวเมื่อกด “ส่งครัว”"),
  autoPrintReceipt: t("พิมพ์ใบเสร็จอัตโนมัติหลังรับเงิน"),
  kdsAutoPrint: t("พิมพ์ใบสั่งอัตโนมัติเมื่อมีออเดอร์ใหม่"),
  customerDisplay: t("ส่งบิลขึ้นจอลูกค้า (เปิด /display บนแท็บเล็ตที่หันหาลูกค้า)"),
};
