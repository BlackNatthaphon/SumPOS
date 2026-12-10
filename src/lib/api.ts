import { API_BASE } from "./tenant";
import { reportServerReachable } from "./online";
import { LANG, t } from "./i18n";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** set when a manager's PIN would allow it: the permission needed */
    public approval?: string,
  ) {
    super(message);
  }
}

/** status 0 = the server could not be reached (offline, DNS, timeout). */
export const NETWORK_ERROR = 0;

/** Asks a manager to approve with their PIN; null when cancelled. See ApprovalHost. */
type ApprovalHandler = (perm: string, error?: string) => Promise<{ id: string; pin: string } | null>;
let approvalHandler: ApprovalHandler | null = null;
export const setApprovalHandler = (h: ApprovalHandler | null) => {
  approvalHandler = h;
};

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let approver: { id: string; pin: string } | null = null;
  for (;;) {
    try {
      return await send<T>(method, path, body, approver);
    } catch (e) {
      // the server wants a manager's PIN for this action: ask, then send it again
      if (!(e instanceof ApiError) || !e.approval || !approvalHandler) throw e;
      approver = await approvalHandler(e.approval, approver ? e.message : undefined);
      if (!approver) throw new ApiError(403, t("ยกเลิกแล้ว — ไม่ได้รับการอนุมัติ"));
    }
  }
}

async function send<T>(method: string, path: string, body: unknown, approver: { id: string; pin: string } | null): Promise<T> {
  const isForm = body instanceof FormData;
  const base = path.startsWith("/platform/") ? "/api" : API_BASE;
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      credentials: "same-origin",
      headers: {
        "x-lang": LANG,
        ...(body !== undefined && !isForm ? { "content-type": "application/json" } : {}),
        ...(approver ? { "x-approver": approver.id, "x-approver-pin": approver.pin } : {}),
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    reportServerReachable(false);
    throw new ApiError(NETWORK_ERROR, t("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (ออฟไลน์)"));
  }
  reportServerReachable(true);
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) {
    const d = data as { error?: string; approval?: string } | null;
    throw new ApiError(res.status, d?.error ?? `HTTP ${res.status}`, d?.approval);
  }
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
