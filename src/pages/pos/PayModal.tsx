import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import QRCode from "qrcode";
import { promptPayPayload } from "../../../shared/promptpay";
import { toSatang } from "../../../shared/money";
import { baht } from "../../lib/format";
import type { Order, Settings } from "../../lib/types";
import { Button, cx, ErrorText, Field, Input, Modal } from "../../components/ui";
import { t } from "../../lib/i18n";
import { showPromptPay } from "../../lib/display";
import { api } from "../../lib/api";

type Method = "cash" | "promptpay" | "delivery";

export interface PayInput {
  method: Method;
  /** cash only */
  received?: number;
  ref?: string;
  /** bank reference of a verified PromptPay slip */
  slipRef?: string;
}

type Payable = Pick<Order, "total" | "channelType" | "externalRef" | "gpAmount"> &
  Partial<Pick<Order, "subtotal" | "discount" | "serviceCharge" | "vat" | "promotions" | "loyaltyDiscount" | "pointsRedeemed" | "stampDiscount">> & { channel: { name: string } | null };

/** Splits an amount into n shares that add up exactly (whole satang; the last share absorbs the rest). */
export function splitAmount(total: number, n: number) {
  const each = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? total - each * (n - 1) : each));
}

/** Photo of the customer's slip → checked with the bank (amount, not used before, right account). */
function SlipCheck({ amount, verified, onVerified }: { amount: number; verified: { transRef: string; sender: string | null } | null; onVerified: (v: { transRef: string; sender: string | null } | null) => void }) {
  const check = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("slip", file);
      fd.append("amount", String(amount));
      return api.post<{ transRef: string; amount: number; sender: string | null }>("/slip/verify", fd);
    },
    onSuccess: (r) => onVerified({ transRef: r.transRef, sender: r.sender }),
    onError: () => onVerified(null),
  });
  if (verified) {
    return (
      <div className="w-full rounded-lg bg-ok/10 p-3 text-center text-sm text-ok">
        ✅ {t("สลิปถูกต้อง · {0}", baht(amount))}
        {verified.sender && ` · ${verified.sender}`}
      </div>
    );
  }
  return (
    <div className="w-full space-y-1">
      <label className={cx("flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-brand text-brand", check.isPending && "opacity-60")}>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          disabled={check.isPending}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) check.mutate(f);
            e.target.value = "";
          }}
        />
        {check.isPending ? t("กำลังตรวจสลิป…") : t("📷 ถ่ายรูปสลิปเพื่อตรวจ")}
      </label>
      <ErrorText error={check.error} />
    </div>
  );
}

/** One PromptPay QR per person; staff tick each share as its payment arrives. */
function SplitQrs({ promptpayId, shares, paid, onToggle }: { promptpayId: string; shares: number[]; paid: number[]; onToggle: (i: number) => void }) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    Promise.all(shares.map((amount) => QRCode.toDataURL(promptPayPayload(promptpayId, amount), { width: 200, margin: 1 }))).then((u) => alive && setUrls(u));
    return () => {
      alive = false;
    };
  }, [promptpayId, shares.join()]);
  return (
    <div className="w-full space-y-2">
      <div className="grid max-h-[50vh] grid-cols-2 gap-2 overflow-auto">
        {shares.map((amount, i) => (
          <label key={i} className={cx("flex cursor-pointer flex-col items-center gap-1 rounded-lg border p-2", paid.includes(i) ? "border-ok bg-ok/10" : "border-line")}>
            {urls[i] ? <img src={urls[i]} alt={t("คนที่ {0}", i + 1)} className="w-full max-w-[160px] rounded bg-white p-1" /> : <div className="aspect-square w-full max-w-[160px]" />}
            <span className="text-sm font-semibold tabular-nums">
              {t("คนที่ {0}", i + 1)} · {baht(amount)}
            </span>
            <span className="flex items-center gap-1 text-xs">
              <input type="checkbox" className="accent-brand" checked={paid.includes(i)} onChange={() => onToggle(i)} />
              {t("ได้รับเงินแล้ว")}
            </span>
          </label>
        ))}
      </div>
      <p className="text-center text-xs text-muted">{t("ติ๊กเมื่อยอดของแต่ละคนเข้าบัญชีแล้ว จึงจะกดยืนยันได้")}</p>
    </div>
  );
}

