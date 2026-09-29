// Shops live under a path prefix: the SPA at /s/{slug}/..., its API at /api/t/{slug}/...
const TENANT_API = /^\/api\/t\/([a-z0-9-]+)(?:\/|$)/;

/** Tenant slug of an API request path, or null for platform endpoints. */
export function slugFromPath(pathname: string): string | null {
  return TENANT_API.exec(pathname)?.[1] ?? null;
}

/** Cookie path that scopes a session to one shop, so several shops can be open in one browser. */
export const tenantApiPath = (slug: string) => `/api/t/${slug}`;

/** Cookie path of platform super-admin sessions. */
export const ADMIN_API_PATH = "/api/admin";

/** Where the shop's web app lives. */
export const tenantAppPath = (slug: string) => `/s/${slug}`;
