import type { Context } from "hono";
import { and, eq, inArray, ne } from "drizzle-orm";
import * as schema from "../../db/schema";
import { computeTotals, lineTotal, type ChannelPricing } from "../../shared/pricing";
import type { AppEnv, DB } from "../env";
import { fail } from "../lib/http";
import { kitchenStub, type KitchenEvent } from "../kitchen-hub";
import { getSettings } from "../routes/settings";
import { notifyShop } from "../lib/line";
import { roundQty } from "../../shared/stock";
import { applyPromotions } from "../../shared/promotions";
import { stampReward } from "../../shared/stamps";
import { loadPromotions } from "./promotions";

export type Order = typeof schema.orders.$inferSelect;

export async function loadOrder(db: DB, tenantId: string, orderId: string) {
  const order = await db.query.orders.findFirst({
    where: and(eq(schema.orders.id, orderId), eq(schema.orders.tenantId, tenantId)),
  });
  if (!order) return fail(404, "ไม่พบออเดอร์");
  return order;
}

export async function loadOrderDetail(db: DB, tenantId: string, orderId: string) {
  const order = await loadOrder(db, tenantId, orderId);
  const [items, payments, table, channel, customer, branch, taxInvoice, refunds] = await db.batch([
    db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId)).orderBy(schema.orderItems.updatedAt),
    db.select().from(schema.payments).where(eq(schema.payments.orderId, orderId)),
    db.select({ name: schema.diningTables.name }).from(schema.diningTables).where(eq(schema.diningTables.id, order.tableId ?? "")),
    db.select().from(schema.channels).where(eq(schema.channels.id, order.channelId)),
    db
      .select({
        id: schema.customers.id,
        name: schema.customers.name,
        phone: schema.customers.phone,
        points: schema.customers.points,
        stamps: schema.customers.stamps,
        stampRewards: schema.customers.stampRewards,
      })
      .from(schema.customers)
      .where(eq(schema.customers.id, order.customerId ?? "")),
    db
      .select({ name: schema.branches.name, address: schema.branches.address, phone: schema.branches.phone, taxBranchCode: schema.branches.taxBranchCode })
      .from(schema.branches)
      .where(eq(schema.branches.id, order.branchId)),
    db.select().from(schema.taxInvoices).where(eq(schema.taxInvoices.orderId, orderId)),
    db.select().from(schema.refunds).where(eq(schema.refunds.orderId, orderId)).orderBy(schema.refunds.createdAt),
  ]);
  // names for the people on refund slips and service lines
  const staffIds = [...new Set([...refunds.flatMap((r) => [r.createdBy, r.approvedBy]), ...items.map((i) => i.servedBy)].filter((x): x is string => !!x))];
  const staff = staffIds.length
    ? await db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, staffIds))
    : [];
  return {
    ...order,
    staffNames: Object.fromEntries(staff.map((s) => [s.id, s.name])) as Record<string, string>,
    tableName: table[0]?.name ?? null,
    channel: channel[0] ?? null,
    customer: customer[0] ?? null,
    branch: branch[0] ?? null,
    taxInvoice: taxInvoice[0] ?? null,
    items,
    payments,
    refunds,
  };
}

export function assertOpen(order: Order) {
  if (order.status !== "open") fail(409, "ออเดอร์นี้ปิดไปแล้ว");
}

/** Recomputes and stores the order totals from its non-void items. */
export async function recalcOrder(db: DB, order: Order) {
  const [settings, channel, items, promos] = await Promise.all([
    getSettings(db, order.tenantId),
    db.query.channels.findFirst({ where: eq(schema.channels.id, order.channelId) }),
    db
      .select({
        lineTotal: schema.orderItems.lineTotal,
        productId: schema.orderItems.productId,
        unitPrice: schema.orderItems.unitPrice,
        qty: schema.orderItems.qty,
        categoryId: schema.products.categoryId,
      })
      .from(schema.orderItems)
      .leftJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
      .where(and(eq(schema.orderItems.orderId, order.id), ne(schema.orderItems.kitchenStatus, "void"))),
    loadPromotions(db, order.tenantId),
  ]);
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  // promotions first, then the staff discount, then points; if items were removed after
  // redeeming, give back the points that no longer fit so nobody pays points for nothing
  const promo = applyPromotions(promos, items, { now: Date.now(), couponCode: order.couponCode });
  const discount = Math.min(order.discount, subtotal - promo.total);
  // stamp card: free items used on this bill (the cheapest eligible ones)
  const reward = settings.stampEnabled ? stampReward(settings, items, order.stampRewardsUsed) : { used: 0, discount: 0 };
  const stampDiscount = Math.min(reward.discount, subtotal - promo.total - discount);
  let pointsRedeemed = order.pointsRedeemed;
  const pointValue = settings.loyaltyPointValue;
  const left = subtotal - promo.total - discount - stampDiscount;
  if (pointsRedeemed * pointValue > left) pointsRedeemed = Math.floor(left / pointValue);
  const loyaltyDiscount = pointsRedeemed * pointValue;
  const totals = computeTotals({
    lineTotals: items.map((i) => i.lineTotal),
    discount: promo.total + discount + stampDiscount + loyaltyDiscount,
    channelType: order.channelType,
    vatMode: settings.vatMode,
    vatRate: settings.vatRate,
    serviceChargeRate: settings.serviceChargeRate,
    gpRate: channel?.gpRate ?? 0,
  });
  const stored = {
    ...totals,
    discount,
    promoDiscount: promo.total,
    promotions: promo.applied,
    stampDiscount,
    stampRewardsUsed: stampDiscount ? reward.used : 0,
    loyaltyDiscount,
    pointsRedeemed,
  };
  await db.update(schema.orders).set(stored).where(eq(schema.orders.id, order.id));
  return stored;
}

