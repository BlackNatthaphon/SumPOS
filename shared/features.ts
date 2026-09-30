// Paid features a plan can include. Everything else (POS, tables/QR ordering, PromptPay,
// receipts, shifts, KDS, quick sale/offline, basic reports, members + points, LINE alerts)
// works on every plan. Which plan gets what is set by the platform owner on the plans page.
import { t } from "./i18n-lite";

export const FEATURES = ["stock", "promotions", "loyalty_plus", "queue", "timeclock", "tax_invoice", "ai"] as const;
export type Feature = (typeof FEATURES)[number];

/** Thai source strings (translated by the caller's t()). */
export const FEATURE_INFO: Record<Feature, { name: string; desc: string }> = {
  stock: { name: t("สต็อกและต้นทุน"), desc: t("วัตถุดิบ สูตรอาหาร ตัดสต็อกอัตโนมัติ รับของ ตรวจนับ ต้นทุนและกำไรจริง") },
  promotions: { name: t("โปรโมชัน / คูปอง"), desc: t("ลด % หรือบาท ซื้อ X แถม Y Happy hour และคูปองโค้ด") },
  loyalty_plus: { name: t("บัตรสะสมดวง + การตลาด LINE"), desc: t("บัตรสะสมดวง คูปองดึงลูกค้ากลับ คูปองวันเกิด ขอรีวิว") },
  queue: { name: t("คิวและหน้าจอลูกค้า"), desc: t("บัตรคิวออนไลน์ จอเรียกคิว และจอแสดงบิลฝั่งลูกค้า") },
  timeclock: { name: t("ลงเวลาพนักงาน"), desc: t("เข้า-ออกงานด้วย PIN สรุปชั่วโมงรายเดือน") },
  tax_invoice: { name: t("ใบกำกับภาษีเต็มรูป"), desc: t("ออกใบกำกับภาษีเต็มรูปให้ลูกค้าบริษัท") },
  ai: { name: t("ผู้ช่วย AI"), desc: t("ถ่ายรูปเมนูให้ AI สร้างเมนู และคำแนะนำจาก AI ในสรุปยอดทุกเช้า") },
};

export const isFeature = (v: string): v is Feature => (FEATURES as readonly string[]).includes(v);
