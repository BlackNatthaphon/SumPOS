// Money is stored as integer satang (1 baht = 100). Rates are basis points (7% = 700).
// Timestamps are epoch milliseconds. Every tenant-owned table carries tenant_id.
import { sqliteTable, text, integer, real, index, uniqueIndex, primaryKey } from "drizzle-orm/sqlite-core";
import type { AppliedPromo } from "../shared/promotions";

const id = () => text("id").primaryKey();
const tenantId = () => text("tenant_id").notNull();
const createdAt = () => integer("created_at").notNull();

// ───────────── Platform ─────────────

export const plans = sqliteTable("plans", {
  id: id(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  priceMonthly: integer("price_monthly").notNull(),
  maxBranches: integer("max_branches").notNull().default(1),
  maxUsers: integer("max_users").notNull().default(5),
  maxProducts: integer("max_products").notNull().default(200),
  // paid features included (shared/features.ts); edited on the super-admin plans page
  features: text("features", { mode: "json" }).$type<string[]>().notNull().default([]),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const tenants = sqliteTable("tenants", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  status: text("status", { enum: ["trial", "active", "suspended"] }).notNull().default("trial"),
  planId: text("plan_id"),
  // denormalized from the latest subscription, checked on every request
  paidUntil: integer("paid_until").notNull(),
  // PDPA: the owner asked for the shop and its data to be deleted
  deleteRequestedAt: integer("delete_requested_at"),
  // shop that referred this one; both get a free month on its first paid renewal
  referredBy: text("referred_by"),
  referralRewardedAt: integer("referral_rewarded_at"),
  createdAt: createdAt(),
});

// One row per renewal: approved rows extend tenants.paid_until; pending rows are
// tenant-submitted payment slips waiting for a super admin.
export const subscriptions = sqliteTable(
  "subscriptions",
  {
    id: id(),
    tenantId: tenantId(),
    planId: text("plan_id"),
    months: integer("months").notNull().default(1),
    startsAt: integer("starts_at").notNull(),
    endsAt: integer("ends_at").notNull(),
    amount: integer("amount").notNull().default(0),
    slipKey: text("slip_key"),
    status: text("status", { enum: ["pending", "approved", "rejected"] }).notNull().default("approved"),
    note: text("note"),
    createdBy: text("created_by"),
    reviewedBy: text("reviewed_by"),
    reviewedAt: integer("reviewed_at"),
    createdAt: createdAt(),
  },
  (t) => [index("subscriptions_tenant_idx").on(t.tenantId), index("subscriptions_status_idx").on(t.status)],
);

// Platform-wide key/value settings (e.g. where tenants pay their subscription).
export const platformSettings = sqliteTable("platform_settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const branches = sqliteTable(
  "branches",
  {
    id: id(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    address: text("address"),
    phone: text("phone"),
    // Revenue Department branch number for tax invoices; null = head office (00000)
    taxBranchCode: text("tax_branch_code"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("branches_tenant_idx").on(t.tenantId)],
);

// ───────────── Users & auth ─────────────

export const ROLES = ["owner", "manager", "cashier", "waiter", "kitchen", "superadmin"] as const;

export const users = sqliteTable(
  "users",
  {
    id: id(),
    // null for platform super admins
    tenantId: text("tenant_id"),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash"),
    pinHash: text("pin_hash"),
    role: text("role", { enum: ROLES }).notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_tenant_email_idx").on(t.tenantId, t.email)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    // sha256 of the cookie token, so a DB leak does not leak live sessions
    id: id(),
    userId: text("user_id").notNull(),
    tenantId: text("tenant_id"),
    branchId: text("branch_id"),
    impersonatorId: text("impersonator_id"),
    expiresAt: integer("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

// ───────────── Settings & audit ─────────────

export const tenantSettings = sqliteTable("tenant_settings", {
  tenantId: text("tenant_id").primaryKey(),
  shopName: text("shop_name").notNull(),
  logoKey: text("logo_key"),
  primaryColor: text("primary_color").notNull().default("#0f766e"),
  themeMode: text("theme_mode", { enum: ["light", "dark", "system"] }).notNull().default("system"),
  language: text("language", { enum: ["th", "en"] }).notNull().default("th"),
  address: text("address"),
  phone: text("phone"),
  taxId: text("tax_id"),
  receiptHeader: text("receipt_header"),
  receiptFooter: text("receipt_footer"),
  vatMode: text("vat_mode", { enum: ["none", "included", "excluded"] }).notNull().default("none"),
  vatRate: integer("vat_rate").notNull().default(700),
  serviceChargeRate: integer("service_charge_rate").notNull().default(0),
  promptpayId: text("promptpay_id"),
  stockDeductOn: text("stock_deduct_on", { enum: ["send", "pay"] }).notNull().default("pay"),
  // the shop tracks ingredient stock (off hides stock/recipes and skips deduction)
  stockEnabled: integer("stock_enabled", { mode: "boolean" }).notNull().default(true),
  // QR self-ordering at the table: off, straight to the kitchen, or staff confirms first
  qrMode: text("qr_mode", { enum: ["off", "auto", "confirm"] }).notNull().default("auto"),
  loyaltyEnabled: integer("loyalty_enabled", { mode: "boolean" }).notNull().default(false),
  // earn 1 point per this many baht of the bill total
  loyaltyEarnBaht: integer("loyalty_earn_baht").notNull().default(25),
  // satang one point is worth when redeemed
  loyaltyPointValue: integer("loyalty_point_value").notNull().default(100),
  // LINE Messaging API (secrets are never sent back to the browser)
  lineToken: text("line_token"),
  lineSecret: text("line_secret"),
  lineTargets: text("line_targets", { mode: "json" }).$type<string[]>().notNull().default([]),
  lineEvents: text("line_events", { mode: "json" }).$type<string[]>().notNull().default(["shift_close", "low_stock", "void"]),
  // the Official Account's @id, for the "add friend" QR (filled in when the token is saved)
  lineBasicId: text("line_basic_id"),
  // members registered via LINE get a message with their points after each purchase
  lineMemberPush: integer("line_member_push", { mode: "boolean" }).notNull().default(true),
  // stamp card: every eligible item is a stamp; `stampGoal` stamps = one free item
  stampEnabled: integer("stamp_enabled", { mode: "boolean" }).notNull().default(false),
  stampGoal: integer("stamp_goal").notNull().default(10),
  // which items count (both empty = every item) and what the reward is called
  stampProductIds: text("stamp_product_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
  stampCategoryIds: text("stamp_category_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
  stampRewardName: text("stamp_reward_name"),
  // LINE marketing: coupons sent to members who stopped coming / on their birthday
  winbackEnabled: integer("winback_enabled", { mode: "boolean" }).notNull().default(false),
  winbackDays: integer("winback_days").notNull().default(30),
  winbackPromotionId: text("winback_promotion_id"),
  birthdayEnabled: integer("birthday_enabled", { mode: "boolean" }).notNull().default(false),
  birthdayPromotionId: text("birthday_promotion_id"),
  // Google Maps review link, sent with the thank-you message now and then
  reviewUrl: text("review_url"),
  // public mini-website at /s/{slug}
  siteEnabled: integer("site_enabled", { mode: "boolean" }).notNull().default(true),
  siteAbout: text("site_about"),
  siteHours: text("site_hours"),
  siteMapUrl: text("site_map_url"),
  // walk-in queue: customers can take numbers (off = closed for new numbers)
  queueEnabled: integer("queue_enabled", { mode: "boolean" }).notNull().default(true),
  // AI tips added to the morning sales summary on LINE
  aiTipsEnabled: integer("ai_tips_enabled", { mode: "boolean" }).notNull().default(false),
  // the shop's own SlipOK account for checking PromptPay slips (the key is never sent back)
  slipokApiKey: text("slipok_api_key"),
  slipokBranchId: text("slipok_branch_id"),
  updatedAt: integer("updated_at").notNull(),
});

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: id(),
    tenantId: text("tenant_id"),
    userId: text("user_id"),
    action: text("action").notNull(),
    entity: text("entity"),
    entityId: text("entity_id"),
    data: text("data", { mode: "json" }),
    createdAt: createdAt(),
  },
  (t) => [index("audit_tenant_created_idx").on(t.tenantId, t.createdAt)],
);

// Monotonic counters (order numbers, receipt numbers) per tenant.
export const counters = sqliteTable(
  "counters",
  {
    tenantId: tenantId(),
    key: text("key").notNull(),
    value: integer("value").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.key] })],
);

// ───────────── Menu ─────────────

export const categories = sqliteTable(
  "categories",
  {
    id: id(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    // shown when the screen is in English (falls back to name)
    nameEn: text("name_en"),
    station: text("station", { enum: ["kitchen", "bar"] }).notNull().default("kitchen"),
    sort: integer("sort").notNull().default(0),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [index("categories_tenant_idx").on(t.tenantId)],
);

export const products = sqliteTable(
  "products",
  {
    id: id(),
    tenantId: tenantId(),
    categoryId: text("category_id"),
    name: text("name").notNull(),
    // shown when the screen is in English (falls back to name)
    nameEn: text("name_en"),
    sku: text("sku"),
    price: integer("price").notNull(),
    imageKey: text("image_key"),
    // short line shown under the name on the QR menu and shop website
    description: text("description"),
    // "⭐ แนะนำ": picked by the shop, shown first to customers
    recommended: integer("recommended", { mode: "boolean" }).notNull().default(false),
    // ran out for today: still listed, but can't be ordered (staff flip it from the POS)
    soldOut: integer("sold_out", { mode: "boolean" }).notNull().default(false),
    // a service (massage, delivery fee, corkage…): skips the kitchen screen and stock
    isService: integer("is_service", { mode: "boolean" }).notNull().default(false),
    sort: integer("sort").notNull().default(0),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("products_tenant_idx").on(t.tenantId)],
);

export const productVariants = sqliteTable(
  "product_variants",
  {
    id: id(),
    tenantId: tenantId(),
    productId: text("product_id").notNull(),
    name: text("name").notNull(),
    // shown when the screen is in English (falls back to name)
    nameEn: text("name_en"),
    priceDelta: integer("price_delta").notNull().default(0),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [index("variants_product_idx").on(t.productId)],
);

export const modifierGroups = sqliteTable(
  "modifier_groups",
  {
    id: id(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    // shown when the screen is in English (falls back to name)
    nameEn: text("name_en"),
    minSelect: integer("min_select").notNull().default(0),
    maxSelect: integer("max_select").notNull().default(1),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [index("modgroups_tenant_idx").on(t.tenantId)],
);

export const modifiers = sqliteTable(
  "modifiers",
  {
    id: id(),
    tenantId: tenantId(),
    groupId: text("group_id").notNull(),
    name: text("name").notNull(),
    // shown when the screen is in English (falls back to name)
    nameEn: text("name_en"),
    priceDelta: integer("price_delta").notNull().default(0),
    sort: integer("sort").notNull().default(0),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [index("modifiers_group_idx").on(t.groupId)],
);

export const productModifierGroups = sqliteTable(
  "product_modifier_groups",
  {
    tenantId: tenantId(),
    productId: text("product_id").notNull(),
    groupId: text("group_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.groupId] })],
);

// ───────────── Floor ─────────────

export const zones = sqliteTable(
  "zones",
  {
    id: id(),
    tenantId: tenantId(),
    branchId: text("branch_id").notNull(),
    name: text("name").notNull(),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [index("zones_branch_idx").on(t.tenantId, t.branchId)],
);

export const diningTables = sqliteTable(
  "dining_tables",
  {
    id: id(),
    tenantId: tenantId(),
    branchId: text("branch_id").notNull(),
    zoneId: text("zone_id"),
    name: text("name").notNull(),
    seats: integer("seats").notNull().default(4),
    // secret part of the table's QR ordering link; regenerate to invalidate printed codes
    qrToken: text("qr_token"),
    sort: integer("sort").notNull().default(0),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [index("tables_branch_idx").on(t.tenantId, t.branchId)],
);

// ───────────── Sales ─────────────

export const channels = sqliteTable(
  "channels",
  {
    id: id(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    type: text("type", { enum: ["dine_in", "takeaway", "delivery"] }).notNull(),
    gpRate: integer("gp_rate").notNull().default(0),
    // delivery-app menu prices: shop price + markup (basis points), rounded up to a step (satang)
    priceMarkup: integer("price_markup").notNull().default(0),
    priceRound: integer("price_round").notNull().default(0),
    sort: integer("sort").notNull().default(0),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [index("channels_tenant_idx").on(t.tenantId)],
);

/** A dish's set price on one channel (beats the markup), e.g. the price listed on LINE MAN. */
export const channelPrices = sqliteTable(
  "channel_prices",
  {
    tenantId: tenantId(),
    channelId: text("channel_id").notNull(),
    productId: text("product_id").notNull(),
    price: integer("price").notNull(),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.productId] }), index("channel_prices_tenant_idx").on(t.tenantId)],
);

export const shifts = sqliteTable(
  "shifts",
  {
    id: id(),
    tenantId: tenantId(),
    branchId: text("branch_id").notNull(),
    openedBy: text("opened_by").notNull(),
    openedAt: integer("opened_at").notNull(),
    openingCash: integer("opening_cash").notNull(),
    closedBy: text("closed_by"),
    closedAt: integer("closed_at"),
    closingCash: integer("closing_cash"),
    expectedCash: integer("expected_cash"),
    note: text("note"),
  },
  (t) => [index("shifts_branch_idx").on(t.tenantId, t.branchId, t.openedAt)],
);

export const ORDER_STATUSES = ["open", "paid", "void"] as const;

export const orders = sqliteTable(
  "orders",
  {
    id: id(),
    tenantId: tenantId(),
    branchId: text("branch_id").notNull(),
    orderNo: text("order_no").notNull(),
    receiptNo: text("receipt_no"),
    channelId: text("channel_id").notNull(),
    channelType: text("channel_type", { enum: ["dine_in", "takeaway", "delivery"] }).notNull(),
    tableId: text("table_id"),
    // set when the order came from a food-court (area) table QR instead of the shop's own table
    areaTableId: text("area_table_id"),
    shiftId: text("shift_id"),
    status: text("status", { enum: ORDER_STATUSES }).notNull().default("open"),
    customerName: text("customer_name"),
    externalRef: text("external_ref"),
    note: text("note"),
    subtotal: integer("subtotal").notNull().default(0),
    discount: integer("discount").notNull().default(0),
    serviceCharge: integer("service_charge").notNull().default(0),
    vat: integer("vat").notNull().default(0),
    total: integer("total").notNull().default(0),
    gpAmount: integer("gp_amount").notNull().default(0),
    stockDeducted: integer("stock_deducted", { mode: "boolean" }).notNull().default(false),
    // automatic promotions and coupons, snapshotted at every recalculation
    promoDiscount: integer("promo_discount").notNull().default(0),
    promotions: text("promotions", { mode: "json" }).$type<AppliedPromo[]>().notNull().default([]),
    couponCode: text("coupon_code"),
    customerId: text("customer_id"),
    loyaltyDiscount: integer("loyalty_discount").notNull().default(0),
    pointsRedeemed: integer("points_redeemed").notNull().default(0),
    pointsEarned: integer("points_earned").notNull().default(0),
    // stamp card: free items used on this bill (their value) and stamps it earned
    stampRewardsUsed: integer("stamp_rewards_used").notNull().default(0),
    stampDiscount: integer("stamp_discount").notNull().default(0),
    stampsEarned: integer("stamps_earned").notNull().default(0),
    // printed as a QR on the receipt: the customer's order page (live status, collect points
    // once when the bill had no member)
    claimToken: text("claim_token"),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
    paidAt: integer("paid_at"),
    voidedBy: text("voided_by"),
    voidReason: text("void_reason"),
    // who gave the bill discount (the cashier, or the manager who approved it)
    discountBy: text("discount_by"),
  },
  (t) => [
    index("orders_branch_status_idx").on(t.tenantId, t.branchId, t.status),
    index("orders_tenant_created_idx").on(t.tenantId, t.createdAt),
    uniqueIndex("orders_claim_idx").on(t.tenantId, t.claimToken),
  ],
);

export const KITCHEN_STATUSES = ["new", "sent", "preparing", "ready", "served", "void"] as const;

export type ModifierSnapshot = { id: string; name: string; nameEn?: string | null; priceDelta: number };

export const orderItems = sqliteTable(
  "order_items",
  {
    id: id(),
    tenantId: tenantId(),
    orderId: text("order_id").notNull(),
    productId: text("product_id").notNull(),
    variantId: text("variant_id"),
    name: text("name").notNull(),
    variantName: text("variant_name"),
    // English snapshot of the names, for receipts/KDS/QR shown in English
    nameEn: text("name_en"),
    variantNameEn: text("variant_name_en"),
    modifiers: text("modifiers", { mode: "json" }).$type<ModifierSnapshot[]>().notNull(),
    unitPrice: integer("unit_price").notNull(),
    qty: integer("qty").notNull(),
    lineTotal: integer("line_total").notNull(),
    note: text("note"),
    station: text("station", { enum: ["kitchen", "bar"] }).notNull().default("kitchen"),
    kitchenStatus: text("kitchen_status", { enum: KITCHEN_STATUSES }).notNull().default("new"),
    // ingredients for this line have been taken out of stock
    stockDeducted: integer("stock_deducted", { mode: "boolean" }).notNull().default(false),
    source: text("source", { enum: ["staff", "qr"] }).notNull().default("staff"),
    // units of this line already returned and refunded after payment
    returnedQty: integer("returned_qty").notNull().default(0),
    // the staff member who performed a service item (massage, haircut, delivery, ...)
    servedBy: text("served_by"),
    sentAt: integer("sent_at"),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("items_order_idx").on(t.orderId),
    index("items_kitchen_idx").on(t.tenantId, t.kitchenStatus),
  ],
);

export const payments = sqliteTable(
  "payments",
  {
    id: id(),
    tenantId: tenantId(),
    orderId: text("order_id").notNull(),
    method: text("method", { enum: ["cash", "promptpay", "delivery"] }).notNull(),
    amount: integer("amount").notNull(),
    received: integer("received"),
    change: integer("change"),
    ref: text("ref"),
    // bank transaction reference of a verified PromptPay slip (one slip, one payment)
    slipRef: text("slip_ref"),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("payments_order_idx").on(t.orderId), uniqueIndex("payments_slip_idx").on(t.tenantId, t.slipRef)],
);

// Full tax invoice (ใบกำกับภาษีเต็มรูป) issued for a paid bill on request.
export type RefundLine = { itemId: string; name: string; qty: number; amount: number };

/** Items returned after the bill was paid, and the money given back. */
export const refunds = sqliteTable(
  "refunds",
  {
    id: id(),
    tenantId: tenantId(),
    branchId: text("branch_id").notNull(),
    orderId: text("order_id").notNull(),
    // the shift open when the money left the drawer (cash refunds lower the expected cash)
    shiftId: text("shift_id"),
    refundNo: text("refund_no").notNull(),
    method: text("method", { enum: ["cash", "transfer"] }).notNull(),
    amount: integer("amount").notNull(),
    reason: text("reason").notNull(),
    items: text("items", { mode: "json" }).$type<RefundLine[]>().notNull(),
    restocked: integer("restocked", { mode: "boolean" }).notNull().default(false),
    createdBy: text("created_by").notNull(),
    // the manager whose PIN approved it, when the person giving the refund lacks the right
    approvedBy: text("approved_by"),
    createdAt: createdAt(),
  },
  (t) => [index("refunds_order_idx").on(t.orderId), index("refunds_tenant_created_idx").on(t.tenantId, t.createdAt), index("refunds_shift_idx").on(t.shiftId)],
);

export const taxInvoices = sqliteTable(
  "tax_invoices",
  {
    id: id(),
    tenantId: tenantId(),
    branchId: text("branch_id").notNull(),
    orderId: text("order_id").notNull(),
    invoiceNo: text("invoice_no").notNull(),
    buyerName: text("buyer_name").notNull(),
    buyerTaxId: text("buyer_tax_id").notNull(),
    // "00000" = head office
    buyerBranch: text("buyer_branch").notNull().default("00000"),
    buyerAddress: text("buyer_address").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("tax_invoices_order_idx").on(t.orderId), index("tax_invoices_tenant_idx").on(t.tenantId, t.createdAt)],
);

// ───────────── Promotions ─────────────

export const PROMO_TYPES = ["bill_percent", "bill_amount", "item_percent", "buy_x_get_y"] as const;

export const promotions = sqliteTable(
  "promotions",
  {
    id: id(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    type: text("type", { enum: PROMO_TYPES }).notNull(),
    // basis points for *_percent, satang for bill_amount
    value: integer("value").notNull().default(0),
    buyQty: integer("buy_qty").notNull().default(1),
    getQty: integer("get_qty").notNull().default(1),
    // item promotions: which menu items count (both empty = every item)
    productIds: text("product_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
    categoryIds: text("category_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
    minSubtotal: integer("min_subtotal").notNull().default(0),
    // set = a coupon the cashier has to type in; null = applies automatically
    code: text("code"),
    // 0 = Sunday … 6 = Saturday; empty = every day
    days: text("days", { mode: "json" }).$type<number[]>().notNull().default([]),
    // "HH:MM" Bangkok time (happy hour); may wrap past midnight
    startTime: text("start_time"),
    endTime: text("end_time"),
    startsAt: integer("starts_at"),
    endsAt: integer("ends_at"),
    maxUses: integer("max_uses"),
    usedCount: integer("used_count").notNull().default(0),
    sort: integer("sort").notNull().default(0),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("promotions_tenant_idx").on(t.tenantId)],
);

// ───────────── Stock ─────────────
// Quantities are REAL in the ingredient's base unit (g, ml, ชิ้น…).
// Costs are REAL satang per base unit (a gram of coffee costs fractions of a satang).

export const ingredients = sqliteTable(
  "ingredients",
  {
    id: id(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    unit: text("unit").notNull(),
    purchaseUnit: text("purchase_unit"),
    // base units per purchase unit, e.g. 1000 when buying kg and using g
    purchaseFactor: real("purchase_factor").notNull().default(1),
    minLevel: real("min_level").notNull().default(0),
    avgCost: real("avg_cost").notNull().default(0),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("ingredients_tenant_idx").on(t.tenantId)],
);

// Current quantity per branch; always changed together with a stock_movements row.
export const stockLevels = sqliteTable(
  "stock_levels",
  {
    tenantId: tenantId(),
    branchId: text("branch_id").notNull(),
    ingredientId: text("ingredient_id").notNull(),
    qty: real("qty").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.ingredientId] }), index("stock_levels_tenant_idx").on(t.tenantId, t.branchId)],
);

export const MOVEMENT_TYPES = ["sale", "sale_return", "receive", "adjust", "waste", "count", "transfer"] as const;

export const stockMovements = sqliteTable(
  "stock_movements",
  {
    id: id(),
    tenantId: tenantId(),
    branchId: text("branch_id").notNull(),
    ingredientId: text("ingredient_id").notNull(),
    type: text("type", { enum: MOVEMENT_TYPES }).notNull(),
    // signed: negative takes stock out
    qty: real("qty").notNull(),
    unitCost: real("unit_cost").notNull().default(0),
    refType: text("ref_type"),
    refId: text("ref_id"),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
  },
  (t) => [
    index("movements_tenant_created_idx").on(t.tenantId, t.branchId, t.createdAt),
    index("movements_ingredient_idx").on(t.ingredientId, t.createdAt),
    index("movements_ref_idx").on(t.refType, t.refId),
  ],
);

// Bill of materials. Product-level lines always apply; variant/modifier lines are added
// on top when that variant/modifier is chosen.
export const recipeLines = sqliteTable(
  "recipe_lines",
  {
    id: id(),
    tenantId: tenantId(),
    productId: text("product_id"),
    variantId: text("variant_id"),
    modifierId: text("modifier_id"),
    ingredientId: text("ingredient_id").notNull(),
    qty: real("qty").notNull(),
  },
  (t) => [
    index("recipe_product_idx").on(t.tenantId, t.productId),
    index("recipe_modifier_idx").on(t.tenantId, t.modifierId),
  ],
);

export const suppliers = sqliteTable(
  "suppliers",
  {
    id: id(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    phone: text("phone"),
    note: text("note"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [index("suppliers_tenant_idx").on(t.tenantId)],
);

export const goodsReceipts = sqliteTable(
  "goods_receipts",
  {
    id: id(),
    tenantId: tenantId(),
    branchId: text("branch_id").notNull(),
    supplierId: text("supplier_id"),
    docNo: text("doc_no"),
    note: text("note"),
    total: integer("total").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("receipts_tenant_created_idx").on(t.tenantId, t.createdAt)],
);

export const goodsReceiptItems = sqliteTable(
  "goods_receipt_items",
  {
    id: id(),
    tenantId: tenantId(),
    receiptId: text("receipt_id").notNull(),
    ingredientId: text("ingredient_id").notNull(),
    // in purchase units, as written on the supplier's bill
    qty: real("qty").notNull(),
    unitPrice: integer("unit_price").notNull(),
    lineTotal: integer("line_total").notNull(),
  },
  (t) => [index("receipt_items_receipt_idx").on(t.receiptId)],
);

// ───────────── Accounting ─────────────

export const expenses = sqliteTable(
  "expenses",
  {
    id: id(),
    tenantId: tenantId(),
    branchId: text("branch_id").notNull(),
    category: text("category").notNull(),
    amount: integer("amount").notNull(),
    // epoch ms of the business day (00:00 Bangkok) the expense belongs to
    date: integer("date").notNull(),
    note: text("note"),
    paidFromDrawer: integer("paid_from_drawer", { mode: "boolean" }).notNull().default(false),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("expenses_tenant_date_idx").on(t.tenantId, t.branchId, t.date)],
);

// ───────────── Staff time clock ─────────────

export const timeClock = sqliteTable(
  "time_clock",
  {
    id: id(),
    tenantId: tenantId(),
    branchId: text("branch_id").notNull(),
    userId: text("user_id").notNull(),
    inAt: integer("in_at").notNull(),
    outAt: integer("out_at"),
  },
  (t) => [index("time_clock_tenant_idx").on(t.tenantId, t.inAt), index("time_clock_user_idx").on(t.userId, t.inAt)],
);

// ───────────── Walk-in queue ─────────────

export const queueEntries = sqliteTable(
  "queue_entries",
  {
    id: id(),
    tenantId: tenantId(),
    branchId: text("branch_id").notNull(),
    // "A012" style number, per branch per day
    queueNo: text("queue_no").notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    partySize: integer("party_size").notNull().default(2),
    status: text("status", { enum: ["waiting", "called", "seated", "cancelled"] }).notNull().default("waiting"),
    // the customer's link to their live queue page
    token: text("token").notNull(),
    lineUserId: text("line_user_id"),
    createdAt: createdAt(),
    calledAt: integer("called_at"),
  },
  (t) => [index("queue_branch_idx").on(t.tenantId, t.branchId, t.createdAt), uniqueIndex("queue_token_idx").on(t.token)],
);

// ───────────── Members / loyalty ─────────────

export const customers = sqliteTable(
  "customers",
  {
    id: id(),
    tenantId: tenantId(),
    phone: text("phone").notNull(),
    name: text("name"),
    points: integer("points").notNull().default(0),
    visits: integer("visits").notNull().default(0),
    totalSpent: integer("total_spent").notNull().default(0),
    note: text("note"),
    lastVisitAt: integer("last_visit_at"),
    // LINE user who registered through the shop's LINE Official Account
    lineUserId: text("line_user_id"),
    // stamp card progress and free items earned but not used yet
    stamps: integer("stamps").notNull().default(0),
    stampRewards: integer("stamp_rewards").notNull().default(0),
    // "MM-DD"; the year is not needed for a birthday coupon
    birthday: text("birthday"),
    lastWinbackAt: integer("last_winback_at"),
    birthdaySentYear: integer("birthday_sent_year"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("customers_tenant_phone_idx").on(t.tenantId, t.phone), uniqueIndex("customers_tenant_line_idx").on(t.tenantId, t.lineUserId)],
);

// ───────────── Food courts (areas) ─────────────
// An area groups several shops behind shared table QR codes: a customer orders from every
// shop on one page, each shop receives its own part as a normal dine-in order and is paid
// separately at that shop. Area owners have their own login, separate from shop accounts.

export const areaAccounts = sqliteTable("area_accounts", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
});

export const areas = sqliteTable(
  "areas",
  {
    id: id(),
    ownerId: text("owner_id").notNull(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("areas_owner_idx").on(t.ownerId)],
);

export const areaShops = sqliteTable(
  "area_shops",
  {
    id: id(),
    areaId: text("area_id").notNull(),
    tenantId: tenantId(),
    // the shop's branch that receives the orders; chosen by the shop when it accepts
    branchId: text("branch_id"),
    status: text("status", { enum: ["invited", "active"] }).notNull().default("invited"),
    sort: integer("sort").notNull().default(0),
    joinedAt: integer("joined_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("area_shops_area_tenant_idx").on(t.areaId, t.tenantId), index("area_shops_tenant_idx").on(t.tenantId)],
);

export const areaTables = sqliteTable(
  "area_tables",
  {
    id: id(),
    areaId: text("area_id").notNull(),
    name: text("name").notNull(),
    qrToken: text("qr_token").notNull().unique(),
    sort: integer("sort").notNull().default(0),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("area_tables_area_idx").on(t.areaId)],
);
