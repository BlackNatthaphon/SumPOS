import { Hono } from "hono";
import { and, asc, eq, inArray } from "drizzle-orm";
import * as schema from "../../db/schema";
import { categorySchema, modifierGroupSchema, productSchema } from "../../shared/schemas";
import type { AppEnv, DB } from "../env";
import { requirePerm, requireTenant, requireUser } from "../middleware";
import { body, fail, newId } from "../lib/http";
import { fileUrl } from "./settings";
import { assertPlanLimit } from "../lib/plans";

export async function loadMenu(db: DB, tenantId: string) {
  const [categories, products, variants, groups, mods, links] = await db.batch([
    db.select().from(schema.categories).where(eq(schema.categories.tenantId, tenantId)).orderBy(asc(schema.categories.sort)),
    db.select().from(schema.products).where(eq(schema.products.tenantId, tenantId)).orderBy(asc(schema.products.sort)),
    db.select().from(schema.productVariants).where(eq(schema.productVariants.tenantId, tenantId)).orderBy(asc(schema.productVariants.sort)),
    db.select().from(schema.modifierGroups).where(eq(schema.modifierGroups.tenantId, tenantId)).orderBy(asc(schema.modifierGroups.sort)),
    db.select().from(schema.modifiers).where(eq(schema.modifiers.tenantId, tenantId)).orderBy(asc(schema.modifiers.sort)),
    db.select().from(schema.productModifierGroups).where(eq(schema.productModifierGroups.tenantId, tenantId)),
  ]);
  return {
    categories,
    products: products.map((p) => ({
      ...p,
      imageUrl: fileUrl(p.imageKey),
      variants: variants.filter((v) => v.productId === p.id),
      modifierGroupIds: links.filter((l) => l.productId === p.id).map((l) => l.groupId),
    })),
    modifierGroups: groups.map((g) => ({ ...g, modifiers: mods.filter((m) => m.groupId === g.id) })),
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

type Child = { id?: string; name: string; priceDelta: number };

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
        ? db.update(table).set({ name: r.name, priceDelta: r.priceDelta, sort: i }).where(eq(table.id, r.id))
        : db.insert(table).values({ id: newId(), name: r.name, priceDelta: r.priceDelta, sort: i, ...values(r, i) } as never),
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
  .get("/", async (c) => c.json(await loadMenu(c.var.db, c.var.tenant!.id)))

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
  .delete("/products/:id", requirePerm("menu.manage"), async (c) => {
    const id = c.req.param("id");
    await assertOwned(c.var.db, schema.products, id, c.var.tenant!.id);
    await c.var.db.batch([
      c.var.db.delete(schema.recipeLines).where(eq(schema.recipeLines.productId, id)),
      c.var.db.delete(schema.productVariants).where(eq(schema.productVariants.productId, id)),
      c.var.db.delete(schema.productModifierGroups).where(eq(schema.productModifierGroups.productId, id)),
      c.var.db.delete(schema.products).where(eq(schema.products.id, id)),
    ]);
    return c.json({ ok: true });
  })

  // ── modifier groups
  .post("/modifier-groups", requirePerm("menu.manage"), async (c) => {
    const { modifiers, ...input } = await body(c, modifierGroupSchema);
    const tenantId = c.var.tenant!.id;
    const id = newId();
    await c.var.db.batch([
      c.var.db.insert(schema.modifierGroups).values({ id, tenantId, ...input }),
      c.var.db.insert(schema.modifiers).values(modifiers.map((m, i) => ({ id: newId(), tenantId, groupId: id, name: m.name, priceDelta: m.priceDelta, sort: i }))),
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
