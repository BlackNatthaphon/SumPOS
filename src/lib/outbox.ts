// Device-side queue of quick sales waiting to reach the server. Stored in IndexedDB so a
// reload, a crash or a dead battery does not lose a paid bill.
import { useSyncExternalStore } from "react";
import { createStore, del, entries, get, set } from "idb-keyval";
import type { Sale } from "../../shared/sale";
import { api, ApiError, NETWORK_ERROR } from "./api";
import { isOnline, onOnlineChange } from "./online";
import { TENANT_SLUG } from "./tenant";

export interface OutboxEntry {
  sale: Sale;
  status: "pending" | "failed";
  error: string | null;
  attempts: number;
  queuedAt: number;
}

// one database per shop, so two shops on one tablet never mix bills
const store = TENANT_SLUG ? createStore(`pos-outbox-${TENANT_SLUG}`, "sales") : undefined;

let snapshot: OutboxEntry[] = [];
let syncing = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function refresh() {
  if (!store) return;
  const all = await entries<string, OutboxEntry>(store);
  snapshot = all.map(([, v]) => v).sort((a, b) => a.queuedAt - b.queuedAt);
  emit();
}

/** Receipt numbers handed out by the server, remembered for this session's receipts. */
const syncedReceipts = new Map<string, string>();
export const receiptNoFor = (saleId: string) => syncedReceipts.get(saleId) ?? null;

export async function enqueue(sale: Sale) {
  if (!store) throw new Error("no shop");
  await set(sale.id, { sale, status: "pending", error: null, attempts: 0, queuedAt: Date.now() } satisfies OutboxEntry, store);
  await refresh();
}

export async function discard(id: string) {
  if (!store) return;
  await del(id, store);
  await refresh();
}

export async function retry(id: string) {
  if (!store) return;
  const e = await get<OutboxEntry>(id, store);
  if (e) await set(id, { ...e, status: "pending", error: null }, store);
  await refresh();
  void syncNow();
}

/** Sends pending sales oldest-first. Stops at the first network failure. */
export async function syncNow(): Promise<void> {
  if (!store || syncing || !isOnline()) return;
  syncing = true;
  emit();
  const run = async () => {
    await refresh();
    for (const entry of snapshot.filter((e) => e.status === "pending")) {
      try {
        const res = await api.post<{ receiptNo: string | null }>("/sales", entry.sale);
        if (res.receiptNo) syncedReceipts.set(entry.sale.id, res.receiptNo);
        await del(entry.sale.id, store);
      } catch (err) {
        if (err instanceof ApiError && err.status !== NETWORK_ERROR && ![401, 429].includes(err.status) && err.status < 500) {
          // the server rejected this bill; keep it for a manager to review instead of retrying forever
          await set(entry.sale.id, { ...entry, status: "failed", error: err.message, attempts: entry.attempts + 1 }, store);
          continue;
        }
        await set(entry.sale.id, { ...entry, attempts: entry.attempts + 1 }, store);
        break;
      }
    }
  };
  try {
    // one tab at a time (the server is idempotent anyway, this just avoids wasted requests)
    if ("locks" in navigator) await navigator.locks.request(`pos-sync-${TENANT_SLUG}`, run);
    else await run();
  } finally {
    syncing = false;
    await refresh();
  }
}

let started = false;
/** Syncs on start, whenever the network comes back, and every 20s. */
export function startOutboxSync() {
  if (started || !store) return;
  started = true;
  void refresh().then(syncNow);
  onOnlineChange(() => void syncNow());
  setInterval(() => void syncNow(), 20_000);
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useOutbox() {
  const entries = useSyncExternalStore(subscribe, () => snapshot);
  const isSyncing = useSyncExternalStore(subscribe, () => syncing);
  return {
    entries,
    pending: entries.filter((e) => e.status === "pending").length,
    failed: entries.filter((e) => e.status === "failed").length,
    syncing: isSyncing,
  };
}
