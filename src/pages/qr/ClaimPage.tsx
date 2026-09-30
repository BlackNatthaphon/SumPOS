import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { api } from "../../lib/api";
import { baht, fmtDateTime } from "../../lib/format";
import { Button, Card, cx, ErrorText, Field, Input } from "../../components/ui";
import { LangSwitch } from "../../components/LangSwitch";
import { ln, lnVariant, t } from "../../lib/i18n";

type Status = "open" | "claimed" | "expired" | "void" | "not_found" | "disabled";
type Stage = "received" | "preparing" | "ready" | "done" | "void";

interface OrderInfo {
  shop: { name: string; logoUrl: string | null };
  status: Status;
  bill: { receiptNo: string | null; total: number; paidAt: number | null; expiresAt: number } | null;
  points: number;
  stamps: number;
  order: {
    orderNo: string;
    channelType: string;
    stage: Stage;
    items: { name: string; nameEn: string | null; variantName: string | null; variantNameEn: string | null; qty: number; kitchenStatus: string }[];
  } | null;
  lineUrl: string | null;
  lineTrackUrl: string | null;
}

const CLOSED: Record<Exclude<Status, "open" | "disabled">, string> = {
  claimed: t("บิลนี้รับแต้มไปแล้ว"),
  expired: t("หมดเวลารับแต้มแล้ว (ภายใน 3 วันหลังชำระ)"),
  void: t("บิลนี้ถูกยกเลิก"),
  not_found: t("ไม่พบบิลนี้"),
};

const STEPS: { key: Stage; label: string }[] = [
  { key: "received", label: t("รับออเดอร์") },
  { key: "preparing", label: t("กำลังทำ") },
  { key: "ready", label: t("พร้อมรับ") },
];

/** A short chime + vibration when the order turns ready (if the phone allows it). */
function announceReady() {
  try {
    navigator.vibrate?.([200, 100, 200, 100, 400]);
    const ctx = new AudioContext();
    [880, 1175, 1568].forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = f;
      osc.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.18);
      osc.stop(ctx.currentTime + i * 0.18 + 0.15);
    });
  } catch {
    // sound needs a tap on the page first; the screen still turns green
  }
}

/**
 * Behind the receipt QR: the order's live status (pick-up orders), a "tell me on LINE" button,
 * and — for a bill paid without a member — collecting its points/stamps once.
 */