/** How the bill got from the item total to what is paid, so the discounts are visible. */
function Breakdown({ order, vatMode }: { order: Payable; vatMode: Settings["vatMode"] }) {
  const rows: [string, number][] = [
    ...(order.promotions ?? []).map((p): [string, number] => [p.name, -p.amount]),
    [t("ส่วนลด"), -(order.discount ?? 0)],
    [t("ของฟรีจากบัตรสะสม"), -(order.stampDiscount ?? 0)],
    [t("ใช้แต้ม {0} แต้ม", order.pointsRedeemed ?? 0), -(order.loyaltyDiscount ?? 0)],
    ["Service charge", order.serviceCharge ?? 0],
    ["VAT", vatMode === "excluded" ? (order.vat ?? 0) : 0],
  ].filter(([, v]) => v !== 0) as [string, number][];
  if (!rows.length || order.subtotal === undefined) return null;
  return (
    <div className="mb-4 space-y-1 rounded-lg bg-surface-2 p-3 text-sm">
      <div className="flex justify-between text-muted">
        <span>{t("รวม")}</span>
        <span className="tabular-nums">{baht(order.subtotal)}</span>
      </div>
      {rows.map(([label, v]) => (
        <div key={label} className={cx("flex justify-between", v < 0 ? "text-ok" : "text-muted")}>
          <span>{label}</span>
          <span className="tabular-nums">{v < 0 ? `-${baht(-v)}` : baht(v)}</span>
        </div>
      ))}
      <div className="flex justify-between border-t border-line pt-1 font-semibold">
        <span>{t("ยอดสุทธิ")}</span>
        <span className="tabular-nums">{baht(order.total)}</span>
      </div>
    </div>
  );
}

