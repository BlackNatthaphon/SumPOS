import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { API_BASE } from "./tenant";

/**
 * Keeps a WebSocket to the branch's KitchenHub and invalidates order/KDS queries when
 * anything changes, so every POS and kitchen screen stays in sync. Reconnects with backoff.
 */
export function useRealtime(onEvent?: (event: { type: string; orderId?: string; state?: unknown }) => void) {
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);
  // latest callback without reconnecting when it changes
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    let ws: WebSocket | null = null;
    let retry = 0;
    let stopped = false;
    let ping: ReturnType<typeof setInterval> | undefined;
    let reconnect: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}${API_BASE}/kds/ws`);
      ws.onopen = () => {
        retry = 0;
        setConnected(true);
        // a reconnect may have missed events
        qc.invalidateQueries({ queryKey: ["kds"] });
        qc.invalidateQueries({ queryKey: ["floor"] });
        qc.invalidateQueries({ queryKey: ["orders"] });
        ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send("ping"), 25_000);
      };
      ws.onmessage = (e) => {
        if (e.data === "pong") return;
        const event = JSON.parse(e.data) as { type: string; orderId?: string; state?: unknown };
        handler.current?.(event);
        // the customer screen's own events change nothing else
        if (event.type === "display") return;
        qc.invalidateQueries({ queryKey: ["kds"] });
        qc.invalidateQueries({ queryKey: ["floor"] });
        qc.invalidateQueries({ queryKey: ["orders"] });
        if (event.orderId) qc.invalidateQueries({ queryKey: ["order", event.orderId] });
      };
      ws.onclose = () => {
        setConnected(false);
        clearInterval(ping);
        if (stopped) return;
        reconnect = setTimeout(connect, Math.min(30_000, 1000 * 2 ** retry++));
      };
    };
    connect();

    return () => {
      stopped = true;
      clearInterval(ping);
      clearTimeout(reconnect);
      ws?.close();
    };
  }, [qc]);

  return connected;
}
