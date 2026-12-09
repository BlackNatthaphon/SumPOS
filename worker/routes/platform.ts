import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { signupSchema, RESERVED_SLUGS } from "../../shared/schemas";
import type { AppEnv, DB } from "../env";
import { hashPassword } from "../lib/crypto";
import { body, fail, newId } from "../lib/http";
import { createSession, setSessionCookie } from "../lib/session";
import { tenantApiPath, tenantAppPath } from "../lib/tenant";
import { TRIAL_PLAN_ID } from "../lib/plans";
import { translate, type Lang } from "../../shared/i18n";

const TRIAL_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

export const platformRoutes = new Hono<AppEnv>()
  /** The plans on sale, for the pricing section of the landing page. */
  .get("/plans", async (c) => {
    const rows = await c.var.db
      .select({ code: schema.plans.code, name: schema.plans.name, priceMonthly: schema.plans.priceMonthly, maxBranches: schema.plans.maxBranches, maxUsers: schema.plans.maxUsers, maxProducts: schema.plans.maxProducts, features: schema.plans.features })
      .from(schema.plans)
      .where(eq(schema.plans.active, true))
      .orderBy(asc(schema.plans.priceMonthly));
    return c.json({ plans: rows });
  })
  .get("/slug-available", async (c) => {
    const slug = (c.req.query("slug") ?? "").toLowerCase();
    if (RESERVED_SLUGS.includes(slug)) return c.json({ available: false });
    const row = await c.var.db.query.tenants.findFirst({ where: eq(schema.tenants.slug, slug) });
    return c.json({ available: !row });
  })

  .post("/signup", async (c) => {
    if (c.var.tenant) fail(404, "Not found");
    const input = await body(c, signupSchema);
    const db = c.var.db;

    const taken = await db.query.tenants.findFirst({ where: eq(schema.tenants.slug, input.slug) });
    if (taken) fail(409, "ชื่อร้าน (URL) นี้ถูกใช้แล้ว");

    const { tenantId, ownerId, branchId } = await seedTenant(db, {
      ...input,
      passwordHash: await hashPassword(input.password),
      referredBy: await referrerId(db, input.ref),
    });

    const token = await createSession(db, { userId: ownerId, tenantId, branchId });
    setSessionCookie(c, token, tenantApiPath(input.slug));
    return c.json({ redirect: `${tenantAppPath(input.slug)}/home` }, 201);
  });

/** The inviting shop's id from its slug (referral link ?ref=slug), if it exists. */
export async function referrerId(db: DB, ref: string | undefined) {
  if (!ref) return null;
  const t = await db.query.tenants.findFirst({ where: eq(schema.tenants.slug, ref) });
  return t?.id ?? null;
}