/** Collects payment details; `onPay` decides where the payment goes (server or local queue). */
export function PayModal({
  order,
  settings,
  onClose,
  onPay,
  onPaid,
}: {
  order: Payable;
  settings: Settings;
  onClose: () => void;
  onPay: (p: PayInput) => Promise<unknown>;
  onPaid: () => void;
}) {
  const isDelivery = order.channelType === "delivery";
  const [method, setMethod] = useState<Method>(isDelivery ? "delivery" : "cash");
  const [received, setReceived] = useState("");
  const [ref, setRef] = useState(order.externalRef ?? "");
  const [qr, setQr] = useState<string | null>(null);

  // PromptPay split: each person scans their own share (the last share takes the odd satang)
  const [people, setPeople] = useState(1);
  const [slip, setSlip] = useState<{ transRef: string; sender: string | null } | null>(null);
  const [paidShares, setPaidShares] = useState<number[]>([]);
  const shares = splitAmount(order.total, people);
  const splitDone = people === 1 || paidShares.length === people;

  const receivedSatang = received ? toSatang(Number(received)) : order.total;
  const change = receivedSatang - order.total;

  useEffect(() => {
    if (method !== "promptpay" || !settings.promptpayId) {
      showPromptPay(null);
      return;
    }
    const payload = promptPayPayload(settings.promptpayId, order.total);
    QRCode.toDataURL(payload, { width: 280, margin: 1 }).then(setQr);
    // the customer screen shows the same QR, big
    showPromptPay(payload);
  }, [method, settings.promptpayId, order.total]);

  const pay = useMutation({
    mutationFn: () =>
      onPay({
        method,
        ...(method === "cash" ? { received: receivedSatang } : {}),
        ...(ref.trim() ? { ref: ref.trim() } : method === "promptpay" && people > 1 ? { ref: `split ${people}` } : {}),
        ...(method === "promptpay" && people === 1 && slip ? { slipRef: slip.transRef } : {}),
      }),
    onSuccess: onPaid,
    // the local queue must work offline; server calls fail fast with a clear error instead
    networkMode: "always",
  });

  const quick = [...new Set([order.total, ...[10000, 50000, 100000].filter((v) => v > order.total)])];
  const methods: { key: Method; label: string }[] = isDelivery
    ? [{ key: "delivery", label: "Delivery" }]
    : [
        { key: "cash", label: t("เงินสด") },
        { key: "promptpay", label: "PromptPay" },
      ];

  return (
    <Modal open onClose={onClose} title={t("ชำระเงิน {0}", baht(order.total))}>
      <Breakdown order={order} vatMode={settings.vatMode} />
      <div className="mb-4 grid grid-cols-2 gap-2">
        {methods.map((m) => (
          <button
            key={m.key}
            onClick={() => setMethod(m.key)}
            aria-pressed={method === m.key}
            className={cx("h-12 rounded-lg border font-medium", method === m.key ? "border-brand bg-brand text-brand-fg" : "border-line")}
          >
            {m.label}
          </button>
        ))}
      </div>

      {method === "cash" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {quick.map((v) => (
              <Button key={v} variant="secondary" size="lg" onClick={() => setReceived(String(v / 100))}>
                {v === order.total ? t("พอดี") : baht(v)}
              </Button>
            ))}
          </div>
          <Field label={t("รับเงินมา (บาท)")}>
            <Input type="number" inputMode="decimal" min={0} step="0.01" value={received} onChange={(e) => setReceived(e.target.value)} placeholder={String(order.total / 100)} className="h-12 text-lg" />
          </Field>
          <div className={cx("rounded-lg p-3 text-center text-lg", change < 0 ? "bg-danger/10 text-danger" : "bg-ok/10")}>
            {change < 0 ? t("ขาดอีก {0}", baht(-change)) : t("เงินทอน {0}", baht(change))}
          </div>
        </div>
      )}

      {method === "promptpay" &&
        (settings.promptpayId ? (
          <div className="flex flex-col items-center gap-2">
            <div className="flex items-center gap-2 self-stretch text-sm">
              <span>{t("แบ่งจ่าย")}</span>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setPeople(n);
                    setPaidShares([]);
                  }}
                  aria-pressed={people === n}
                  className={cx("h-8 w-8 rounded-full", people === n ? "bg-brand text-brand-fg" : "border border-line")}
                >
                  {n}
                </button>
              ))}
              <span className="text-muted">{t("คน")}</span>
            </div>
            {people === 1 ? (
              <>
                {qr ? <img src={qr} alt="PromptPay QR" width={280} height={280} className="rounded-lg bg-white p-2" /> : <div className="h-[280px]" />}
                <div className="text-sm text-muted">{t("สแกนจ่าย")}{" "}{baht(order.total)}{" "}{t("— ตรวจสอบยอดเข้าก่อนกดยืนยัน")}</div>
                {settings.features?.slipVerify && <SlipCheck amount={order.total} verified={slip} onVerified={setSlip} />}
              </>
            ) : (
              <SplitQrs promptpayId={settings.promptpayId} shares={shares} paid={paidShares} onToggle={(i) => setPaidShares((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))} />
            )}
          </div>
        ) : (
          <p className="text-danger">{t("ยังไม่ได้ตั้งค่า PromptPay ID ที่ “ตั้งค่าร้าน”")}</p>
        ))}

      {method === "delivery" && (
        <div className="space-y-2">
          <p className="text-muted">
            {t("ยอดจะเก็บโดย")}{" "}{order.channel?.name}
            {order.gpAmount > 0 && t(" (หัก GP {0})", baht(order.gpAmount))}
          </p>
          <Field label={t("เลขออเดอร์จากแอป (ถ้ามี)")}>
            <Input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={100} />
          </Field>
        </div>
      )}

      <div className="mt-5 space-y-2">
        <ErrorText error={pay.error} />
        <Button
          size="lg"
          className="w-full"
          loading={pay.isPending}
          disabled={(method === "cash" && change < 0) || (method === "promptpay" && (!settings.promptpayId || !splitDone))}
          onClick={() => pay.mutate()}
        >
          {t("ยืนยันรับชำระ")}
        </Button>
      </div>
    </Modal>
  );
}
