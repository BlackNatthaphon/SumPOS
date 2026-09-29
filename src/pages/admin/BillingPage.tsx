import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { promptPayPayload } from "../../../shared/promptpay";
import { RENEW_MONTHS } from "../../../shared/schemas";
import { api } from "../../lib/api";
import { baht } from "../../lib/format";
import type { Billing } from "../../lib/types";
import { Badge, Button, Card, cx, ErrorText, PageHeader } from "../../components/ui";

const DAY = 86_400_000;
const dateFmt = new Intl.DateTimeFormat("th-TH", { dateStyle: "long", timeZone: "Asia/Bangkok" });
const SUB_STATUS = { pending: ["รอตรวจสอบ", "warn"], approved: ["สำเร็จ", "ok"], rejected: ["ไม่ผ่าน", "danger"] } as const;

export function BillingPage() {
  const qc = useQueryClient();
  const { data: b } = useQuery({ queryKey: ["billing"], queryFn: () => api.get<Billing>("/billing") });
  const [planId, setPlanId] = useState<string | null>(null);
  const [months, setMonths] = useState<number>(1);
  const [slip, setSlip] = useState<File | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const plan = b?.plans.find((p) => p.id === (planId ?? (b.plan?.active ? b.plan.id : b.plans[0]?.id)));
  const amount = (plan?.priceMonthly ?? 0) * months;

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
      <PageHeader title="แพ็กเกจ / ต่ออายุ" />

      <Card className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-sm text-muted">แพ็กเกจปัจจุบัน</div>
          <div className="text-xl font-semibold">
            {b.plan?.name ?? "—"} {b.status === "trial" && <Badge tone="warn">ทดลองใช้</Badge>}
          </div>
          {b.plan && (
            <div className="text-sm text-muted">
              พนักงาน {b.plan.maxUsers} คน · เมนู {b.plan.maxProducts} รายการ · {b.plan.maxBranches} สาขา
            </div>
          )}
        </div>
        <div className="text-right">
          <div className="text-sm text-muted">ใช้งานได้ถึง</div>
          <div className={cx("text-xl font-semibold", left <= 0 ? "text-danger" : left <= 7 && "text-warn")}>{dateFmt.format(b.paidUntil)}</div>
          <div className="text-sm text-muted">{left > 0 ? `เหลือ ${left} วัน` : "หมดอายุแล้ว"}</div>
        </div>
      </Card>

      {pending ? (
        <Card className="mb-6 border-warn bg-warn/10">
          <div className="font-semibold">ได้รับสลิปแล้ว รอผู้ให้บริการตรวจสอบ</div>
          <div className="text-sm text-muted">
            {b.plans.find((p) => p.id === pending.planId)?.name} × {pending.months} เดือน · {baht(pending.amount)} — ระบบจะต่ออายุให้ทันทีหลังอนุมัติ
          </div>
        </Card>
      ) : (
        <Card className="mb-6 space-y-5 p-5">
          <h2 className="text-lg font-semibold">ต่ออายุ / เปลี่ยนแพ็กเกจ</h2>
          {lastRejected && (
            <p className="rounded-lg bg-danger/10 p-3 text-sm text-danger">
              รายการล่าสุดไม่ผ่านการตรวจสอบ{lastRejected.note ? `: ${lastRejected.note}` : ""} — กรุณาส่งใหม่
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {b.plans.map((p) => (
              <button
                key={p.id}
                onClick={() => setPlanId(p.id)}
                aria-pressed={plan?.id === p.id}
                className={cx("rounded-xl border-2 p-4 text-left", plan?.id === p.id ? "border-brand" : "border-line hover:border-brand/50")}
              >
                <div className="font-semibold">{p.name}</div>
                <div className="text-xl font-bold tabular-nums">
                  {baht(p.priceMonthly)}
                  <span className="text-sm font-normal text-muted">/เดือน</span>
                </div>
                <div className="mt-1 text-sm text-muted">
                  พนักงาน {p.maxUsers} · เมนู {p.maxProducts} · {p.maxBranches} สาขา
                </div>
              </button>
            ))}
          </div>

          <div>
            <div className="mb-2 text-sm font-medium">ระยะเวลา</div>
            <div className="flex flex-wrap gap-2">
              {RENEW_MONTHS.map((m) => (
                <button key={m} onClick={() => setMonths(m)} aria-pressed={months === m} className={cx("h-10 rounded-full border px-4", months === m ? "border-brand bg-brand text-brand-fg" : "border-line")}>
                  {m} เดือน
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-5 rounded-xl bg-surface-2 p-4 md:grid-cols-[auto_1fr]">
            {qr && <img src={qr} alt="PromptPay QR" width={240} height={240} className="mx-auto rounded-lg bg-white p-2" />}
            <div className="space-y-2">
              <div className="text-sm text-muted">ยอดที่ต้องชำระ</div>
              <div className="text-3xl font-bold tabular-nums">{baht(amount)}</div>
              {pay.bankName && (
                <div className="text-sm">
                  โอนเข้า {pay.bankName} {pay.accountNo} <br />
                  ชื่อบัญชี {pay.accountName}
                </div>
              )}
              {pay.note && <div className="text-sm text-muted">{pay.note}</div>}
              {pay.contact && <div className="text-sm text-muted">ติดต่อ: {pay.contact}</div>}
              {!pay.promptpayId && !pay.bankName && <div className="text-sm text-warn">ผู้ให้บริการยังไม่ได้ตั้งค่าบัญชีรับเงิน กรุณาติดต่อผู้ให้บริการ</div>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => setSlip(e.target.files?.[0] ?? null)} />
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              {slip ? "เปลี่ยนสลิป" : "แนบสลิปการโอน"}
            </Button>
            {slip && <span className="truncate text-sm text-muted">{slip.name}</span>}
            <div className="flex-1" />
            <Button disabled={!slip || !plan} loading={submit.isPending} onClick={() => submit.mutate()}>
              ส่งหลักฐานการชำระ
            </Button>
          </div>
          <ErrorText error={submit.error} />
        </Card>
      )}

      <h2 className="mb-3 font-semibold">ประวัติ</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {b.history.map((h) => (
          <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <span>
              {b.plans.find((p) => p.id === h.planId)?.name ?? (h.months === 0 ? "ทดลองใช้" : "แพ็กเกจ")}
              {h.months > 0 && ` × ${h.months} เดือน`}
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
