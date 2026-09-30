// Walk-in queue: customers scan the shop's queue QR, take a number and wait anywhere; staff
// call the next party from the "queue desk" page, which messages them on LINE if linked.
import { Hono } from "hono";
import { z } from "zod";
import { and, asc, count, eq, gte, lt, inArray } from "drizzle-orm";
import * as schema from "../../db/schema";
import { newClaimToken, oaMessageUrl, queueMessage, CLAIM_TOKEN_RE } from "../../shared/line-bot";
import { phoneSchema } from "../../shared/schemas";
import { bkkDateKey, bkkStartOfDay } from "../../shared/time";
import { translate } from "../../shared/i18n";
import type { AppEnv, DB } from "../env";
import { requireFeature, requirePerm, requireTenant, requireUser } from "../middleware";
import { body, ctx, fail, newId } from "../lib/http";
import { nextCounter } from "../lib/counter";
import { rateLimit } from "../lib/rate-limit";
import { pushLine } from "../lib/line";
import { hasFeature } from "../lib/plans";
import { clientIp } from "./auth";
import { fileUrl, getSettings } from "./settings";

type Entry = typeof schema.queueEntries.$inferSelect;

const joinSchema = z.object({
  name: z.string().trim().min(1).max(60),
  phone: phoneSchema.nullable().default(null),
  partySize: z.number().int().min(1).max(50),
  branchId: z.string().nullable().default(null),
});

/** Parties still waiting ahead of this one, in the same branch today. */
async function aheadOf(db: DB, e: Entry) {
  const [row] = await db
    .select({ n: count() })
    .from(schema.queueEntries)
    .where(
      and(
        eq(schema.queueEntries.tenantId, e.tenantId),
        eq(schema.queueEntries.branchId, e.branchId),
        eq(schema.queueEntries.status, "waiting"),
        gte(schema.queueEntries.createdAt, bkkStartOfDay(e.createdAt)),
        lt(schema.queueEntries.createdAt, e.createdAt),
      ),
    );
  return row.n;
}

async function createEntry(db: DB, env: AppEnv["Bindings"], tenantId: string, branchId: string, input: { name: string; phone: string | null; partySize: number }) {
  const now = Date.now();
  const seq = await nextCounter(env.DB, tenantId, `queue:${branchId}:${bkkDateKey(now)}`);
  // only the customer's own fields: the join request also carries a (resolved) branch id
  const entry = {
    id: newId(),
    tenantId,
    branchId,
    queueNo: `A${String(seq).padStart(3, "0")}`,
    name: input.name,
    phone: input.phone,
    partySize: input.partySize,
    token: newClaimToken(),
    createdAt: now,
  };
  await db.insert(schema.queueEntries).values(entry);
  return entry;
}

/** Public, login-free: take a number and follow it. */
export const queuePublicRoutes = new Hono<AppEnv>()
  .use(requireTenant)
  .get("/info", async (c) => {
    const tenantId = c.var.tenant!.id;
    const s = await getSettings(c.var.db, tenantId);
    return c.json({ shop: { name: s.shopName, logoUrl: fileUrl(s.logoKey) }, open: s.queueEnabled && (await hasFeature(c.var.db, tenantId, "queue")) });
  })
  .post("/join", async (c) => {
    const tenantId = c.var.tenant!.id;
    if (!(await getSettings(c.var.db, tenantId)).queueEnabled || !(await hasFeature(c.var.db, tenantId, "queue"))) return fail(403, "ร้านปิดรับบัตรคิวชั่วคราว");
    await rateLimit(c.env, `queue:${clientIp(c.req.raw)}`, 5, 600);
    const input = await body(c, joinSchema);
    const branches = await c.var.db.select().from(schema.branches).where(and(eq(schema.branches.tenantId, tenantId), eq(schema.branches.active, true))).orderBy(asc(schema.branches.createdAt));
    const branch = branches.find((b) => b.id === input.branchId) ?? branches[0];
    if (!branch) return fail(404, "ไม่พบสาขา");
    const entry = await createEntry(c.var.db, c.env, tenantId, branch.id, input);
    return c.json({ token: entry.token }, 201);
  })
  .get("/:token", async (c) => {
    const tenantId = c.var.tenant!.id;
    const token = (c.req.param("token") ?? "").toUpperCase();
    if (!CLAIM_TOKEN_RE.test(token)) return fail(404, "ไม่พบคิวนี้");
    const e = await c.var.db.query.queueEntries.findFirst({ where: and(eq(schema.queueEntries.tenantId, tenantId), eq(schema.queueEntries.token, token)) });
    if (!e) return fail(404, "ไม่พบคิวนี้");
    const s = await getSettings(c.var.db, tenantId);
    return c.json({
      shop: { name: s.shopName, logoUrl: fileUrl(s.logoKey) },
      queueNo: e.queueNo,
      name: e.name,
      partySize: e.partySize,
      status: e.status,
      ahead: e.status === "waiting" ? await aheadOf(c.var.db, e) : 0,
      lineLinked: !!e.lineUserId,
      lineUrl: s.lineBasicId && s.lineToken ? oaMessageUrl(s.lineBasicId, queueMessage(e.token)) : null,
    });
  })
  .post("/:token/cancel", async (c) => {
    const tenantId = c.var.tenant!.id;
    const token = (c.req.param("token") ?? "").toUpperCase();
    await c.var.db
      .update(schema.queueEntries)
      .set({ status: "cancelled" })
      .where(and(eq(schema.queueEntries.tenantId, tenantId), eq(schema.queueEntries.token, token), inArray(schema.queueEntries.status, ["waiting", "called"])));
    return c.json({ ok: true });
  });

