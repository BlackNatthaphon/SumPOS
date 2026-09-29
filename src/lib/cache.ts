import type { QueryClient } from "@tanstack/react-query";
import { TENANT_SLUG } from "./tenant";

/** localStorage key of the persisted query cache (see main.tsx). */
export const CACHE_KEY = `pos-cache-${TENANT_SLUG ?? "platform"}`;

/**
 * Forgets everything cached for this shop, in memory and in localStorage, right now.
 * The persister only writes every couple of seconds, so without removing the stored copy
 * a reload would bring the signed-in user back (e.g. straight after logging out).
 */
export function clearCache(qc: QueryClient) {
  qc.clear();
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    // storage unavailable: nothing was persisted
  }
}
