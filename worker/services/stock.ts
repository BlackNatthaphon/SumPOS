import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import { requirements, roundQty } from "../../shared/stock";
import type { DB } from "../env";
import { newId } from "../lib/http";
import { runBatch } from "../lib/batch";
import { stockOn } from "../lib/plans";

type MovementType = (typeof schema.MOVEMENT_TYPES)[number];

export interface Movement {
  tenantId: string;
  branchId: string;
  ingredientId: string;
  type: MovementType;
  qty: number;
  unitCost: number;
  refType?: string | null;
  refId?: string | null;
  note?: string | null;
  createdBy?: string | null;
}

/**
 * Statements that record movements in the ledger and move stock_levels by the same amount.
 * Run them in one db.batch so the ledger and the levels never disagree.
 */
export function movementStatements(db: DB, movements: Movement[]): BatchItem<"sqlite">[] {
  const moves = movements.map((m) => ({ ...m, qty: roundQty(m.qty) })).filter((m) => m.qty !== 0);
  if (!moves.length) return [];
  const now = Date.now();
  const delta = new Map<string, Movement & { qty: number }>();
  for (const m of moves) {
    const key = `${m.branchId}:${m.ingredientId}`;
    const cur = delta.get(key);
    delta.set(key, { ...m, qty: roundQty((cur?.qty ?? 0) + m.qty) });
  }
  return [
    db.insert(schema.stockMovements).values(
      moves.map((m) => ({
        id: newId(),
        tenantId: m.tenantId,
        branchId: m.branchId,
        ingredientId: m.ingredientId,
        type: m.type,
        qty: m.qty,
        unitCost: m.unitCost,
        refType: m.refType ?? null,
        refId: m.refId ?? null,
        note: m.note ?? null,
        createdBy: m.createdBy ?? null,
        createdAt: now,
      })),
    ),
    ...[...delta.values()].map((d) =>
      db
        .insert(schema.stockLevels)
        .values({ tenantId: d.tenantId, branchId: d.branchId, ingredientId: d.ingredientId, qty: d.qty })
        .onConflictDoUpdate({
          target: [schema.stockLevels.branchId, schema.stockLevels.ingredientId],
          set: { qty: sql`round(${schema.stockLevels.qty} + excluded.qty, 3)` },
        }),
    ),
  ];
}

type ItemRow = { id: string; productId: string; variantId: string | null; modifiers: { id: string }[]; qty: number };

/** Ingredient movements for order items (sign -1 = take out on sale, +1 = put back on void). */
async function itemMovements(db: DB, order: { id: string; tenantId: string; branchId: string }, items: ItemRow[], sign: 1 | -1, userId: string) {
  if (!items.length) return [];
  const productIds = [...new Set(items.map((i) => i.productId))];
  const modifierIds = [...new Set(items.flatMap((i) => i.modifiers.map((m) => m.id)))];
  const lines = await db
    .select()
    .from(schema.recipeLines)
    .where(
      and(
        eq(schema.recipeLines.tenantId, order.tenantId),
        modifierIds.length
          ? or(inArray(schema.recipeLines.productId, productIds), inArray(schema.recipeLines.modifierId, modifierIds))
          : inArray(schema.recipeLines.productId, productIds),
      ),
    );
  const need = requirements(
    lines,
    items.map((i) => ({ productId: i.productId, variantId: i.variantId, modifierIds: i.modifiers.map((m) => m.id), qty: i.qty })),
  );
  if (!need.size) return [];
  const costs = await db
    .select({ id: schema.ingredients.id, avgCost: schema.ingredients.avgCost })
    .from(schema.ingredients)
    .where(inArray(schema.ingredients.id, [...need.keys()]));
  return [...need].map(([ingredientId, q]) => ({
    tenantId: order.tenantId,
    branchId: order.branchId,
    ingredientId,
    type: (sign < 0 ? "sale" : "sale_return") as MovementType,
    qty: sign * q,
    unitCost: costs.find((c) => c.id === ingredientId)?.avgCost ?? 0,
    refType: "order",
    refId: order.id,
    createdBy: userId,
  }));
}

const itemCols = {
  id: schema.orderItems.id,
  productId: schema.orderItems.productId,
  variantId: schema.orderItems.variantId,
  modifiers: schema.orderItems.modifiers,
  qty: schema.orderItems.qty,
};

/**
 * Takes ingredients out for every item that reached the kitchen and was not deducted yet.
 * Items are claimed with a conditional UPDATE first, so concurrent calls never double-deduct.
 */
export async function deductOrderStock(db: DB, order: { id: string; tenantId: string; branchId: string }, userId: string) {
  // shops without stock (switched off, or not in the plan) sell without touching ingredients
  if (!(await stockOn(db, order.tenantId))) return [];
  const claimed = await db
    .update(schema.orderItems)
    .set({ stockDeducted: true })
    .where(
      and(
        eq(schema.orderItems.orderId, order.id),
        eq(schema.orderItems.stockDeducted, false),
        inArray(schema.orderItems.kitchenStatus, ["sent", "preparing", "ready", "served"]),
      ),
    )
    .returning(itemCols);
  const moves = await itemMovements(db, order, claimed, -1, userId);
  await runBatch(db, movementStatements(db, moves));
  return crossedMinimum(db, order.branchId, moves);
}

/**
 * Ingredients that this deduction pushed to or below their minimum level (were above it
 * before). Used to alert once, when stock crosses the line, not on every later sale.
 */
async function crossedMinimum(db: DB, branchId: string, moves: Movement[]) {
  if (!moves.length) return [];
  const ids = moves.map((m) => m.ingredientId);
  const rows = await db
    .select({ id: schema.ingredients.id, name: schema.ingredients.name, unit: schema.ingredients.unit, minLevel: schema.ingredients.minLevel, qty: schema.stockLevels.qty })
    .from(schema.ingredients)
    .innerJoin(schema.stockLevels, and(eq(schema.stockLevels.ingredientId, schema.ingredients.id), eq(schema.stockLevels.branchId, branchId)))
    .where(inArray(schema.ingredients.id, ids));
  return rows
    .filter((r) => {
      const used = -(moves.find((m) => m.ingredientId === r.id)?.qty ?? 0);
      return r.minLevel > 0 && r.qty <= r.minLevel && r.qty + used > r.minLevel;
    })
    .map((r) => ({ name: r.name, unit: r.unit, onHand: r.qty }));
}

/** Puts ingredients back for deducted items that are being voided (all of the order's when itemIds is omitted). */
export async function returnOrderStock(db: DB, order: { id: string; tenantId: string; branchId: string }, userId: string, itemIds?: string[]) {
  const claimed = await db
    .update(schema.orderItems)
    .set({ stockDeducted: false })
    .where(
      and(
        eq(schema.orderItems.orderId, order.id),
        eq(schema.orderItems.stockDeducted, true),
        itemIds ? inArray(schema.orderItems.id, itemIds) : undefined,
      ),
    )
    .returning(itemCols);
  await runBatch(db, movementStatements(db, await itemMovements(db, order, claimed, 1, userId)));
}
