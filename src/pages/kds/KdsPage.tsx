import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useRealtime } from "../../lib/realtime";
import { CHANNEL_LABEL, KITCHEN_LABEL, minutesAgo } from "../../lib/format";
import type { KdsItem } from "../../lib/types";
import { Button, cx, Empty } from "../../components/ui";
import { PosHeader } from "../pos/PosHeader";
import { ln, lnVariant, t } from "../../lib/i18n";
import { printKitchenTickets, usePref } from "../../lib/print";

type Station = "all" | "kitchen" | "bar";
const NEXT: Record<string, "preparing" | "ready" | "served"> = { sent: "preparing", preparing: "ready", ready: "served" };

function beep() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    osc.frequency.value = 880;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  } catch {
    // audio blocked until the user interacts with the page
  }
}

export function KdsPage() {
  const connected = useRealtime();
  const qc = useQueryClient();
  const [station, setStation] = useState<Station>(() => (localStorage.getItem("kds-station") as Station) || "all");
  const [, tick] = useState(0);

  useEffect(() => {
    const it = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(it);
  }, []);

  const { data: items } = useQuery({
    queryKey: ["kds", station],
    queryFn: () => api.get<{ items: KdsItem[] }>(`/kds${station === "all" ? "" : `?station=${station}`}`).then((r) => r.items),
    refetchInterval: 60_000,
  });

  const setItem = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.post(`/kds/items/${id}/status`, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["kds"] }),
  });
  const setOrder = useMutation({
    mutationFn: ({ orderId, status }: { orderId: string; status: string }) =>
      api.post(`/kds/orders/${orderId}/status${station === "all" ? "" : `?station=${station}`}`, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["kds"] }),
  });

  const tickets = useMemo(() => {
    const map = new Map<string, KdsItem[]>();
    for (const i of items ?? []) map.set(i.orderId, [...(map.get(i.orderId) ?? []), i]);
    return [...map.values()];
  }, [items]);

  // audible cue when new tickets arrive
  const prevCount = useRef<number | null>(null);
  useEffect(() => {
    const n = items?.filter((i) => i.kitchenStatus === "sent").length ?? 0;
    if (prevCount.current !== null && n > prevCount.current) beep();
    prevCount.current = n;
  }, [items]);

  // optional: print a paper ticket for every newly arrived item (kitchen PC with a printer)
  const [autoPrint, setAutoPrint] = usePref("kdsAutoPrint");
  const seen = useRef<Set<string> | null>(null);
  // a different station's list is a fresh start, not a pile of new orders
  useEffect(() => {
    seen.current = null;
  }, [station]);
  useEffect(() => {
    if (!items) return;
    const fresh = seen.current ? items.filter((i) => i.kitchenStatus === "sent" && !seen.current!.has(i.id)) : [];
    seen.current = new Set([...(seen.current ?? []), ...items.map((i) => i.id)]);
    if (!autoPrint || !fresh.length) return;
    const byOrder = new Map<string, KdsItem[]>();
    for (const i of fresh) byOrder.set(i.orderId, [...(byOrder.get(i.orderId) ?? []), i]);
    for (const list of byOrder.values()) {
      const h = list[0];
      printKitchenTickets(h.orderNo, h.tableName ? t("โต๊ะ {0}", h.tableName) : (h.customerName ?? h.channelName ?? CHANNEL_LABEL[h.channelType]), list);
    }
  }, [items, autoPrint]);

  const chooseStation = (s: Station) => {
    setStation(s);
    try {
      localStorage.setItem("kds-station", s);
    } catch {
      // storage unavailable
    }
  };

  return (
    <div className="flex h-full flex-col">
      <PosHeader connected={connected}>
        <h1 className="font-semibold">{t("จอครัว")}</h1>
        <div className="ml-2 flex gap-1">
          {(["all", "kitchen", "bar"] as const).map((s) => (
            <button key={s} onClick={() => chooseStation(s)} className={cx("h-9 rounded-full px-3 text-sm", station === s ? "bg-brand text-brand-fg" : "border border-line")}>
              {s === "all" ? t("ทั้งหมด") : s === "kitchen" ? t("ครัว") : t("บาร์")}
            </button>
          ))}
        </div>
        <label className="ml-2 flex items-center gap-1.5 text-sm" title={t("ใช้กับเครื่องพิมพ์ที่ต่อกับเครื่องนี้ — เปิด Chrome ด้วย --kiosk-printing เพื่อพิมพ์โดยไม่ต้องกดยืนยัน")}>
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={autoPrint} onChange={(e) => setAutoPrint(e.target.checked)} />
          <span className="hidden sm:inline">{t("พิมพ์ใบสั่งอัตโนมัติ")}</span>
          <span className="sm:hidden">🖨</span>
        </label>
      </PosHeader>

      <main className="min-h-0 flex-1 overflow-auto p-4">
        {tickets.length === 0 ? (
          <Empty>{t("ไม่มีออเดอร์ค้าง 🎉")}</Empty>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] items-start gap-4">
            {tickets.map((it) => {
              const head = it[0];
              const age = minutesAgo(Math.min(...it.map((i) => i.sentAt ?? Date.now())));
              const allReady = it.every((i) => i.kitchenStatus === "ready");
              return (
                <article key={head.orderId} className={cx("overflow-hidden rounded-xl border-2 bg-surface", age >= 20 ? "border-danger" : age >= 10 ? "border-warn" : "border-line")}>
                  <header className={cx("flex items-center justify-between px-3 py-2", allReady ? "bg-ok text-white" : "bg-surface-2")}>
                    <div>
                      <div className="text-lg font-bold">
                        #{head.orderNo} {head.tableName && `· ${head.tableName}`}
                      </div>
                      <div className="text-xs opacity-80">
                        {head.channelName ?? CHANNEL_LABEL[head.channelType]}
                        {head.customerName && ` · ${head.customerName}`}
                      </div>
                    </div>
                    <div className="text-right text-sm font-semibold tabular-nums">{age}{" "}{t("นาที")}</div>
                  </header>
                  <ul className="divide-y divide-line">
                    {it.map((i) => (
                      <li key={i.id}>
                        <button
                          onClick={() => setItem.mutate({ id: i.id, status: NEXT[i.kitchenStatus] })}
                          className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-surface-2"
                        >
                          <span className="text-xl font-bold tabular-nums">{i.qty}×</span>
                          <span className="min-w-0 flex-1">
                            <span className={cx("block font-medium", i.kitchenStatus === "ready" && "line-through opacity-60")}>
                              {ln(i)}
                              {lnVariant(i) && ` (${lnVariant(i)})`}
                            </span>
                            {i.modifiers.length > 0 && <span className="block text-sm text-muted">{i.modifiers.map((m) => ln(m)).join(", ")}</span>}
                            {i.note && <span className="block text-sm font-semibold text-warn">⚠ {i.note}</span>}
                          </span>
                          <span
                            className={cx(
                              "shrink-0 rounded-full px-2 py-0.5 text-xs",
                              i.kitchenStatus === "sent" && "bg-surface-2",
                              i.kitchenStatus === "preparing" && "bg-warn/20 text-warn",
                              i.kitchenStatus === "ready" && "bg-ok/20 text-ok",
                            )}
                          >
                            {KITCHEN_LABEL[i.kitchenStatus]}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="grid grid-cols-2 gap-2 p-2">
                    <Button variant="secondary" onClick={() => setOrder.mutate({ orderId: head.orderId, status: "ready" })}>
                      {t("พร้อมทั้งหมด")}
                    </Button>
                    <Button onClick={() => setOrder.mutate({ orderId: head.orderId, status: "served" })}>{t("เสิร์ฟแล้ว")}</Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
