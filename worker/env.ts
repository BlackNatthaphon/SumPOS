import type { DrizzleD1Database } from "drizzle-orm/d1";
import type * as schema from "../db/schema";
import type { Role } from "../shared/permissions";
import type { KitchenHub } from "./kitchen-hub";

export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  KV: KVNamespace;
  KITCHEN: DurableObjectNamespace<KitchenHub>;
  ASSETS: Fetcher;
  /** public site origin for links in LINE messages */
  APP_ORIGIN?: string;
  /** Google sign-in (secrets); the button is hidden when unset */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** AI features (menu photo, sales tips); hidden when unset */
  ANTHROPIC_API_KEY?: string;
  /** PromptPay slip verification (SlipOK); hidden when unset */
  SLIPOK_API_KEY?: string;
  SLIPOK_BRANCH_ID?: string;
}

export type DB = DrizzleD1Database<typeof schema>;

export interface TenantCtx {
  id: string;
  slug: string;
  name: string;
  status: "trial" | "active" | "suspended";
  planId: string | null;
  paidUntil: number;
  createdAt: number;
}

export interface SessionUser {
  id: string;
  tenantId: string | null;
  name: string;
  email: string;
  role: Role;
  sessionId: string;
  branchId: string | null;
  impersonatorId: string | null;
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    db: DB;
    tenant: TenantCtx | null;
    user: SessionUser | null;
    /** the signed-in food-court owner, on /api/area only */
    areaAccount?: { id: string; name: string; email: string; sessionId: string };
  };
};
