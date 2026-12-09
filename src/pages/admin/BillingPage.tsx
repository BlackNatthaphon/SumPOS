import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { promptPayPayload } from "../../../shared/promptpay";
import { RENEW_MONTHS, renewalAmount } from "../../../shared/schemas";
import { api } from "../../lib/api";
import { baht } from "../../lib/format";
import type { Billing } from "../../lib/types";
import { Badge, Button, Card, cx, ErrorText, PageHeader } from "../../components/ui";
import { t, LOCALE } from "../../lib/i18n";
import { FEATURE_INFO, FEATURES } from "../../../shared/features";

const DAY = 86_400_000;
const dateFmt = new Intl.DateTimeFormat(LOCALE, { dateStyle: "long", timeZone: "Asia/Bangkok" });
const SUB_STATUS = { pending: [t("รอตรวจสอบ"), "warn"], approved: [t("สำเร็จ"), "ok"], rejected: [t("ไม่ผ่าน"), "danger"] } as const;

/** "Invite a shop": both get a free month when the invited shop makes its first payment. */
function ReferralCard({ referral }: { referral: NonNullable<Billing["referral"]> }) {
  const [copied, setCopied] = useState(false);
  const rewarded = referral.shops.filter((s) => s.rewardedAt).length;
  return (
    <Card className="mb-6 space-y-3 border-brand/40 bg-brand/5">
      <div>
        <div className="font-semibold">{t("🎁 ชวนร้านเพื่อนมาใช้ รับฟรี 1 เดือนทั้งสองร้าน")}</div>
        <p className="text-sm text-muted">{t("ส่งลิงก์นี้ให้ร้านอื่น เมื่อร้านนั้นต่ออายุแบบชำระเงินครั้งแรก ทั้งคุณและร้านนั้นได้ใช้ฟรีเพิ่ม 1 เดือน")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg bg-surface px-3 py-2 text-sm">{referral.url}</code>
        <Button
          variant="secondary"
          size="sm"
          onClick={async () => {
            await navigator.clipboard?.writeText(referral.url).catch(() => {});
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? t("คัดลอกแล้ว ✓") : t("คัดลอกลิงก์")}
        </Button>
        <a
          className="inline-flex h-8 items-center rounded-lg bg-[#06c755] px-3 text-sm font-medium text-white"
          href={`https://line.me/R/msg/text/?${encodeURIComponent(t("ลองใช้ระบบ POS ร้านอาหารตัวนี้ดู ใช้ง่ายมาก ทดลองฟรี 14 วัน 👉 {0}", referral.url))}`}
          target="_blank"
          rel="noreferrer"
        >
          {t("แชร์ทาง LINE")}
        </a>
      </div>
      <p className="text-sm">{t("ชวนแล้ว {0} ร้าน · ได้รับฟรีแล้ว {1} เดือน", referral.shops.length, rewarded)}</p>
    </Card>
  );
}

export function BillingPage() {
  const qc = useQueryClient();
  const { data: b } = useQuery({ queryKey: ["billing"], queryFn: () => api.get<Billing>("/billing") });
  const [planId, setPlanId] = useState<string | null>(null);
  const [months, setMonths] = useState<number>(1);
  const [slip, setSlip] = useState<File | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // only paid plans can be bought; Free needs nothing
  const paid = b?.plans.filter((p) => p.priceMonthly > 0) ?? [];
  const plan = paid.find((p) => p.id === planId) ?? paid.find((p) => p.id === b?.plan?.id) ?? paid[0];
  const amount = plan ? renewalAmount(plan.priceMonthly, months) : 0;

  useEffect(() => {
    if (!b?.payment.promptpayId || !amount) return setQr(null);
    QRCode.toDataURL(promptPayPayload(b.payment.promptpayId, amount), { width: 240, margin: 1 }).then(setQr);
  }, [b?.payment.promptpayId, amount]);

  const submit = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append("planId", plan!.id);
      fd.append("months", String(months));
      fd.append("slip", slip!);
      return api.post("/billing/renew", fd);
    },
    onSuccess: () => {
      setSlip(null);
      qc.invalidateQueries({ queryKey: ["billing"] });
    },
  });

  if (!b) return null;
  const left = Math.ceil((b.paidUntil - Date.now()) / DAY);
  const pending = b.history.find((h) => h.status === "pending");
  const lastRejected = b.history[0]?.status === "rejected" ? b.history[0] : null;
  const pay = b.payment;

  return (
    <>
      <PageHeader title={t("แพ็กเกจ / ต่ออายุ")} />
      {b.referral && <ReferralCard referral={b.referral} />}

      <Card className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-sm text-muted">{t("แพ็กเกจปัจจุบัน")}</div>
          <div className="text-xl font-semibold">
            {b.plan?.name ?? "—"} {b.onPaidPlan && b.status === "trial" && <Badge tone="warn">{t("ทดลองใช้")}</Badge>}
          </div>
          {b.plan && (
            <div className="text-sm text-muted">
              {t("พนักงาน")}{" "}{b.plan.maxUsers}{" "}{t("คน · เมนู")}{" "}{b.plan.maxProducts}{" "}{t("รายการ ·")}{" "}{b.plan.maxBranches}{" "}{t("สาขา")}
            </div>
          )}
        </div>
        {b.onPaidPlan ? (
          <div className="text-right">
            <div className="text-sm text-muted">{t("ใช้งานได้ถึง")}</div>
            <div className={cx("text-xl font-semibold", left <= 7 && "text-warn")}>{dateFmt.format(b.paidUntil)}</div>
            <div className="text-sm text-muted">{t("เหลือ {0} วัน — หมดแล้วร้านใช้แพ็กเกจฟรีต่อได้", left)}</div>
          </div>
        ) : (
          <div className="text-right text-sm text-muted">{t("แพ็กเกจฟรีใช้ได้ตลอด ไม่มีวันหมดอายุ")}</div>
        )}
      </Card>

      {pending ? (
        <Card className="mb-6 border-warn bg-warn/10">
          <div className="font-semibold">{t("ได้รับสลิปแล้ว รอผู้ให้บริการตรวจสอบ")}</div>
          <div className="text-sm text-muted">
            {b.plans.find((p) => p.id === pending.planId)?.name} × {pending.months}{" "}{t("เดือน ·")}{" "}{baht(pending.amount)}{" "}{t("— ระบบจะต่ออายุให้ทันทีหลังอนุมัติ")}
          </div>
        </Card>
      ) : (
        <Card className="mb-6 space-y-5 p-5">
          <h2 className="text-lg font-semibold">{b.onPaidPlan ? t("ต่ออายุ Pro") : t("อัปเกรดเป็น Pro")}</h2>
          {lastRejected && (
            <p className="rounded-lg bg-danger/10 p-3 text-sm text-danger">
              {t("รายการล่าสุดไม่ผ่านการตรวจสอบ")}{lastRejected.note ? `: ${lastRejected.note}` : ""}{" "}{t("— กรุณาส่งใหม่")}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {b.plans.map((p) => (
              <button
                key={p.id}
                disabled={p.priceMonthly <= 0}
                onClick={() => setPlanId(p.id)}
                aria-pressed={plan?.id === p.id}
                className={cx("rounded-xl border-2 p-4 text-left disabled:cursor-default", plan?.id === p.id ? "border-brand" : "border-line hover:border-brand/50 disabled:hover:border-line")}
              >
                <div className="font-semibold">{p.name}</div>
                <div className="text-xl font-bold tabular-nums">
                  {p.priceMonthly > 0 ? (
                    <>
                      {baht(p.priceMonthly)}
                      <span className="text-sm font-normal text-muted">{t("/เดือน")}</span>
                    </>
                  ) : (
                    t("ฟรีตลอด")
                  )}
                </div>
                {p.priceMonthly > 0 && <div className="text-sm text-ok">{t("รายปี {0} (ฟรี 2 เดือน)", baht(renewalAmount(p.priceMonthly, 12)))}</div>}
                <div className="mt-1 text-sm text-muted">
                  {t("พนักงาน")}{" "}{p.maxUsers}{" "}{t("· เมนู")}{" "}{p.maxProducts} · {p.maxBranches}{" "}{t("สาขา")}
                </div>
                <ul className="mt-2 space-y-0.5 text-sm">
                  <li className="text-ok">✓ {t("ขายหน้าร้าน โต๊ะ/QR PromptPay สมาชิก LINE")}</li>
                  {FEATURES.map((k) => (
                    <li key={k} className={p.features?.includes(k) ? "text-ok" : "text-muted line-through"}>
                      {p.features?.includes(k) ? "✓" : "—"} {t(FEATURE_INFO[k].name)}
                    </li>
                  ))}
                </ul>
              </button>
            ))}
          </div>

          <div>
            <div className="mb-2 text-sm font-medium">{t("ระยะเวลา")}</div>
            <div className="flex flex-wrap gap-2">
              {RENEW_MONTHS.map((m) => (
                <button key={m} onClick={() => setMonths(m)} aria-pressed={months === m} className={cx("h-10 rounded-full border px-4", months === m ? "border-brand bg-brand text-brand-fg" : "border-line")}>
                  {m}{" "}{t("เดือน")}
                  {m === 12 && <span className="ml-1 font-semibold">{t("(จ่าย 10)")}</span>}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-5 rounded-xl bg-surface-2 p-4 md:grid-cols-[auto_1fr]">
            {qr && <img src={qr} alt="PromptPay QR" width={240} height={240} className="mx-auto rounded-lg bg-white p-2" />}
            <div className="space-y-2">
              <div className="text-sm text-muted">{t("ยอดที่ต้องชำระ")}</div>
              <div className="text-3xl font-bold tabular-nums">{baht(amount)}</div>
              {pay.bankName && (
                <div className="text-sm">
                  {t("โอนเข้า")}{" "}{pay.bankName} {pay.accountNo} <br />
                  {t("ชื่อบัญชี")}{" "}{pay.accountName}
                </div>
              )}
              {pay.note && <div className="text-sm text-muted">{pay.note}</div>}
              {pay.contact && <div className="text-sm text-muted">{t("ติดต่อ:")}{" "}{pay.contact}</div>}
              {!pay.promptpayId && !pay.bankName && <div className="text-sm text-warn">{t("ผู้ให้บริการยังไม่ได้ตั้งค่าบัญชีรับเงิน กรุณาติดต่อผู้ให้บริการ")}</div>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => setSlip(e.target.files?.[0] ?? null)} />
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              {slip ? t("เปลี่ยนสลิป") : t("แนบสลิปการโอน")}
            </Button>
            {slip && <span className="truncate text-sm text-muted">{slip.name}</span>}
            <div className="flex-1" />
            <Button disabled={!slip || !plan} loading={submit.isPending} onClick={() => submit.mutate()}>
              {t("ส่งหลักฐานการชำระ")}
            </Button>
          </div>
          <ErrorText error={submit.error} />
        </Card>
      )}

      <h2 className="mb-3 font-semibold">{t("ประวัติ")}</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {b.history.map((h) => (
          <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <span>
              {b.plans.find((p) => p.id === h.planId)?.name ?? (h.months === 0 ? t("ทดลองใช้") : t("แพ็กเกจ"))}
              {h.months > 0 && t(" × {0} เดือน", h.months)}
              {h.startsAt > 0 && <span className="text-muted"> · {dateFmt.format(h.startsAt)} – {dateFmt.format(h.endsAt)}</span>}
            </span>
            <span className="flex items-center gap-2">
              <span className="tabular-nums">{baht(h.amount)}</span>
              <Badge tone={SUB_STATUS[h.status][1]}>{SUB_STATUS[h.status][0]}</Badge>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
