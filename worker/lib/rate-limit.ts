import type { Env } from "../env";
import { fail } from "./http";

/**
 * Coarse fixed-window limiter on KV. KV is eventually consistent, so this slows brute
 * force rather than enforcing an exact ceiling — good enough for login endpoints.
 */
export async function rateLimit(env: Env, key: string, limit: number, windowSec: number) {
  const bucket = Math.floor(Date.now() / 1000 / windowSec);
  const kvKey = `rl:${key}:${bucket}`;
  const count = Number((await env.KV.get(kvKey)) ?? 0);
  if (count >= limit) fail(429, "พยายามหลายครั้งเกินไป กรุณารอสักครู่");
  await env.KV.put(kvKey, String(count + 1), { expirationTtl: Math.max(60, windowSec * 2) });
}
