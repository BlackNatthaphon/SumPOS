import { formatMoney } from "../../shared/money";
import type { ChannelType, KitchenStatus } from "./types";
import { t, LOCALE } from "./i18n";

export { formatMoney };
export const baht = (satang: number) => t("฿{0}", formatMoney(satang));

const timeFmt = new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
const dateTimeFmt = new Intl.DateTimeFormat(LOCALE, { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Bangkok" });
export const fmtTime = (ts: number) => timeFmt.format(ts);
export const fmtDateTime = (ts: number) => dateTimeFmt.format(ts);

export const minutesAgo = (ts: number) => Math.max(0, Math.floor((Date.now() - ts) / 60_000));

export const CHANNEL_LABEL: Record<ChannelType, string> = { dine_in: t("ทานที่ร้าน"), takeaway: t("กลับบ้าน"), delivery: "Delivery" };

export const KITCHEN_LABEL: Record<KitchenStatus, string> = {
  new: t("ยังไม่ส่ง"),
  sent: t("รอทำ"),
  preparing: t("กำลังทำ"),
  ready: t("พร้อมเสิร์ฟ"),
  served: t("เสิร์ฟแล้ว"),
  void: t("ยกเลิก"),
};

export const PAY_LABEL = { cash: t("เงินสด"), promptpay: "PromptPay", delivery: "Delivery" } as const;
