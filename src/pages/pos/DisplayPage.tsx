import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { useRealtime } from "../../lib/realtime";
import { useTenant } from "../../lib/auth";
import { baht } from "../../lib/format";
import { idleDisplay, type DisplayState } from "../../lib/display";
import { useQrDataUrl } from "../../components/LineJoinQr";
import { ShopLogo } from "../../components/ShopLogo";
import { ln, t } from "../../lib/i18n";

/**
 * Customer-facing screen (a tablet turned towards the customer). Shows the bill as it is
 * rung up, a big PromptPay QR when paying, then "thank you" and the change. Driven live by
 * the POS device that has "send bill to customer screen" turned on.
 */
export function DisplayPage() {
  const { data: tenant } = useTenant();
  const [state, setState] = useState<DisplayState>(idleDisplay);
  useRealtime((e) => {
    if (e.type === "display") setState((e.state as DisplayState | null) ?? idleDisplay);
  });
  useEffect(() => {
    api
      .get<{ state: DisplayState | null }>("/display")
      .then((r) => r.state && setState(r.state))
      .catch(() => {});
  }, []);
  // "thank you" goes back to the welcome screen by itself
  useEffect(() => {
    if (state.mode !== "thanks") return;
    const it = setTimeout(() => setState(idleDisplay), 20_000);
    return () => clearTimeout(it);
  }, [state]);
  const qr = useQrDataUrl(state.mode === "pay" ? state.promptpay : null, 360);

  if (state.mode === "idle" || (state.mode === "cart" && !state.items.length)) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-6 bg-bg p-8 text-center">
        <ShopLogo size={140} />
        <div className="text-5xl font-bold">{tenant?.shopName}</div>
        <div className="text-2xl text-muted">{t("ยินดีต้อนรับ")}</div>
      </div>
    );
  }

  if (state.mode === "thanks") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-6 bg-ok/10 p-8 text-center">
        <div className="text-7xl">🙏</div>
        <div className="text-5xl font-bold">{t("ขอบคุณค่ะ")}</div>
        {!!state.change && <div className="text-4xl">{t("เงินทอน {0}", baht(state.change))}</div>}
        <div className="text-xl text-muted">{t("สแกน QR บนใบเสร็จเพื่อสะสมแต้มและดูสถานะออเดอร์")}</div>
      </div>
    );
  }

  return (
    <div className="grid h-full grid-cols-1 bg-bg md:grid-cols-[3fr_2fr]">
      <section className="flex min-h-0 flex-col p-6">
        <div className="mb-4 flex items-center gap-3">
          <ShopLogo size={48} />
          <div className="text-2xl font-bold">{tenant?.shopName}</div>
          {state.orderNo && <div className="ml-auto text-xl text-muted">#{state.orderNo}</div>}
        </div>
        <ul className="min-h-0 flex-1 divide-y divide-line overflow-auto text-2xl">
          {state.items.map((i, n) => (
            <li key={n} className="flex justify-between gap-4 py-3">
              <span>
                <span className="tabular-nums text-muted">{i.qty}×</span> {ln(i)}
              </span>
              <span className="tabular-nums">{baht(i.lineTotal)}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col justify-center gap-4 border-t border-line bg-surface p-8 md:border-l md:border-t-0">
        {state.discount > 0 && (
          <>
            <div className="flex justify-between text-2xl text-muted">
              <span>{t("รวม")}</span>
              <span className="tabular-nums">{baht(state.subtotal)}</span>
            </div>
            <div className="flex justify-between text-2xl text-ok">
              <span>{t("ส่วนลด")}</span>
              <span className="tabular-nums">-{baht(state.discount)}</span>
            </div>
          </>
        )}
        <div className="flex items-end justify-between">
          <span className="text-3xl">{t("ยอดชำระ")}</span>
          <span className="text-6xl font-black tabular-nums">{baht(state.total)}</span>
        </div>
        {state.mode === "pay" && (
          <div className="mt-4 flex flex-col items-center gap-2">
            {qr ? <img src={qr} alt="PromptPay QR" className="w-full max-w-[360px] rounded-xl bg-white p-3" /> : <div className="h-[360px]" />}
            <div className="text-xl">{t("สแกนจ่ายด้วยแอปธนาคาร")}</div>
          </div>
        )}
      </section>
    </div>
  );
}
