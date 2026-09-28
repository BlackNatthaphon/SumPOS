import { formatMoney } from "../../shared/money";
import type { ChannelType, KitchenStatus } from "./types";

export { formatMoney };
export const baht = (satang: number) => `฿${formatMoney(satang)}`;

const timeFmt = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
const dateTimeFmt = new Intl.DateTimeFormat("th-TH", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Bangkok" });
export const fmtTime = (ts: number) => timeFmt.format(ts);
export const fmtDateTime = (ts: number) => dateTimeFmt.format(ts);

export const minutesAgo = (ts: number) => Math.max(0, Math.floor((Date.now() - ts) / 60_000));

export const CHANNEL_LABEL: Record<ChannelType, string> = { dine_in: "ทานที่ร้าน", takeaway: "กลับบ้าน", delivery: "Delivery" };

export const KITCHEN_LABEL: Record<KitchenStatus, string> = {
  new: "ยังไม่ส่ง",
  sent: "รอทำ",
  preparing: "กำลังทำ",
  ready: "พร้อมเสิร์ฟ",
  served: "เสิร์ฟแล้ว",
  void: "ยกเลิก",
};

export const PAY_LABEL = { cash: "เงินสด", promptpay: "PromptPay", delivery: "Delivery" } as const;
