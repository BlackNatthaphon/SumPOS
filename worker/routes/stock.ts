import { Hono } from "hono";
import { and, asc, count, desc, eq, inArray, sql, sum } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { BatchItem } from "drizzle-orm/batch";
import { adjustmentSchema, countSchema, ingredientImportSchema, ingredientSchema, receiptSchema, recipeSchema, supplierSchema, transferSchema } from "../../shared/schemas";
import { roundQty, weightedAvgCost } from "../../shared/stock";
import type { AppEnv, DB } from "../env";
import { requireFeature, requirePerm, requireTenant, requireUser } from "../middleware";
import { body, ctx, fail, newId } from "../lib/http";
import { auditLog } from "../lib/audit";
import { runBatch } from "../lib/batch";
import { movementStatements, type Movement } from "../services/stock";

async function ownedIngredients(db: DB, tenantId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  const rows = unique.length
    ? await db.select().from(schema.ingredients).where(and(eq(schema.ingredients.tenantId, tenantId), inArray(schema.ingredients.id, unique)))
    : [];
  if (rows.length !== unique.length) fail(422, "วัตถุดิบไม่ถูกต้อง");
  return new Map(rows.map((r) => [r.id, r]));
}

async function levels(db: DB, branchId: string, ingredientIds: string[]) {
  if (!ingredientIds.length) return new Map<string, number>();
  const rows = await db
    .select({ ingredientId: schema.stockLevels.ingredientId, qty: schema.stockLevels.qty })
    .from(schema.stockLevels)
    .where(and(eq(schema.stockLevels.branchId, branchId), inArray(schema.stockLevels.ingredientId, ingredientIds)));
  return new Map(rows.map((r) => [r.ingredientId, r.qty]));
}