/** Staff: today's queue for the branch, call / seat / cancel, add a walk-in by hand. */
export const queueRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("pos"), requireFeature("queue"))
  .get("/", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const entries = await c.var.db
      .select()
      .from(schema.queueEntries)
      .where(and(eq(schema.queueEntries.tenantId, tenantId), eq(schema.queueEntries.branchId, branchId), gte(schema.queueEntries.createdAt, bkkStartOfDay(Date.now()))))
      .orderBy(asc(schema.queueEntries.createdAt));
    return c.json({
      entries: entries.map(({ token: _t, lineUserId, ...e }) => ({ ...e, lineLinked: !!lineUserId })),
      joinUrl: `${new URL(c.req.url).origin}/s/${c.var.tenant!.slug}/q?b=${branchId}`,
      open: (await getSettings(c.var.db, tenantId)).queueEnabled,
    });
  })
  /** Open or close the queue for new numbers (people already waiting keep theirs). */
  .post("/open", async (c) => {
    const { tenantId } = ctx(c);
    const { open } = await body(c, z.object({ open: z.boolean() }));
    await c.var.db.update(schema.tenantSettings).set({ queueEnabled: open, updatedAt: Date.now() }).where(eq(schema.tenantSettings.tenantId, tenantId));
    return c.json({ open });
  })
  .post("/", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const input = await body(c, joinSchema.omit({ branchId: true }));
    const entry = await createEntry(c.var.db, c.env, tenantId, branchId, input);
    return c.json({ id: entry.id, queueNo: entry.queueNo }, 201);
  })
  .post("/:id/:action{call|seat|cancel}", async (c) => {
    const { tenantId } = ctx(c);
    const action = c.req.param("action") as "call" | "seat" | "cancel";
    const status = action === "call" ? "called" : action === "seat" ? "seated" : "cancelled";
    const db = c.var.db;
    const [e] = await db
      .update(schema.queueEntries)
      .set({ status, ...(action === "call" ? { calledAt: Date.now() } : {}) })
      .where(and(eq(schema.queueEntries.id, c.req.param("id")), eq(schema.queueEntries.tenantId, tenantId)))
      .returning();
    if (!e) return fail(404, "ไม่พบคิวนี้");
    if (action === "call" && e.lineUserId) {
      const s = await getSettings(db, tenantId);
      if (s.lineToken) {
        const text = translate(s.language, "📣 ถึงคิว {0} แล้ว เชิญที่หน้าร้าน {1} ได้เลย", [e.queueNo, s.shopName]);
        c.executionCtx.waitUntil(pushLine(s.lineToken, [e.lineUserId], text).catch(() => {}));
      }
    }
    return c.json({ ok: true, notified: action === "call" && !!e.lineUserId });
  });
