import { API_BASE } from "./tenant";
import { reportServerReachable } from "./online";
import { LANG, t } from "./i18n";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** status 0 = the server could not be reached (offline, DNS, timeout). */
export const NETWORK_ERROR = 0;

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const base = path.startsWith("/platform/") ? "/api" : API_BASE;
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      credentials: "same-origin",
      headers: { "x-lang": LANG, ...(body !== undefined && !isForm ? { "content-type": "application/json" } : {}) },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    reportServerReachable(false);
    throw new ApiError(NETWORK_ERROR, t("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (ออฟไลน์)"));
  }
  reportServerReachable(true);
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string } | null)?.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T = { ok: true }>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  put: <T = { ok: true }>(path: string, body: unknown) => request<T>("PUT", path, body),
  patch: <T = { ok: true }>(path: string, body: unknown) => request<T>("PATCH", path, body),
  del: <T = { ok: true }>(path: string) => request<T>("DELETE", path),
};

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
