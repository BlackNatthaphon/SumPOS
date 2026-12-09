import { Hono } from "hono";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { BatchItem } from "drizzle-orm/batch";
import { categorySchema, menuImportSchema, modifierGroupSchema, productSchema } from "../../shared/schemas";
import type { AppEnv, DB, Env } from "../env";
import { requireFeature, requirePerm, requireTenant, requireUser } from "../middleware";
import { body, fail, newId } from "../lib/http";
import { fileUrl, isBundledFile } from "./settings";
import { assertPlanLimit } from "../lib/plans";
import { runBatch } from "../lib/batch";
import { auditLog } from "../lib/audit";
import { aiEnabled, scanMenuPhoto } from "../lib/ai";
import { rateLimit } from "../lib/rate-limit";
import { randomToken } from "../lib/crypto";

const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

const BEST_SELLER_DAYS = 30;
const BEST_SELLER_COUNT = 5;

/**
 * "🔥 ขายดี": the dishes sold most over the last 30 days, most first. Worked out from paid
 * orders and cached for an hour (the public QR menu loads it on every scan).
 */
export async function bestSellers(env: Env, db: DB, tenantId: string): Promise<string[]> {
  const key = `bestsellers:${tenantId}`;
  const cached = await env.KV.get<string[]>(key, "json");
  if (cached) return cached;
  const since = Date.now() - BEST_SELLER_DAYS * 86_400_000;
  const rows = await db
    .select({ productId: schema.orderItems.productId, qty: sql<number>`sum(${schema.orderItems.qty})` })
    .from(schema.orderItems)
    .innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId))
    .where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.status, "paid"), gte(schema.orders.createdAt, since)))
    .groupBy(schema.orderItems.productId)
    .orderBy(desc(sql`sum(${schema.orderItems.qty})`))
    .limit(BEST_SELLER_COUNT);
  const ids = rows.filter((r) => r.qty > 0).map((r) => r.productId);
  // a shop with no sales yet re-checks sooner, so its first best sellers show up quickly
  await env.KV.put(key, JSON.stringify(ids), { expirationTtl: ids.length ? 3600 : 600 });
  return ids;
}

export async function loadMenu(db: DB, tenantId: string, env?: Env) {
  const best = env ? await bestSellers(env, db, tenantId).catch(() => []) : [];
  const [categories, products, variants, groups, mods, links, promotions] = await db.batch([
    db.select().from(schema.categories).where(eq(schema.categories.tenantId, tenantId)).orderBy(asc(schema.categories.sort)),
    db.select().from(schema.products).where(eq(schema.products.tenantId, tenantId)).orderBy(asc(schema.products.sort)),
    db.select().from(schema.productVariants).where(eq(schema.productVariants.tenantId, tenantId)).orderBy(asc(schema.productVariants.sort)),
    db.select().from(schema.modifierGroups).where(eq(schema.modifierGroups.tenantId, tenantId)).orderBy(asc(schema.modifierGroups.sort)),
    db.select().from(schema.modifiers).where(eq(schema.modifiers.tenantId, tenantId)).orderBy(asc(schema.modifiers.sort)),
    db.select().from(schema.productModifierGroups).where(eq(schema.productModifierGroups.tenantId, tenantId)),
    // cached on the device so quick sale applies the same promotions offline
    db.select().from(schema.promotions).where(and(eq(schema.promotions.tenantId, tenantId), eq(schema.promotions.active, true))),
  ]);
  return {
    categories,
    products: products.map((p) => ({
      ...p,
      imageUrl: fileUrl(p.imageKey),
      // 1 = best seller, 2 = runner-up …; null when not in the top list
      bestSellerRank: best.includes(p.id) ? best.indexOf(p.id) + 1 : null,
      variants: variants.filter((v) => v.productId === p.id),
      modifierGroupIds: links.filter((l) => l.productId === p.id).map((l) => l.groupId),
    })),
    modifierGroups: groups.map((g) => ({ ...g, modifiers: mods.filter((m) => m.groupId === g.id) })),
    promotions,
  };
}