/** Marks every not-yet-sent item of an order as sent to the kitchen. Returns how many. */
export async function sendNewItems(db: DB, orderId: string) {
  const now = Date.now();
  const rows = await db
    .update(schema.orderItems)
    .set({ kitchenStatus: "sent", sentAt: now, updatedAt: now })
    .where(and(eq(schema.orderItems.orderId, orderId), inArray(schema.orderItems.kitchenStatus, ["new"])))
    .returning({ id: schema.orderItems.id });
  return rows.length;
}

/** Fire-and-forget realtime notification to POS/KDS screens of the branch. */
export function notifyKitchen(c: Context<AppEnv>, branchId: string, event: KitchenEvent, tenantId = c.var.tenant!.id) {
  c.executionCtx.waitUntil(kitchenStub(c.env, tenantId, branchId).broadcast(event).catch(() => {}));
}

/** LINE alert when a sale pushed ingredients below their minimum level. */
export function alertLowStock(c: Context<AppEnv>, crossed: { name: string; unit: string; onHand: number }[]) {
  if (!crossed.length) return;
  notifyShop(c, "low_stock", "วัตถุดิบใกล้หมด: {0}", [crossed.map((x) => `${x.name} (${roundQty(x.onHand)} ${x.unit})`).join(", ")]);
}

export type AddItemInput = { productId: string; variantId: string | null; modifierIds: string[]; qty: number; note: string | null };

/**
 * Validates a menu selection and returns the priced, snapshotted order-item fields.
 * Shared by the POS and QR self-ordering so both enforce the same rules and prices.
 */
/** A channel's pricing for one dish: its markup/rounding and the dish's set price, if any. */
async function channelPricing(db: DB, channelId: string, productId: string): Promise<ChannelPricing | null> {
  const [channel, fixed] = await db.batch([
    db.select({ priceMarkup: schema.channels.priceMarkup, priceRound: schema.channels.priceRound }).from(schema.channels).where(eq(schema.channels.id, channelId)),
    db.select({ price: schema.channelPrices.price }).from(schema.channelPrices).where(and(eq(schema.channelPrices.channelId, channelId), eq(schema.channelPrices.productId, productId))),
  ]);
  if (!channel[0]) return null;
  return { ...channel[0], prices: fixed[0] ? { [productId]: fixed[0].price } : {} };
}

export async function priceItem(db: DB, tenantId: string, input: AddItemInput, channelId?: string | null) {
  const product = await db.query.products.findFirst({
    where: and(eq(schema.products.id, input.productId), eq(schema.products.tenantId, tenantId), eq(schema.products.active, true)),
  });
  if (!product) return fail(422, "ไม่พบเมนู");
  if (product.soldOut) return fail(422, "เมนูนี้หมดแล้ว");

  const [variants, links, category] = await db.batch([
    db.select().from(schema.productVariants).where(eq(schema.productVariants.productId, product.id)),
    db.select().from(schema.productModifierGroups).where(eq(schema.productModifierGroups.productId, product.id)),
    db.select({ station: schema.categories.station }).from(schema.categories).where(eq(schema.categories.id, product.categoryId ?? "")),
  ]);

  let variant = null;
  if (variants.length) {
    variant = variants.find((v) => v.id === input.variantId);
    if (!variant) return fail(422, "กรุณาเลือกตัวเลือกของเมนู");
  }

  const groupIds = links.map((l) => l.groupId);
  const [groups, mods] = groupIds.length
    ? await db.batch([
        db.select().from(schema.modifierGroups).where(inArray(schema.modifierGroups.id, groupIds)),
        db.select().from(schema.modifiers).where(and(inArray(schema.modifiers.groupId, groupIds), eq(schema.modifiers.active, true))),
      ])
    : [[], []];
  const chosen = [...new Set(input.modifierIds)].map((id) => mods.find((m) => m.id === id));
  if (chosen.some((m) => !m)) return fail(422, "ตัวเลือกเสริมไม่ถูกต้อง");
  for (const g of groups) {
    const n = chosen.filter((m) => m!.groupId === g.id).length;
    if (n < g.minSelect || n > g.maxSelect) return fail(422, `"${g.name}" เลือกได้ ${g.minSelect}-${g.maxSelect} รายการ`);
  }

  const snapshot = chosen.map((m) => ({ id: m!.id, name: m!.name, nameEn: m!.nameEn, priceDelta: m!.priceDelta }));
  const pricing = channelId ? await channelPricing(db, channelId, product.id) : null;
  const price = lineTotal(product.price, variant?.priceDelta ?? 0, snapshot.map((m) => m.priceDelta), input.qty, { pricing, productId: product.id });
  return {
    productId: product.id,
    variantId: variant?.id ?? null,
    name: product.name,
    variantName: variant?.name ?? null,
    nameEn: product.nameEn,
    variantNameEn: variant?.nameEn ?? null,
    modifiers: snapshot,
    unitPrice: price.unitPrice,
    qty: input.qty,
    lineTotal: price.lineTotal,
    note: input.note,
    station: (category[0]?.station ?? "kitchen") as "kitchen" | "bar",
    // services never go to the kitchen screen: they count as served the moment they're added
    ...(product.isService ? { kitchenStatus: "served" as const } : {}),
  };
}
