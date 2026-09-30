// PromptPay slip verification through SlipOK (slipok.com): reads the slip's QR, asks the bank
// whether that transfer really happened, and returns its amount and reference.
// Each shop can connect its own SlipOK account in its settings (it pays SlipOK directly, and
// SlipOK also checks the money went to that shop's account). A platform-wide account from the
// SLIPOK_API_KEY / SLIPOK_BRANCH_ID secrets is the fallback for shops that have none.
import type { Env } from "../env";

export type SlipCreds = { apiKey: string; branchId: string; source: "shop" | "platform" };

type ShopSlip = { slipokApiKey: string | null; slipokBranchId: string | null };

/** The shop's own SlipOK account, else the platform's, else null (feature off). */
export function slipCreds(env: Env, s: ShopSlip | null): SlipCreds | null {
  if (s?.slipokApiKey && s.slipokBranchId) return { apiKey: s.slipokApiKey, branchId: s.slipokBranchId, source: "shop" };
  const apiKey = env.SLIPOK_API_KEY?.trim();
  const branchId = env.SLIPOK_BRANCH_ID?.trim();
  return apiKey && branchId ? { apiKey, branchId, source: "platform" } : null;
}

const base = (branchId: string) => `https://api.slipok.com/api/line/apikey/${encodeURIComponent(branchId)}`;

/** Checks an API key + branch ID with SlipOK (used when a shop saves them). Returns the slips left. */
export async function slipQuota(creds: { apiKey: string; branchId: string }) {
  const res = await fetch(`${base(creds.branchId)}/quota`, { headers: { "x-authorization": creds.apiKey } }).catch(() => null);
  if (!res) return { ok: false as const, reason: "เชื่อมต่อ SlipOK ไม่ได้" };
  const body = (await res.json().catch(() => ({}))) as { success?: boolean; data?: { quota?: number; specialQuota?: number; overQuota?: number } };
  if (!res.ok || !body.success) return { ok: false as const, reason: "API Key หรือ Branch ID ไม่ถูกต้อง (SlipOK ปฏิเสธ)" };
  return { ok: true as const, quota: (body.data?.quota ?? 0) + (body.data?.specialQuota ?? 0) };
}

export type SlipCheck =
  | { ok: true; transRef: string; amount: number; sender: string | null; receiverTail: string | null }
  | { ok: false; reason: string };

/** `amount` in satang; SlipOK compares it with the transfer and reports a mismatch. */
export async function verifySlip(creds: SlipCreds, image: File, amount: number): Promise<SlipCheck> {
  const form = new FormData();
  form.append("files", image);
  form.append("amount", String(amount / 100));
  form.append("log", "true");
  const res = await fetch(base(creds.branchId), { method: "POST", headers: { "x-authorization": creds.apiKey }, body: form }).catch(() => null);
  if (!res) return { ok: false, reason: "เชื่อมต่อระบบตรวจสลิปไม่ได้" };
  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    code?: number;
    data?: { transRef?: string; amount?: number; sender?: { displayName?: string }; receiver?: { proxy?: { value?: string }; account?: { value?: string } } };
  };
  if (!body.success || !body.data?.transRef) {
    // SlipOK codes: 1012 slip used before, 1013 amount does not match, 1014 wrong receiver,
    // 1003/1004 quota or package ran out, 1010/1011 unreadable
    const reason =
      body.code === 1012
        ? "สลิปนี้ถูกใช้ไปแล้ว"
        : body.code === 1013
          ? "ยอดในสลิปไม่ตรงกับยอดบิล"
          : body.code === 1014
            ? "บัญชีผู้รับในสลิปไม่ใช่บัญชีของร้าน"
            : body.code === 1003 || body.code === 1004
              ? "โควตาตรวจสลิปของ SlipOK หมด — เติมแพ็กเกจที่ slipok.com"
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