async function assertOwned(db: DB, table: typeof schema.categories | typeof schema.products | typeof schema.modifierGroups, id: string, tenantId: string) {
  const row = await db.select({ id: table.id }).from(table).where(and(eq(table.id, id), eq(table.tenantId, tenantId))).get();
  if (!row) fail(404, "ไม่พบข้อมูล");
}

async function assertGroupsOwned(db: DB, ids: string[], tenantId: string) {
  if (!ids.length) return;
  const rows = await db
    .select({ id: schema.modifierGroups.id })
    .from(schema.modifierGroups)
    .where(and(eq(schema.modifierGroups.tenantId, tenantId), inArray(schema.modifierGroups.id, ids)));
  if (rows.length !== new Set(ids).size) fail(422, "กลุ่มตัวเลือกไม่ถูกต้อง");
}

type Child = { id?: string; name: string; nameEn?: string | null; priceDelta: number };

/**
 * Updates child rows in place, keeping ids that recipes and past orders refer to.
 * Rows sent with a known id are updated, rows without one are inserted, missing ones deleted
 * (together with their recipe lines).
 */
function syncChildren(
  db: DB,
  table: typeof schema.productVariants | typeof schema.modifiers,
  existingIds: string[],
  rows: Child[],
  values: (row: Child, sort: number) => Record<string, unknown>,
) {
  const kept = rows.filter((r) => r.id && existingIds.includes(r.id)).map((r) => r.id!);
  const removed = existingIds.filter((id) => !kept.includes(id));
  const recipeCol = table === schema.modifiers ? schema.recipeLines.modifierId : schema.recipeLines.variantId;
  return [
    ...(removed.length
      ? [db.delete(schema.recipeLines).where(inArray(recipeCol, removed)), db.delete(table).where(inArray(table.id, removed))]
      : []),
    ...rows.map((r, i) =>
      r.id && kept.includes(r.id)
        ? db.update(table).set({ name: r.name, nameEn: r.nameEn ?? null, priceDelta: r.priceDelta, sort: i }).where(eq(table.id, r.id))
        : db.insert(table).values({ id: newId(), name: r.name, nameEn: r.nameEn ?? null, priceDelta: r.priceDelta, sort: i, ...values(r, i) } as never),
    ),
  ];
}

async function productChildren(db: DB, tenantId: string, productId: string, input: { variants: Child[]; modifierGroupIds: string[] }) {
  const existing = await db.select({ id: schema.productVariants.id }).from(schema.productVariants).where(eq(schema.productVariants.productId, productId));
  return [
    ...syncChildren(db, schema.productVariants, existing.map((e) => e.id), input.variants, () => ({ tenantId, productId })),
    db.delete(schema.productModifierGroups).where(eq(schema.productModifierGroups.productId, productId)),
    ...(input.modifierGroupIds.length
      ? [db.insert(schema.productModifierGroups).values([...new Set(input.modifierGroupIds)].map((groupId) => ({ tenantId, productId, groupId })))]
      : []),
  ];
}

async function groupChildren(db: DB, tenantId: string, groupId: string, modifiers: Child[]) {
  const existing = await db.select({ id: schema.modifiers.id }).from(schema.modifiers).where(eq(schema.modifiers.groupId, groupId));
  return syncChildren(db, schema.modifiers, existing.map((e) => e.id), modifiers, () => ({ tenantId, groupId }));
}