export function ClaimPage() {
  const { token = "" } = useParams();
  const [phone, setPhone] = useState("");
  const { data, isLoading, error } = useQuery({
    queryKey: ["claim", token],
    queryFn: () => api.get<OrderInfo>(`/claim/${token}`),
    // follow the kitchen until the order is ready
    refetchInterval: (q) => (q.state.data?.order && ["received", "preparing"].includes(q.state.data.order.stage) ? 5000 : false),
  });
  const claim = useMutation({ mutationFn: () => api.post<{ earned: number; stamps: number }>(`/claim/${token}`, { phone }) });

  const stage = data?.order?.stage;
  const prev = useRef<Stage | undefined>(undefined);
  useEffect(() => {
    if (prev.current && prev.current !== "ready" && stage === "ready") announceReady();
    prev.current = stage;
  }, [stage]);

  if (isLoading) return <div className="p-10 text-center text-muted">{t("กำลังโหลด…")}</div>;
  if (error || !data) return <div className="p-10 text-center">{error?.message ?? t("ไม่พบบิลนี้")}</div>;

  const order = data.order;
  const showTracking = order && order.stage !== "void" && order.channelType !== "dine_in";
  const stepIndex = order ? STEPS.findIndex((s) => s.key === (order.stage === "done" ? "ready" : order.stage)) : -1;
  const hasRewards = data.points > 0 || data.stamps > 0;

  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col gap-4 p-4">
      <header className="flex items-center gap-3">
        {data.shop.logoUrl && <img src={data.shop.logoUrl} alt="" className="h-12 w-12 rounded-lg object-contain" />}
        <div className="min-w-0 flex-1 truncate text-lg font-semibold">{data.shop.name}</div>
        <LangSwitch />
      </header>

      {showTracking && (
        <Card className={cx("space-y-4 p-6 text-center transition-colors", (stage === "ready" || stage === "done") && "border-ok bg-ok/10")}>
          <div className="text-sm text-muted">{t("หมายเลขออเดอร์")}</div>
          <div className="text-6xl font-bold tabular-nums">#{order.orderNo}</div>
          {stage === "ready" ? (
            <div className="text-2xl font-bold text-ok">{t("✅ พร้อมรับแล้ว! มารับที่เคาน์เตอร์ได้เลย")}</div>
          ) : stage === "done" ? (
            <div className="text-lg text-ok">{t("รับออเดอร์แล้ว ขอบคุณค่ะ 🙏")}</div>
          ) : (
            <div className="text-lg">{t("กำลังเตรียมออเดอร์ของคุณ…")}</div>
          )}
          <ol className="grid grid-cols-3 gap-1 text-xs" aria-label={t("สถานะออเดอร์")}>
            {STEPS.map((s, i) => (
              <li key={s.key} className="space-y-1">
                <div className={cx("h-2 rounded-full", i <= stepIndex ? "bg-brand" : "bg-surface-2")} />
                <div className={i <= stepIndex ? "font-semibold" : "text-muted"}>{s.label}</div>
              </li>
            ))}
          </ol>
          {data.lineTrackUrl && (stage === "received" || stage === "preparing") && (
            <a href={data.lineTrackUrl} className="flex h-12 w-full items-center justify-center rounded-lg bg-[#06c755] font-semibold text-white">
              {t("🔔 แจ้งเตือนทาง LINE เมื่อพร้อม")}
            </a>
          )}
          {(stage === "received" || stage === "preparing") && <p className="text-xs text-muted">{t("เปิดหน้านี้ค้างไว้ได้ — หน้าจอจะเปลี่ยนเป็นสีเขียวและมีเสียงเมื่อพร้อม")}</p>}
          <ul className="space-y-1 border-t border-line pt-3 text-left text-sm">
            {order.items.map((i, n) => (
              <li key={n} className="flex justify-between gap-2">
                <span>
                  {i.qty}× {ln(i)}
                  {lnVariant(i) && ` (${lnVariant(i)})`}
                </span>
                <span className={i.kitchenStatus === "ready" || i.kitchenStatus === "served" ? "text-ok" : "text-muted"}>
                  {i.kitchenStatus === "ready" || i.kitchenStatus === "served" ? "✓" : "…"}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {data.status !== "disabled" && (claim.data || (data.status === "open" && hasRewards) || (!showTracking && data.status !== "open")) && (
        <Card className="space-y-4 p-6 text-center">
          {claim.data ? (
            <>
              <div className="text-5xl">🎉</div>
              {claim.data.earned > 0 && <div className="text-2xl font-bold">{t("ได้รับ +{0} แต้ม", claim.data.earned)}</div>}
              {claim.data.stamps > 0 && <div className="text-xl font-bold">{t("ได้ +{0} ดวงสะสม", claim.data.stamps)}</div>}
              <p className="text-muted">{t("แต้มถูกเก็บไว้ที่เบอร์ {0} แล้ว — แจ้งเบอร์นี้ครั้งหน้าเพื่อสะสมต่อหรือใช้แต้ม", phone)}</p>
              {data.lineUrl && <p className="text-sm text-muted">{t("เพิ่มร้านเป็นเพื่อนใน LINE เพื่อเช็คแต้มได้ทุกเมื่อ")}</p>}
            </>
          ) : data.status !== "open" ? (
            !showTracking && (
              <>
                <div className="text-4xl">🧾</div>
                <p className="text-lg">{CLOSED[data.status]}</p>
              </>
            )
          ) : (
            hasRewards && (
              <>
                <div>
                  <div className="text-sm text-muted">{t("บิล {0} · {1}", data.bill?.receiptNo ?? "-", data.bill?.paidAt ? fmtDateTime(data.bill.paidAt) : "")}</div>
                  <div className="text-sm text-muted">{t("ยอด {0}", baht(data.bill?.total ?? 0))}</div>
                  <div className="mt-2 text-3xl font-bold text-brand">
                    {[data.points > 0 ? t("รับ {0} แต้ม", data.points) : null, data.stamps > 0 ? t("{0} ดวง", data.stamps) : null].filter(Boolean).join(" + ")}
                  </div>
                </div>
                {data.lineUrl && (
                  <>
                    <a href={data.lineUrl} className="flex h-12 w-full items-center justify-center rounded-lg bg-[#06c755] font-semibold text-white">
                      {t("รับแต้มผ่าน LINE")}
                    </a>
                    <p className="text-xs text-muted">{t("เปิดแชท LINE ของร้านพร้อมข้อความ กดส่งได้เลย — ครั้งแรกระบบจะขอเบอร์โทรเพื่อสมัครสมาชิก")}</p>
                    <div className="flex items-center gap-3 text-xs text-muted">
                      <span className="h-px flex-1 bg-line" />
                      {t("หรือ")}
                      <span className="h-px flex-1 bg-line" />
                    </div>
                  </>
                )}
                <form
                  className="space-y-3 text-left"
                  onSubmit={(e) => {
                    e.preventDefault();
                    claim.mutate();
                  }}
                >
                  <Field label={t("เบอร์โทรศัพท์")} hint={t("ยังไม่เป็นสมาชิกก็ได้ — ระบบสมัครให้อัตโนมัติ")}>
                    <Input required inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08x-xxx-xxxx" className="h-12 text-lg" />
                  </Field>
                  <ErrorText error={claim.error} />
                  <Button type="submit" size="lg" className="w-full" loading={claim.isPending}>
                    {t("รับแต้ม")}
                  </Button>
                </form>
                {data.bill && <p className="text-xs text-muted">{t("รับได้ครั้งเดียว ภายใน {0}", fmtDateTime(data.bill.expiresAt))}</p>}
              </>
            )
          )}
        </Card>
      )}
    </div>
  );
}
