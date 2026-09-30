import { api } from "./api";
import { readPref } from "./print";

export interface DisplayState {
  mode: "idle" | "cart" | "pay" | "thanks";
  orderNo: string | null;
  items: { name: string; nameEn?: string | null; qty: number; lineTotal: number }[];
  subtotal: number;
  discount: number;
  total: number;
  promptpay: string | null;
  change: number | null;
}

export const idleDisplay: DisplayState = { mode: "idle", orderNo: null, items: [], subtotal: 0, discount: 0, total: 0, promptpay: null, change: null };

let timer: ReturnType<typeof setTimeout> | undefined;
let last = "";
// the bill last shown, so the payment dialog can add the QR to it
let current: DisplayState = idleDisplay;

/** Paying by PromptPay: show the QR next to the bill (null goes back to the bill). */
export function showPromptPay(payload: string | null) {
  publishDisplay({ ...current, mode: payload ? "pay" : "cart", promptpay: payload });
}

/** Paid: "thank you" (and the change for cash). */
export function showThanks(change: number | null) {
  publishDisplay({ ...current, mode: "thanks", promptpay: null, change });
}

/**
 * Sends what the customer-facing screen should show, if this POS device drives one
 * (device setting). Debounced so tapping items quickly sends one update.
 */
export function publishDisplay(state: DisplayState | null) {
  if (!readPref("customerDisplay")) return;
  if (state && state.mode === "cart") current = state;
  clearTimeout(timer);
  timer = setTimeout(() => {
    const json = JSON.stringify(state);
    if (json === last) return;
    last = json;
    api.post("/display", { state }).catch(() => {
      last = "";
    });
  }, 300);
}
