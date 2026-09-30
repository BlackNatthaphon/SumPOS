// PromptPay slip verification through SlipOK (slipok.com): reads the slip's QR, asks the bank
// whether that transfer really happened, and returns its amount and reference. Turned on by the
// SLIPOK_API_KEY and SLIPOK_BRANCH_ID secrets (a paid service, charged per slip).
import type { Env } from "../env";

export const slipEnabled = (env: Env) => !!(env.SLIPOK_API_KEY?.trim() && env.SLIPOK_BRANCH_ID?.trim());

export type SlipCheck =
  | { ok: true; transRef: string; amount: number; sender: string | null; receiverTail: string | null }
  | { ok: false; reason: string };

/** `amount` in satang; SlipOK compares it with the transfer and reports a mismatch. */
export async function verifySlip(env: Env, image: File, amount: number): Promise<SlipCheck> {
  const form = new FormData();
  form.append("files", image);
  form.append("amount", String(amount / 100));
  form.append("log", "true");
  const res = await fetch(`https://api.slipok.com/api/line/apikey/${env.SLIPOK_BRANCH_ID!.trim()}`, {
    method: "POST",
    headers: { "x-authorization": env.SLIPOK_API_KEY!.trim() },
    body: form,
  }).catch(() => null);
  if (!res) return { ok: false, reason: "เชื่อมต่อระบบตรวจสลิปไม่ได้" };
  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    code?: number;
    message?: string;
    data?: { transRef?: string; amount?: number; sender?: { displayName?: string }; receiver?: { proxy?: { value?: string }; account?: { value?: string } } };
  };
  if (!body.success || !body.data?.transRef) {
    // SlipOK codes: 1012 slip used before, 1013 amount does not match, 1014 wrong receiver, 1010/1011 unreadable
    const reason =
      body.code === 1012
        ? "สลิปนี้ถูกใช้ไปแล้ว"
        : body.code === 1013
          ? "ยอดในสลิปไม่ตรงกับยอดบิล"
          : body.code === 1014
            ? "บัญชีผู้รับในสลิปไม่ใช่บัญชีของร้าน"
            : "ตรวจสอบสลิปไม่ผ่าน — ลองถ่ายให้เห็น QR ชัดๆ";
    return { ok: false, reason };
  }
  const receiver = body.data.receiver?.proxy?.value ?? body.data.receiver?.account?.value ?? null;
  return {
    ok: true,
    transRef: body.data.transRef,
    amount: Math.round((body.data.amount ?? 0) * 100),
    sender: body.data.sender?.displayName ?? null,
    receiverTail: receiver ? receiver.replace(/\D/g, "").slice(-4) || null : null,
  };
}