export const menuRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser)
  .get("/", async (c) => c.json(await loadMenu(c.var.db, c.var.tenant!.id, c.env)))
  /** "หมด" today / back on sale — any cashier can flip it from the POS. */
  .put("/products/:id/sold-out", requirePerm("pos"), async (c) => {
    const { soldOut } = await body(c, z.object({ soldOut: z.boolean() }));
    const id = c.req.param("id");
    await assertOwned(c.var.db, schema.products, id, c.var.tenant!.id);
    await c.var.db.update(schema.products).set({ soldOut }).where(eq(schema.products.id, id));
    return c.json({ ok: true });
  })

  // ── categories
  .post("/categories", requirePerm("menu.manage"), async (c) => {
    const input = await body(c, categorySchema);
    const id = newId();
    await c.var.db.insert(schema.categories).values({ id, tenantId: c.var.tenant!.id, ...input });
    return c.json({ id }, 201);
  })
  .put("/categories/:id", requirePerm("menu.manage"), async (c) => {
    const input = await body(c, categorySchema);
    const id = c.req.param("id");
    await assertOwned(c.var.db, schema.categories, id, c.var.tenant!.id);
    await c.var.db.update(schema.categories).set(input).where(eq(schema.categories.id, id));
    return c.json({ ok: true });
  })
  .delete("/categories/:id", requirePerm("menu.manage"), async (c) => {
    const id = c.req.param("id");
    const tenantId = c.var.tenant!.id;
    await assertOwned(c.var.db, schema.categories, id, tenantId);
    await c.var.db.batch([
      c.var.db.update(schema.products).set({ categoryId: null }).where(and(eq(schema.products.tenantId, tenantId), eq(schema.products.categoryId, id))),
      c.var.db.delete(schema.categories).where(eq(schema.categories.id, id)),
    ]);
    return c.json({ ok: true });
  })

  // ── products
  .post("/products", requirePerm("menu.manage"), async (c) => {
    const { variants, modifierGroupIds, ...input } = await body(c, productSchema);
    const tenantId = c.var.tenant!.id;
    if (input.categoryId) await assertOwned(c.var.db, schema.categories, input.categoryId, tenantId);
    await assertGroupsOwned(c.var.db, modifierGroupIds, tenantId);
    await assertPlanLimit(c.var.db, c.var.tenant!, "products");
    const id = newId();
    await c.var.db.batch([
      c.var.db.insert(schema.products).values({ id, tenantId, ...input, createdAt: Date.now() }),
      ...(await productChildren(c.var.db, tenantId, id, { variants, modifierGroupIds })),
    ]);
    return c.json({ id }, 201);
  })
  .put("/products/:id", requirePerm("menu.manage"), async (c) => {
    const { variants, modifierGroupIds, ...input } = await body(c, productSchema);
    const tenantId = c.var.tenant!.id;
    const id = c.req.param("id");
    await assertOwned(c.var.db, schema.products, id, tenantId);
    if (input.categoryId) await assertOwned(c.var.db, schema.categories, input.categoryId, tenantId);
    await assertGroupsOwned(c.var.db, modifierGroupIds, tenantId);
    await c.var.db.batch([
      c.var.db.update(schema.products).set(input).where(eq(schema.products.id, id)),
      ...(await productChildren(c.var.db, tenantId, id, { variants, modifierGroupIds })),
    ]);
    return c.json({ ok: true });
  })
  /** Menu photo (the browser already resized it). Replaces the old one. */
  .post("/products/:id/image", requirePerm("menu.manage"), async (c) => {
    const id = c.req.param("id");
    const tenantId = c.var.tenant!.id;
    await assertOwned(c.var.db, schema.products, id, tenantId);
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return fail(422, "ไม่พบไฟล์");
    const ext = IMAGE_TYPES[file.type];
    if (!ext) return fail(422, "รองรับเฉพาะ PNG, JPG, WEBP");
    if (file.size > MAX_IMAGE_BYTES) return fail(422, "ไฟล์ต้องไม่เกิน 3MB");
    const old = await c.var.db.select({ imageKey: schema.products.imageKey }).from(schema.products).where(eq(schema.products.id, id)).get();
    // random suffix: served with a year-long cache, so a new photo needs a new URL
    const key = `t/${tenantId}/menu/${id}-${randomToken(8)}.${ext}`;
    await c.env.FILES.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
    await c.var.db.update(schema.products).set({ imageKey: key }).where(eq(schema.products.id, id));
    if (old?.imageKey && !isBundledFile(old.imageKey)) c.executionCtx.waitUntil(c.env.FILES.delete(old.imageKey));
    return c.json({ imageUrl: fileUrl(key) });
  })
  .delete("/products/:id/image", requirePerm("menu.manage"), async (c) => {
    const id = c.req.param("id");
    await assertOwned(c.var.db, schema.products, id, c.var.tenant!.id);
    const old = await c.var.db.select({ imageKey: schema.products.imageKey }).from(schema.products).where(eq(schema.products.id, id)).get();
    await c.var.db.update(schema.products).set({ imageKey: null }).where(eq(schema.products.id, id));
    if (old?.imageKey && !isBundledFile(old.imageKey)) c.executionCtx.waitUntil(c.env.FILES.delete(old.imageKey));
    return c.json({ ok: true });
  })
  .delete("/products/:id", requirePerm("menu.manage"), async (c) => {
    const id = c.req.param("id");
    await assertOwned(c.var.db, schema.products, id, c.var.tenant!.id);
    const photo = await c.var.db.select({ imageKey: schema.products.imageKey }).from(schema.products).where(eq(schema.products.id, id)).get();
    await c.var.db.batch([
      c.var.db.delete(schema.recipeLines).where(eq(schema.recipeLines.productId, id)),
      c.var.db.delete(schema.productVariants).where(eq(schema.productVariants.productId, id)),
      c.var.db.delete(schema.productModifierGroups).where(eq(schema.productModifierGroups.productId, id)),
      c.var.db.delete(schema.channelPrices).where(eq(schema.channelPrices.productId, id)),
      c.var.db.delete(schema.products).where(eq(schema.products.id, id)),
    ]);
    if (photo?.imageKey && !isBundledFile(photo.imageKey)) c.executionCtx.waitUntil(c.env.FILES.delete(photo.imageKey));
    return c.json({ ok: true });
  })

  /**
   * Bulk import from a spreadsheet. Categories are matched by name (created when new);
   * products by SKU, then by name — existing ones get the new price, others are added.
   */
  .post("/import", requirePerm("menu.manage"), async (c) => {
    const { rows } = await body(c, menuImportSchema);
    const tenantId = c.var.tenant!.id;
    const db = c.var.db;
    const menu = await loadMenu(db, tenantId);
    const key = (s: string) => s.trim().toLowerCase();

    const categories = new Map(menu.categories.map((x) => [key(x.name), x.id]));
    const statements: BatchItem<"sqlite">[] = [];
    let sort = menu.categories.length;
    for (const r of rows) {
      if (!r.category || categories.has(key(r.category))) continue;
      const id = newId();
      categories.set(key(r.category), id);
      statements.push(db.insert(schema.categories).values({ id, tenantId, name: r.category.trim(), station: r.station ?? "kitchen", sort: sort++ }));
    }

    const bySku = new Map(menu.products.filter((p) => p.sku).map((p) => [key(p.sku!), { id: p.id }]));
    const byName = new Map(menu.products.map((p) => [key(p.name), { id: p.id }]));
    let created = 0;
    let updated = 0;
    const now = Date.now();
    let productSort = menu.products.length;
    for (const r of rows) {
      const categoryId = r.category ? categories.get(key(r.category))! : null;
      const existing = (r.sku && bySku.get(key(r.sku))) || byName.get(key(r.name));
      if (existing) {
        statements.push(
          db
            .update(schema.products)
            .set({ name: r.name, price: r.price, ...(r.nameEn ? { nameEn: r.nameEn } : {}), ...(r.sku ? { sku: r.sku } : {}), ...(categoryId ? { categoryId } : {}) })
            .where(eq(schema.products.id, existing.id)),
        );
        updated++;
      } else {
        const id = newId();
        statements.push(db.insert(schema.products).values({ id, tenantId, categoryId, name: r.name, nameEn: r.nameEn || null, sku: r.sku, price: r.price, sort: productSort++, createdAt: now }));
        // a name repeated later in the same file updates this new row instead of duplicating it
        byName.set(key(r.name), { id });
        if (r.sku) bySku.set(key(r.sku), { id });
        created++;
      }
    }
    if (created) await assertPlanLimit(db, c.var.tenant!, "products", created);
    for (let i = 0; i < statements.length; i += 90) await runBatch(db, statements.slice(i, i + 90));
    await auditLog(db, c.var.user, "menu.import", undefined, { created, updated });
    return c.json({ created, updated });
  })

  /** AI: read dishes and prices from a photo of the shop's menu (goes to the import preview). */
  .post("/scan", requirePerm("menu.manage"), requireFeature("ai"), async (c) => {
    if (!aiEnabled(c.env)) return fail(422, "ยังไม่ได้เปิดใช้ AI");
    await rateLimit(c.env, `menu-scan:${c.var.tenant!.id}`, 20, 3600);
    const form = await c.req.formData();
    const file = form.get("photo");
    if (!(file instanceof File) || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) return fail(422, "รองรับเฉพาะ PNG, JPG, WEBP");
    if (file.size > 5 * 1024 * 1024) return fail(422, "ไฟล์ต้องไม่เกิน 5MB");
    try {
      const items = await scanMenuPhoto(c.env, await file.arrayBuffer(), file.type);
      await auditLog(c.var.db, c.var.user, "menu.scan", undefined, { items: items.length });
      return c.json({ items });
    } catch (e) {
      console.warn("menu scan failed", e);
      return fail(422, "อ่านรูปเมนูไม่สำเร็จ — ลองถ่ายให้ตรงและชัดขึ้น");
    }
  })

  // ── modifier groups
  .post("/modifier-groups", requirePerm("menu.manage"), async (c) => {
    const { modifiers, ...input } = await body(c, modifierGroupSchema);
    const tenantId = c.var.tenant!.id;
    const id = newId();
    await c.var.db.batch([
      c.var.db.insert(schema.modifierGroups).values({ id, tenantId, ...input }),
      c.var.db.insert(schema.modifiers).values(modifiers.map((m, i) => ({ id: newId(), tenantId, groupId: id, name: m.name, nameEn: m.nameEn, priceDelta: m.priceDelta, sort: i }))),
    ]);
    return c.json({ id }, 201);
  })
  .put("/modifier-groups/:id", requirePerm("menu.manage"), async (c) => {
    const { modifiers, ...input } = await body(c, modifierGroupSchema);
    const tenantId = c.var.tenant!.id;
    const id = c.req.param("id");
    await assertOwned(c.var.db, schema.modifierGroups, id, tenantId);
    await c.var.db.batch([
      c.var.db.update(schema.modifierGroups).set(input).where(eq(schema.modifierGroups.id, id)),
      ...(await groupChildren(c.var.db, tenantId, id, modifiers)),
    ]);
    return c.json({ ok: true });
  })
  .delete("/modifier-groups/:id", requirePerm("menu.manage"), async (c) => {
    const id = c.req.param("id");
    await assertOwned(c.var.db, schema.modifierGroups, id, c.var.tenant!.id);
    const mods = await c.var.db.select({ id: schema.modifiers.id }).from(schema.modifiers).where(eq(schema.modifiers.groupId, id));
    await c.var.db.batch([
      c.var.db.delete(schema.productModifierGroups).where(eq(schema.productModifierGroups.groupId, id)),
      ...(mods.length ? [c.var.db.delete(schema.recipeLines).where(inArray(schema.recipeLines.modifierId, mods.map((m) => m.id)))] : []),
      c.var.db.delete(schema.modifiers).where(eq(schema.modifiers.groupId, id)),
      c.var.db.delete(schema.modifierGroups).where(eq(schema.modifierGroups.id, id)),
    ]);
    return c.json({ ok: true });
  });
