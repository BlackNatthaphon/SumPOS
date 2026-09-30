// "Sign in with Google" (OpenID Connect, authorization-code flow) for shop owners and staff.
//
//   /api/platform/google/start?mode=signup            → new shop: Google account fills name/email
//   /api/platform/google/start?mode=login&slug=my-cafe → sign in to an existing shop by email
//
// Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (wrangler secret / .dev.vars) and the
// redirect URI {origin}/api/platform/google/callback registered in Google Cloud Console.
import { Hono } from "hono";
import type { Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { signupSchema } from "../../shared/schemas";
import type { AppEnv } from "../env";
import { body, fail } from "../lib/http";
import { randomToken } from "../lib/crypto";
import { createSession, setSessionCookie } from "../lib/session";
import { tenantApiPath, tenantAppPath } from "../lib/tenant";
import { auditLog } from "../lib/audit";
import { rateLimit } from "../lib/rate-limit";
import { clientIp } from "./auth";
import { referrerId, seedTenant } from "./platform";

const STATE_COOKIE = "g_state";
const CALLBACK_PATH = "/api/platform/google/callback";
const STATE_TTL = 600;
const SIGNUP_TTL = 1800;

type StateData = { mode: "signup" | "login"; slug: string | null; next: string; lang: "th" | "en" };
type GoogleProfile = { sub: string; email: string; name: string; lang: "th" | "en" };

// secrets pasted/piped on Windows can carry a BOM or a trailing newline
const clean = (v: string | undefined) => (v ?? "").replace(/^﻿/, "").trim();
const clientId = (c: Context<AppEnv>) => clean(c.env.GOOGLE_CLIENT_ID);
const clientSecret = (c: Context<AppEnv>) => clean(c.env.GOOGLE_CLIENT_SECRET);
const enabled = (c: Context<AppEnv>) => !!(clientId(c) && clientSecret(c));
export const googleEnabled = enabled;
const redirectUri = (c: Context<AppEnv>) => new URL(CALLBACK_PATH, c.req.url).toString();

/** Reads the claims of an ID token received straight from Google's token endpoint over TLS. */
function claims(idToken: string) {
  const part = idToken.split(".")[1] ?? "";
  const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
  const bytes = Uint8Array.from(json, (ch) => ch.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as {
    iss: string;
    aud: string;
    exp: number;
    sub: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
}

/** Where a failed login goes back to, with a reason code the page can show. */
const back = (state: StateData | null, error: string) =>
  state?.mode === "login" && state.slug ? `${tenantAppPath(state.slug)}/login?error=${error}` : `/?error=${error}`;

export const googleRoutes = new Hono<AppEnv>()
  .get("/config", (c) => c.json({ enabled: enabled(c) }))

  .get("/start", async (c) => {
    if (!enabled(c)) return fail(422, "ยังไม่ได้ตั้งค่า Google Login");
    await rateLimit(c.env, `google:${clientIp(c.req.raw)}`, 30, 600);
    const mode = c.req.query("mode") === "login" ? "login" : "signup";
    const slug = mode === "login" ? (c.req.query("slug") ?? "").toLowerCase() : null;
    if (mode === "login" && !/^[a-z0-9-]{3,32}$/.test(slug ?? "")) return fail(422, "ไม่พบร้านค้านี้");
    const nextParam = c.req.query("next") ?? "/admin";
    // only in-app paths, never another site
    const next = /^\/[a-z0-9/_-]*$/i.test(nextParam) && !nextParam.startsWith("//") ? nextParam : "/admin";
    const lang = c.req.query("lang") === "en" ? "en" : "th";

    const state = randomToken(24);
    await c.env.KV.put(`goauth:${state}`, JSON.stringify({ mode, slug, next, lang } satisfies StateData), { expirationTtl: STATE_TTL });
    // binds the flow to this browser (login CSRF defence)
    setCookie(c, STATE_COOKIE, state, { httpOnly: true, sameSite: "Lax", secure: new URL(c.req.url).protocol === "https:", path: "/api/platform/google", maxAge: STATE_TTL });

    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: clientId(c),
      redirect_uri: redirectUri(c),
      response_type: "code",
      scope: "openid email profile",
      state,
      prompt: "select_account",
    }).toString();
    return c.redirect(url.toString());
  })

  .get("/callback", async (c) => {
    const stateParam = c.req.query("state") ?? "";
    const cookieState = getCookie(c, STATE_COOKIE);
    deleteCookie(c, STATE_COOKIE, { path: "/api/platform/google" });
    const raw = stateParam ? await c.env.KV.get(`goauth:${stateParam}`) : null;
    if (raw) await c.env.KV.delete(`goauth:${stateParam}`);
    const state = raw ? (JSON.parse(raw) as StateData) : null;
    if (!state || cookieState !== stateParam) return c.redirect(back(state, "google_state"));
    const code = c.req.query("code");
    if (!code || !enabled(c)) return c.redirect(back(state, "google_cancelled"));

    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId(c),
        client_secret: clientSecret(c),
        redirect_uri: redirectUri(c),
        grant_type: "authorization_code",
      }),
    });
    const token = (await res.json().catch(() => ({}))) as { id_token?: string };
    if (!res.ok || !token.id_token) {
      console.warn("google token exchange failed", res.status);
      return c.redirect(back(state, "google_failed"));
    }
    const id = claims(token.id_token);
    const validIss = id.iss === "https://accounts.google.com" || id.iss === "accounts.google.com";
    if (!validIss || id.aud !== clientId(c) || id.exp * 1000 < Date.now() || !id.email || !id.email_verified) {
      return c.redirect(back(state, "google_failed"));
    }
    const email = id.email.toLowerCase();
    const db = c.var.db;

    if (state.mode === "login") {
      const tenant = await db.query.tenants.findFirst({ where: eq(schema.tenants.slug, state.slug!) });
      if (!tenant) return c.redirect(`/?error=google_no_shop`);
      if (tenant.status === "suspended") return c.redirect(back(state, "suspended"));
      const user = await db.query.users.findFirst({ where: and(eq(schema.users.tenantId, tenant.id), eq(schema.users.email, email)) });
      if (!user || !user.active) return c.redirect(back(state, "google_no_account"));
      const session = await createSession(db, { userId: user.id, tenantId: tenant.id });
      setSessionCookie(c, session, tenantApiPath(tenant.slug));
      await auditLog(db, { id: user.id, tenantId: tenant.id, impersonatorId: null }, "auth.login", undefined, { method: "google" });
      return c.redirect(`${tenantAppPath(tenant.slug)}${state.next}`);
    }

    // signup: remember the verified profile briefly; the page asks for the shop name and URL
    const ticket = randomToken(24);
    const profile: GoogleProfile = { sub: id.sub, email, name: id.name?.trim() || email.split("@")[0], lang: state.lang };
    await c.env.KV.put(`gsignup:${ticket}`, JSON.stringify(profile), { expirationTtl: SIGNUP_TTL });
    return c.redirect(`/?google=${ticket}`);
  })

  /** The Google profile waiting to create a shop, plus shops this email already belongs to. */
  .get("/profile", async (c) => {
    const ticket = c.req.query("ticket") ?? "";
    const raw = ticket ? await c.env.KV.get(`gsignup:${ticket}`) : null;
    if (!raw) return c.json({ profile: null });
    const p = JSON.parse(raw) as GoogleProfile;
    const shops = await c.var.db
      .select({ slug: schema.tenants.slug, name: schema.tenants.name })
      .from(schema.users)
      .innerJoin(schema.tenants, eq(schema.tenants.id, schema.users.tenantId))
      .where(and(eq(schema.users.email, p.email), eq(schema.users.active, true)));
    return c.json({ profile: { email: p.email, name: p.name }, shops });
  })

  .post("/signup", async (c) => {
    const input = await body(c, signupSchema.pick({ shopName: true, slug: true, language: true, ref: true }).extend({ ticket: z.string().min(10) }));
    const raw = await c.env.KV.get(`gsignup:${input.ticket}`);
    if (!raw) return fail(422, "หมดเวลายืนยันตัวตน กรุณากดเข้าสู่ระบบด้วย Google อีกครั้ง");
    const p = JSON.parse(raw) as GoogleProfile;
    const db = c.var.db;
    const taken = await db.query.tenants.findFirst({ where: eq(schema.tenants.slug, input.slug) });
    if (taken) return fail(409, "ชื่อร้าน (URL) นี้ถูกใช้แล้ว");

    const { tenantId, ownerId, branchId } = await seedTenant(db, {
      shopName: input.shopName,
      slug: input.slug,
      name: p.name.slice(0, 100),
      email: p.email,
      // Google-only account; the owner can still set a password later
      passwordHash: null,
      language: input.language,
      referredBy: await referrerId(db, input.ref),
    });
    await c.env.KV.delete(`gsignup:${input.ticket}`);
    const session = await createSession(db, { userId: ownerId, tenantId, branchId });
    setSessionCookie(c, session, tenantApiPath(input.slug));
    await auditLog(db, { id: ownerId, tenantId, impersonatorId: null }, "auth.signup", undefined, { method: "google" });
    return c.json({ redirect: `${tenantAppPath(input.slug)}/admin` }, 201);
  });
