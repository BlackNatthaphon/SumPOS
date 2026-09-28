// A shop's app lives at /s/{slug}/..., the platform (landing/signup) at the root.
const match = /^\/s\/([a-z0-9-]+)(?:\/|$)/.exec(location.pathname);

export const TENANT_SLUG: string | null = match?.[1] ?? null;

/** Router basename; in-app links like "/pos" resolve to /s/{slug}/pos. */
export const APP_BASE = TENANT_SLUG ? `/s/${TENANT_SLUG}` : "";

/** Prefix of the shop's API; the session cookie is scoped to this path. */
export const API_BASE = TENANT_SLUG ? `/api/t/${TENANT_SLUG}` : "/api";