export async function seedTenant(
  db: DB,
  input: { shopName: string; slug: string; name: string; email: string; passwordHash: string | null; language: Lang; referredBy?: string | null },
) {
  const now = Date.now();
  const tenantId = newId();
  const ownerId = newId();
  const branchId = newId();
  const zoneId = newId();
  const drinks = newId();
  const food = newId();
  const sweetness = newId();
  const thaiTea = newId();
  const t = { tenantId };
  // starter data in the language the owner signed up in
  const L = (s: string) => translate(input.language, s);
  // Thai shops get the English menu names too, for staff/customers using the English screen
  const E = (s: string) => (input.language === "th" ? translate("en", s) : null);

  await db.batch([
    db.insert(schema.tenants).values({
      id: tenantId,
      slug: input.slug,
      name: input.shopName,
      status: "trial",
      planId: TRIAL_PLAN_ID,
      paidUntil: now + TRIAL_DAYS * DAY,
      referredBy: input.referredBy ?? null,
      createdAt: now,
    }),
    db.insert(schema.subscriptions).values({
      id: newId(),
      ...t,
      planId: TRIAL_PLAN_ID,
      months: 0,
      startsAt: now,
      endsAt: now + TRIAL_DAYS * DAY,
      note: L("ทดลองใช้ฟรี"),
      createdAt: now,
    }),
    db.insert(schema.tenantSettings).values({
      ...t,
      shopName: input.shopName,
      language: input.language,
      // bright by default; a shop can pick dark or follow the device in settings
      themeMode: "light",
      lineEvents: ["shift_close", "low_stock", "void", "daily_summary"],
      // most small shops don't count stock; they switch it on in settings when they do
      stockEnabled: false,
      updatedAt: now,
    }),
    db.insert(schema.branches).values({ id: branchId, ...t, name: L("สาขาหลัก"), createdAt: now }),
    db.insert(schema.users).values({
      id: ownerId,
      ...t,
      email: input.email,
      name: input.name,
      passwordHash: input.passwordHash,
      role: "owner",
      createdAt: now,
    }),
    db.insert(schema.channels).values([
      { id: newId(), ...t, name: L("ทานที่ร้าน"), type: "dine_in", sort: 0 },
      { id: newId(), ...t, name: L("กลับบ้าน"), type: "takeaway", sort: 1 },
      { id: newId(), ...t, name: "GrabFood", type: "delivery", gpRate: 3000, sort: 2 },
      { id: newId(), ...t, name: "LINE MAN", type: "delivery", gpRate: 3000, sort: 3 },
    ]),
    // starter data so the shop is usable right away; owners edit or delete it
    db.insert(schema.zones).values({ id: zoneId, ...t, branchId, name: L("โซนหลัก") }),
    db.insert(schema.diningTables).values(
      Array.from({ length: 6 }, (_, i) => ({ id: newId(), ...t, branchId, zoneId, name: `T${i + 1}`, sort: i })),
    ),
    db.insert(schema.categories).values([
      { id: food, ...t, name: L("อาหาร"), nameEn: E("อาหาร"), station: "kitchen", sort: 0 },
      { id: drinks, ...t, name: L("เครื่องดื่ม"), nameEn: E("เครื่องดื่ม"), station: "bar", sort: 1 },
    ]),
    db.insert(schema.modifierGroups).values({ id: sweetness, ...t, name: L("ความหวาน"), nameEn: E("ความหวาน"), minSelect: 0, maxSelect: 1 }),
    db.insert(schema.modifiers).values([
      { id: newId(), ...t, groupId: sweetness, name: L("หวานน้อย"), nameEn: E("หวานน้อย"), sort: 0 },
      { id: newId(), ...t, groupId: sweetness, name: L("หวานปกติ"), nameEn: E("หวานปกติ"), sort: 1 },
      { id: newId(), ...t, groupId: sweetness, name: L("หวานมาก"), nameEn: E("หวานมาก"), sort: 2 },
    ]),
    db.insert(schema.products).values([
      { id: newId(), ...t, categoryId: food, name: L("ข้าวกะเพราหมูสับ"), nameEn: E("ข้าวกะเพราหมูสับ"), price: 6000, sort: 0, createdAt: now },
      { id: newId(), ...t, categoryId: food, name: L("ข้าวผัดกุ้ง"), nameEn: E("ข้าวผัดกุ้ง"), price: 7000, sort: 1, createdAt: now },
      { id: thaiTea, ...t, categoryId: drinks, name: L("ชาไทย"), nameEn: E("ชาไทย"), price: 4500, sort: 0, createdAt: now },
      { id: newId(), ...t, categoryId: drinks, name: L("อเมริกาโน่"), nameEn: E("อเมริกาโน่"), price: 5000, sort: 1, createdAt: now },
    ]),
    db.insert(schema.productVariants).values([
      { id: newId(), ...t, productId: thaiTea, name: L("เย็น"), nameEn: E("เย็น"), priceDelta: 0, sort: 0 },
      { id: newId(), ...t, productId: thaiTea, name: L("ปั่น"), nameEn: E("ปั่น"), priceDelta: 1000, sort: 1 },
    ]),
    db.insert(schema.productModifierGroups).values({ ...t, productId: thaiTea, groupId: sweetness }),
  ]);

  return { tenantId, ownerId, branchId };
}
