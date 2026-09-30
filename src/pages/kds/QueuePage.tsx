import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../../lib/api";
import { useRealtime } from "../../lib/realtime";
import { useTenant } from "../../lib/auth";
import { ShopLogo } from "../../components/ShopLogo";
import { t } from "../../lib/i18n";

/** Ding-dong when a new number is ready (the screen needs one tap first to allow sound). */
function chime() {
  try {
    const ctx = new AudioContext();
    [988, 784].forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = f;
      osc.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.35);
      osc.stop(ctx.currentTime + i * 0.35 + 0.3);
    });
  } catch {
    // sound not allowed yet
  }
}

/**
 * Customer-facing queue screen for a TV/tablet at the counter: pick-up order numbers being
 * made, and the ones ready to collect (the newest one highlighted). Updates in real time.
 */
export function QueuePage() {
  useRealtime();
  const { data: tenant } = useTenant();
  const { data } = useQuery({
    queryKey: ["kds", "queue"],
    queryFn: () => api.get<{ preparing: string[]; ready: string[] }>("/kds/queue"),
    refetchInterval: 15_000,
  });

  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!data) return;
    const fresh = seen.current ? data.ready.filter((n) => !seen.current!.has(n)) : [];
    seen.current = new Set(data.ready);
    if (fresh.length) chime();
  }, [data]);

  const [latest, ...others] = data?.ready ?? [];

  return (
    <div className="flex h-full flex-col bg-bg text-fg">
      <header className="flex items-center gap-3 border-b border-line px-6 py-3">
        <ShopLogo size={40} />
        <div className="flex-1 text-2xl font-bold">{tenant?.shopName}</div>
        <Link to="/kds" className="text-sm text-muted underline">
          {t("จอครัว")}
        </Link>
      </header>
      <main className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[2fr_3fr]">
        <section className="overflow-hidden border-b border-line p-6 md:border-b-0 md:border-r">
          <h2 className="mb-4 text-2xl font-semibold text-muted">{t("กำลังเตรียม")}</h2>
          <div className="flex flex-wrap gap-3">
            {data?.preparing.map((n) => (
              <span key={n} className="rounded-xl bg-surface-2 px-4 py-2 text-4xl font-bold tabular-nums">
                {n}
              </span>
            ))}
          </div>
        </section>
        <section className="overflow-hidden bg-ok/10 p-6">
          <h2 className="mb-4 text-2xl font-semibold text-ok">{t("พร้อมรับแล้ว ✅")}</h2>
          {latest ? (
            <>
              <div className="mb-6 animate-pulse rounded-3xl bg-ok py-6 text-center text-[9rem] leading-none font-black text-white tabular-nums">{latest}</div>
              <div className="flex flex-wrap gap-3">
                {others.map((n) => (
                  <span key={n} className="rounded-xl bg-ok/20 px-4 py-2 text-5xl font-bold text-ok tabular-nums">
                    {n}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <p className="text-xl text-muted">{t("ยังไม่มีออเดอร์ที่พร้อม")}</p>
          )}
        </section>
      </main>
      <footer className="border-t border-line px-6 py-2 text-center text-sm text-muted">{t("สแกน QR บนใบเสร็จเพื่อดูสถานะและรับแจ้งเตือนทาง LINE")}</footer>
    </div>
  );
}