export const stockRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("stock.manage"), requireFeature("stock"))

  // ── ingredients with on-hand quantity for the current branch
  .get("/ingredients", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const rows = await c.var.db
      .select({ ingredient: schema.ingredients, onHand: schema.stockLevels.qty })
      .from(schema.ingredients)
      .leftJoin(schema.stockLevels, and(eq(schema.stockLevels.ingredientId, schema.ingredients.id), eq(schema.stockLevels.branchId, branchId)))
      .where(eq(schema.ingredients.tenantId, tenantId))
      .orderBy(asc(schema.ingredients.name));
    return c.json({ ingredients: rows.map((r) => ({ ...r.ingredient, onHand: r.onHand ?? 0 })) });
  })
  .post("/ingredients", async (c) => {
    const input = await body(c, ingredientSchema);
    const id = newId();
    await c.var.db.insert(schema.ingredients).values({ id, tenantId: c.var.tenant!.id, ...input, createdAt: Date.now() });
    return c.json({ id }, 201);
  })
  /** Bulk import from a spreadsheet: matched by name, existing ones are updated. */
  .post("/ingredients/import", async (c) => {
    const { rows } = await body(c, ingredientImportSchema);
    const tenantId = c.var.tenant!.id;
    const db = c.var.db;
    const existing = await db.select({ id: schema.ingredients.id, name: schema.ingredients.name }).from(schema.ingredients).where(eq(schema.ingredients.tenantId, tenantId));
    const byName = new Map(existing.map((x) => [x.name.trim().toLowerCase(), x.id]));
    const now = Date.now();
    let created = 0;
    let updated = 0;
    const statements: BatchItem<"sqlite">[] = rows.map((r) => {
      const k = r.name.trim().toLowerCase();
      const id = byName.get(k);
      if (id) {
        updated++;
        return db.update(schema.ingredients).set(r).where(eq(schema.ingredients.id, id));
      }
      created++;
      const newRowId = newId();
      byName.set(k, newRowId);
      return db.insert(schema.ingredients).values({ id: newRowId, tenantId, ...r, createdAt: now });
    });
    for (let i = 0; i < statements.length; i += 90) await runBatch(db, statements.slice(i, i + 90));
    await auditLog(db, c.var.user, "stock.ingredients.import", undefined, { created, updated });
    return c.json({ created, updated });
  })
  .put("/ingredients/:id", async (c) => {
    const input = await body(c, ingredientSchema);
    const res = await c.var.db
      .update(schema.ingredients)
      .set(input)
      .where(and(eq(schema.ingredients.id, c.req.param("id")), eq(schema.ingredients.tenantId, c.var.tenant!.id)))
      .returning({ id: schema.ingredients.id });
    if (!res.length) return fail(404, "ไม่พบวัตถุดิบ");
    return c.json({ ok: true });
  })
  .delete("/ingredients/:id", async (c) => {
    const id = c.req.param("id");
    const tenantId = c.var.tenant!.id;
    await ownedIngredients(c.var.db, tenantId, [id]);
    const [used] = await c.var.db.select({ n: count() }).from(schema.stockMovements).where(eq(schema.stockMovements.ingredientId, id));
    if (used.n > 0) return fail(409, "วัตถุดิบนี้มีประวัติการเคลื่อนไหวแล้ว ให้ปิดใช้งานแทนการลบ");
    await c.var.db.batch([
      c.var.db.delete(schema.recipeLines).where(eq(schema.recipeLines.ingredientId, id)),
      c.var.db.delete(schema.stockLevels).where(eq(schema.stockLevels.ingredientId, id)),
      c.var.db.delete(schema.ingredients).where(eq(schema.ingredients.id, id)),
    ]);
    return c.json({ ok: true });
  })

  // ── recipes
  .get("/recipes", async (c) => {
    const lines = await c.var.db.select().from(schema.recipeLines).where(eq(schema.recipeLines.tenantId, c.var.tenant!.id));
    return c.json({ lines });
  })
  /** Replaces a product's recipe (base lines + per-variant extras). */
  .put("/recipes/products/:productId", async (c) => {
    const { lines } = await body(c, recipeSchema);
    const tenantId = c.var.tenant!.id;
    const db = c.var.db;
    const productId = c.req.param("productId");
    const product = await db.query.products.findFirst({ where: and(eq(schema.products.id, productId), eq(schema.products.tenantId, tenantId)) });
    if (!product) return fail(404, "ไม่พบเมนู");
    if (lines.some((l) => l.modifierId)) return fail(422, "สูตรของตัวเลือกเสริมตั้งแยกที่ตัวเลือกนั้น");
    const variants = await db.select({ id: schema.productVariants.id }).from(schema.productVariants).where(eq(schema.productVariants.productId, productId));
    if (lines.some((l) => l.variantId && !variants.some((v) => v.id === l.variantId))) return fail(422, "แบบของเมนูไม่ถูกต้อง");
    await ownedIngredients(db, tenantId, lines.map((l) => l.ingredientId));
    await db.batch([
      db.delete(schema.recipeLines).where(and(eq(schema.recipeLines.tenantId, tenantId), eq(schema.recipeLines.productId, productId))),
      ...(lines.length
        ? [db.insert(schema.recipeLines).values(lines.map((l) => ({ id: newId(), tenantId, productId, variantId: l.variantId, modifierId: null, ingredientId: l.ingredientId, qty: roundQty(l.qty) })))]
        : []),
    ]);
    return c.json({ ok: true });
  })
  /** Replaces what one modifier (e.g. "เพิ่มไข่") consumes, whatever product it is added to. */
  .put("/recipes/modifiers/:modifierId", async (c) => {
    const { lines } = await body(c, recipeSchema);
    const tenantId = c.var.tenant!.id;
    const db = c.var.db;
    const modifierId = c.req.param("modifierId");
    const mod = await db.query.modifiers.findFirst({ where: and(eq(schema.modifiers.id, modifierId), eq(schema.modifiers.tenantId, tenantId)) });
    if (!mod) return fail(404, "ไม่พบตัวเลือก");
    await ownedIngredients(db, tenantId, lines.map((l) => l.ingredientId));
    await db.batch([
      db.delete(schema.recipeLines).where(and(eq(schema.recipeLines.tenantId, tenantId), eq(schema.recipeLines.modifierId, modifierId))),
      ...(lines.length
        ? [db.insert(schema.recipeLines).values(lines.map((l) => ({ id: newId(), tenantId, productId: null, variantId: null, modifierId, ingredientId: l.ingredientId, qty: roundQty(l.qty) })))]
        : []),
    ]);
    return c.json({ ok: true });
  })

  // ── suppliers
  .get("/suppliers", async (c) => {
    const rows = await c.var.db.select().from(schema.suppliers).where(eq(schema.suppliers.tenantId, c.var.tenant!.id)).orderBy(asc(schema.suppliers.name));
    return c.json({ suppliers: rows });
  })
  .post("/suppliers", async (c) => {
    const input = await body(c, supplierSchema);
    const id = newId();
    await c.var.db.insert(schema.suppliers).values({ id, tenantId: c.var.tenant!.id, ...input });
    return c.json({ id }, 201);
  })
  .put("/suppliers/:id", async (c) => {
    const input = await body(c, supplierSchema);
    const res = await c.var.db
      .update(schema.suppliers)
      .set(input)
      .where(and(eq(schema.suppliers.id, c.req.param("id")), eq(schema.suppliers.tenantId, c.var.tenant!.id)))
      .returning({ id: schema.suppliers.id });
    if (!res.length) return fail(404, "ไม่พบผู้ขาย");
    return c.json({ ok: true });
  })

  // ── goods receipts (stock in + weighted average cost)
  .get("/receipts", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const rows = await c.var.db
      .select({ receipt: schema.goodsReceipts, supplierName: schema.suppliers.name, userName: schema.users.name })
      .from(schema.goodsReceipts)
      .leftJoin(schema.suppliers, eq(schema.suppliers.id, schema.goodsReceipts.supplierId))
      .leftJoin(schema.users, eq(schema.users.id, schema.goodsReceipts.createdBy))
      .where(and(eq(schema.goodsReceipts.tenantId, tenantId), eq(schema.goodsReceipts.branchId, branchId)))
      .orderBy(desc(schema.goodsReceipts.createdAt))
      .limit(50);
    const ids = rows.map((r) => r.receipt.id);
    const items = ids.length
      ? await c.var.db
          .select({ item: schema.goodsReceiptItems, name: schema.ingredients.name, unit: schema.ingredients.purchaseUnit, baseUnit: schema.ingredients.unit })
          .from(schema.goodsReceiptItems)
          .innerJoin(schema.ingredients, eq(schema.ingredients.id, schema.goodsReceiptItems.ingredientId))
          .where(inArray(schema.goodsReceiptItems.receiptId, ids))
      : [];
    return c.json({
      receipts: rows.map((r) => ({
        ...r.receipt,
        supplierName: r.supplierName,
        userName: r.userName,
        items: items.filter((i) => i.item.receiptId === r.receipt.id).map((i) => ({ ...i.item, name: i.name, unit: i.unit ?? i.baseUnit })),
      })),
    });
  })
  .post("/receipts", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const input = await body(c, receiptSchema);
    const db = c.var.db;
    if (input.supplierId) {
      const s = await db.query.suppliers.findFirst({ where: and(eq(schema.suppliers.id, input.supplierId), eq(schema.suppliers.tenantId, tenantId)) });
      if (!s) return fail(422, "ไม่พบผู้ขาย");
    }
    const ings = await ownedIngredients(db, tenantId, input.items.map((i) => i.ingredientId));
    // weighted average uses stock across all branches (cost is per ingredient, not per branch)
    const totals = await db
      .select({ ingredientId: schema.stockLevels.ingredientId, qty: sum(schema.stockLevels.qty) })
      .from(schema.stockLevels)
      .where(inArray(schema.stockLevels.ingredientId, [...ings.keys()]))
      .groupBy(schema.stockLevels.ingredientId);

    const receiptId = newId();
    const onHand = new Map(totals.map((t) => [t.ingredientId, Number(t.qty ?? 0)]));
    const avg = new Map([...ings].map(([id, i]) => [id, i.avgCost]));
    const moves: Movement[] = [];
    const lines = input.items.map((it) => {
      const ing = ings.get(it.ingredientId)!;
      const baseQty = roundQty(it.qty * ing.purchaseFactor);
      // the bill's line total is the source of truth; the unit price is derived (and only rounded for display)
      const lineTotal = it.lineTotal ?? Math.round(it.qty * it.unitPrice!);
      const unitPrice = Math.round(lineTotal / it.qty);
      const unitCost = lineTotal / baseQty;
      avg.set(ing.id, weightedAvgCost(onHand.get(ing.id) ?? 0, avg.get(ing.id)!, baseQty, unitCost));
      onHand.set(ing.id, (onHand.get(ing.id) ?? 0) + baseQty);
      moves.push({ tenantId, branchId, ingredientId: ing.id, type: "receive", qty: baseQty, unitCost, refType: "receipt", refId: receiptId, createdBy: user.id });
      return { id: newId(), tenantId, receiptId, ingredientId: ing.id, qty: it.qty, unitPrice, lineTotal };
    });

    await runBatch(db, [
      db.insert(schema.goodsReceipts).values({
        id: receiptId,
        tenantId,
        branchId,
        supplierId: input.supplierId,
        docNo: input.docNo,
        note: input.note,
        total: lines.reduce((s, l) => s + l.lineTotal, 0),
        createdBy: user.id,
        createdAt: Date.now(),
      }),
      db.insert(schema.goodsReceiptItems).values(lines),
      ...movementStatements(db, moves),
      ...[...avg].map(([id, cost]) => db.update(schema.ingredients).set({ avgCost: cost }).where(eq(schema.ingredients.id, id))),
    ]);
    return c.json({ id: receiptId }, 201);
  })

  // ── adjustments & waste
  .post("/adjustments", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const input = await body(c, adjustmentSchema);
    const ings = await ownedIngredients(c.var.db, tenantId, input.items.map((i) => i.ingredientId));
    const moves: Movement[] = input.items.map((it) => ({
      tenantId,
      branchId,
      ingredientId: it.ingredientId,
      type: input.type,
      // waste is entered as a positive amount thrown away
      qty: input.type === "waste" ? -Math.abs(it.qty) : it.qty,
      unitCost: ings.get(it.ingredientId)!.avgCost,
      note: input.note,
      createdBy: user.id,
    }));
    await runBatch(c.var.db, [
      ...movementStatements(c.var.db, moves),
      auditLog(c.var.db, user, `stock.${input.type}`, undefined, { items: input.items, note: input.note }),
    ]);
    return c.json({ ok: true });
  })

  // ── transfer between branches: out of the current branch, into another
  .post("/transfers", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const input = await body(c, transferSchema);
    if (input.toBranchId === branchId) return fail(422, "เลือกสาขาปลายทางที่ไม่ใช่สาขานี้");
    const to = await c.var.db.query.branches.findFirst({
      where: and(eq(schema.branches.id, input.toBranchId), eq(schema.branches.tenantId, tenantId), eq(schema.branches.active, true)),
    });
    if (!to) return fail(404, "ไม่พบสาขา");
    const ings = await ownedIngredients(c.var.db, tenantId, input.items.map((i) => i.ingredientId));
    const refId = newId();
    const moves: Movement[] = input.items.flatMap((it) => {
      const base = { tenantId, ingredientId: it.ingredientId, type: "transfer" as const, unitCost: ings.get(it.ingredientId)!.avgCost, refType: "transfer", refId, note: input.note, createdBy: user.id };
      return [
        { ...base, branchId, qty: -it.qty },
        { ...base, branchId: to.id, qty: it.qty },
      ];
    });
    await runBatch(c.var.db, [
      ...movementStatements(c.var.db, moves),
      auditLog(c.var.db, user, "stock.transfer", { type: "transfer", id: refId }, { to: to.id, items: input.items }),
    ]);
    return c.json({ id: refId }, 201);
  })

  // ── stock count: record the difference between counted and system quantity
  .post("/counts", async (c) => {
    const { tenantId, branchId, user } = ctx(c);
    const input = await body(c, countSchema);
    const ids = input.items.map((i) => i.ingredientId);
    const ings = await ownedIngredients(c.var.db, tenantId, ids);
    const current = await levels(c.var.db, branchId, ids);
    const moves: Movement[] = input.items.map((it) => ({
      tenantId,
      branchId,
      ingredientId: it.ingredientId,
      type: "count",
      qty: roundQty(it.counted - (current.get(it.ingredientId) ?? 0)),
      unitCost: ings.get(it.ingredientId)!.avgCost,
      note: input.note,
      createdBy: user.id,
    }));
    const stmts = movementStatements(c.var.db, moves);
    const differences = moves.filter((m) => m.qty !== 0).length;
    await runBatch(c.var.db, [...stmts, auditLog(c.var.db, user, "stock.count", undefined, { counted: input.items.length, differences })]);
    return c.json({ differences });
  })

  // ── ledger
  .get("/movements", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const ingredientId = c.req.query("ingredientId");
    const type = c.req.query("type");
    const rows = await c.var.db
      .select({ m: schema.stockMovements, name: schema.ingredients.name, unit: schema.ingredients.unit, userName: schema.users.name })
      .from(schema.stockMovements)
      .innerJoin(schema.ingredients, eq(schema.ingredients.id, schema.stockMovements.ingredientId))
      .leftJoin(schema.users, eq(schema.users.id, schema.stockMovements.createdBy))
      .where(
        and(
          eq(schema.stockMovements.tenantId, tenantId),
          eq(schema.stockMovements.branchId, branchId),
          ingredientId ? eq(schema.stockMovements.ingredientId, ingredientId) : undefined,
          type && (schema.MOVEMENT_TYPES as readonly string[]).includes(type) ? eq(schema.stockMovements.type, type as (typeof schema.MOVEMENT_TYPES)[number]) : undefined,
        ),
      )
      .orderBy(desc(schema.stockMovements.createdAt))
      .limit(300);
    return c.json({ movements: rows.map((r) => ({ ...r.m, name: r.name, unit: r.unit, userName: r.userName })) });
  })

  /** Ingredients at or below their minimum level (for the dashboard). */
  .get("/low", async (c) => {
    const { tenantId, branchId } = ctx(c);
    const rows = await c.var.db
      .select({ id: schema.ingredients.id, name: schema.ingredients.name, unit: schema.ingredients.unit, minLevel: schema.ingredients.minLevel, onHand: sql<number>`coalesce(${schema.stockLevels.qty}, 0)` })
      .from(schema.ingredients)
      .leftJoin(schema.stockLevels, and(eq(schema.stockLevels.ingredientId, schema.ingredients.id), eq(schema.stockLevels.branchId, branchId)))
      .where(and(eq(schema.ingredients.tenantId, tenantId), eq(schema.ingredients.active, true), sql`${schema.ingredients.minLevel} > 0`, sql`coalesce(${schema.stockLevels.qty}, 0) <= ${schema.ingredients.minLevel}`));
    return c.json({ low: rows });
  });
