import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { AppEnv } from "../env";
import { requirePerm, requireTenant, requireUser } from "../middleware";
import { fail } from "../lib/http";
import { rateLimit } from "../lib/rate-limit";
import { slipCreds, verifySlip } from "../lib/slip";
import { getSettings } from "./settings";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** Checks a customer's PromptPay slip before the cashier confirms payment. */
export const slipRoutes = new Hono<AppEnv>().use(requireTenant, requireUser, requirePerm("pos")).post("/verify", async (c) => {
  const tenantId = c.var.tenant!.id;
  const s = await getSettings(c.var.db, tenantId);
  const creds = slipCreds(c.env, s);
  if (!creds) return fail(422, "ยังไม่ได้เปิดระบบตรวจสลิป");
  await rateLimit(c.env, `slip:${tenantId}`, 60, 600);
  const form = await c.req.formData();
  const file = form.get("slip");
  const amount = Number(form.get("amount"));
  if (!(file instanceof File) || !IMAGE_TYPES.includes(file.type)) return fail(422, "กรุณาถ่ายรูปหรือเลือกรูปสลิป");
  if (file.size > 5 * 1024 * 1024) return fail(422, "ไฟล์ต้องไม่เกิน 5MB");
  if (!Number.isInteger(amount) || amount <= 0) return fail(422, "ยอดไม่ถูกต้อง");

  const res = await verifySlip(creds, file, amount);
  if (!res.ok) return fail(422, res.reason);
  if (res.amount !== amount) return fail(422, "ยอดในสลิปไม่ตรงกับยอดบิล");
  // the transfer must have gone to this shop's PromptPay (compared on the last digits the bank
  // shows); a shop's own SlipOK account also checks the receiver itself
  const shopTail = s.promptpayId?.replace(/\D/g, "").slice(-4);
  if (res.receiverTail && shopTail && res.receiverTail !== shopTail) return fail(422, "บัญชีผู้รับในสลิปไม่ใช่บัญชีของร้าน");
  const used = await c.var.db.query.payments.findFirst({ where: and(eq(schema.payments.tenantId, tenantId), eq(schema.payments.slipRef, res.transRef)) });
  if (used) return fail(409, "สลิปนี้ถูกใช้ไปแล้ว");
  return c.json({ transRef: res.transRef, amount: res.amount, sender: res.sender });
});
