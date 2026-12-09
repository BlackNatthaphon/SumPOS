import { z } from "zod";
import { FEATURES } from "./features";

const money = z.number().int().min(0).max(100_000_000);
const rateBp = z.number().int().min(0).max(10000);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const RESERVED_SLUGS = ["www", "app", "api", "admin", "mail", "static", "files", "help", "support"];

export const signupSchema = z.object({
  shopName: z.string().trim().min(1).max(100),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/, "ใช้ a-z, 0-9, - ความยาว 3-32 ตัว")
    .refine((s) => !RESERVED_SLUGS.includes(s), "ชื่อนี้สงวนไว้"),
  name: z.string().trim().min(1).max(100),
  email: z.email().trim().toLowerCase(),
  password: z.string().min(8).max(200),
  language: z.enum(["th", "en"]).default("th"),
  // slug of the shop that invited this one (referral)
  ref: z.string().trim().toLowerCase().max(40).optional(),
});

export const loginSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(1).max(200),
});

/** Super admin login: an email or a plain username. */
export const adminLoginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1).max(200),
  password: z.string().min(1).max(200),
});

export const pinLoginSchema = z.object({
  userId: z.string().min(1),
  pin: z.string().regex(/^\d{4,6}$/),
});

const optionalUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => !v || /^https:\/\/\S+$/.test(v), "ลิงก์ต้องขึ้นต้นด้วย https://")
  .transform((v) => v || null)
  .nullable()
  .default(null);

export const settingsSchema = z.object({
  shopName: z.string().trim().min(1).max(100),
  primaryColor: hexColor,
  themeMode: z.enum(["light", "dark", "system"]),
  language: z.enum(["th", "en"]),
  address: z.string().max(500).nullable(),
  phone: z.string().max(50).nullable(),
  taxId: z.string().max(20).nullable(),
  receiptHeader: z.string().max(500).nullable(),
  receiptFooter: z.string().max(500).nullable(),
  vatMode: z.enum(["none", "included", "excluded"]),
  vatRate: rateBp,
  serviceChargeRate: rateBp,
  promptpayId: z.string().max(20).nullable(),
  stockDeductOn: z.enum(["send", "pay"]),
  stockEnabled: z.boolean().default(true),
  qrMode: z.enum(["off", "auto", "confirm"]),
  loyaltyEnabled: z.boolean(),
  loyaltyEarnBaht: z.number().int().min(1).max(100000),
  loyaltyPointValue: z.number().int().min(1).max(100000),
  lineMemberPush: z.boolean().default(true),
  stampEnabled: z.boolean().default(false),
  stampGoal: z.number().int().min(2).max(100).default(10),
  stampProductIds: z.array(z.string()).max(500).default([]),
  stampCategoryIds: z.array(z.string()).max(100).default([]),
  stampRewardName: z.string().trim().max(60).transform((v) => v || null).nullable().default(null),
  winbackEnabled: z.boolean().default(false),
  winbackDays: z.number().int().min(7).max(365).default(30),
  winbackPromotionId: z.string().nullable().default(null),
  birthdayEnabled: z.boolean().default(false),
  birthdayPromotionId: z.string().nullable().default(null),
  reviewUrl: optionalUrl,
  siteEnabled: z.boolean().default(true),
  siteAbout: z.string().trim().max(1000).transform((v) => v || null).nullable().default(null),
  siteHours: z.string().trim().max(300).transform((v) => v || null).nullable().default(null),
  siteMapUrl: optionalUrl,
  queueEnabled: z.boolean().default(true),
  aiTipsEnabled: z.boolean().default(false),
});
export type SettingsInput = z.infer<typeof settingsSchema>;

export const LINE_EVENTS = ["shift_close", "low_stock", "void", "qr_order", "daily_summary"] as const;

export const lineSettingsSchema = z.object({
  // omitted = keep the stored secret; null = remove it
  token: z.string().trim().min(10).max(500).nullable().optional(),
  secret: z.string().trim().min(10).max(200).nullable().optional(),
  events: z.array(z.enum(LINE_EVENTS)).max(10),
  targets: z.array(z.string().regex(/^[CRU][0-9a-f]{32}$/, "LINE ID ไม่ถูกต้อง")).max(10).optional(),
});

export const userSchema = z.object({
  email: z.email().trim().toLowerCase(),
  name: z.string().trim().min(1).max(100),
  role: z.enum(["owner", "manager", "cashier", "waiter", "kitchen"]),
  password: z.string().min(8).max(200).optional(),
  pin: z.string().regex(/^\d{4,6}$/).optional(),
  active: z.boolean().default(true),
});

const nameEn = z.string().trim().max(200).transform((v) => v || null).nullable().default(null);

export const categorySchema = z.object({
  name: z.string().trim().min(1).max(100),
  nameEn,
  station: z.enum(["kitchen", "bar"]),
  sort: z.number().int().default(0),
  active: z.boolean().default(true),
});

export const productSchema = z.object({
  categoryId: z.string().nullable(),
  name: z.string().trim().min(1).max(200),
  nameEn,
  sku: z.string().max(50).nullable().default(null),
  price: money,
  description: z.string().trim().max(300).nullable().default(null),
  recommended: z.boolean().default(false),
  isService: z.boolean().default(false),
  sort: z.number().int().default(0),
  active: z.boolean().default(true),
  variants: z
    .array(z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(50), nameEn, priceDelta: z.number().int() }))
    .default([]),
  modifierGroupIds: z.array(z.string()).default([]),
});

export const modifierGroupSchema = z.object({
  name: z.string().trim().min(1).max(100),
  nameEn,
  minSelect: z.number().int().min(0).max(20),
  maxSelect: z.number().int().min(1).max(20),
  sort: z.number().int().default(0),
  modifiers: z
    .array(z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(100), nameEn, priceDelta: z.number().int() }))
    .min(1),
});

export const zoneSchema = z.object({ name: z.string().trim().min(1).max(50), sort: z.number().int().default(0) });

export const tableSchema = z.object({
  name: z.string().trim().min(1).max(50),
  zoneId: z.string().nullable(),
  seats: z.number().int().min(1).max(100).default(4),
  sort: z.number().int().default(0),
  active: z.boolean().default(true),
});

export const channelSchema = z.object({
  name: z.string().trim().min(1).max(50),
  type: z.enum(["dine_in", "takeaway", "delivery"]),
  gpRate: rateBp,
  priceMarkup: z.number().int().min(0).max(20000).default(0),
  priceRound: z.number().int().min(0).max(10000).default(0),
  sort: z.number().int().default(0),
  active: z.boolean().default(true),
});

export const channelPricesSchema = z.object({
  prices: z.array(z.object({ productId: z.string(), price: money })).max(2000),
});

export const createOrderSchema = z.object({
  channelId: z.string(),
  tableId: z.string().nullable().default(null),
  customerName: z.string().max(100).nullable().default(null),
  externalRef: z.string().max(100).nullable().default(null),
});

export const addItemSchema = z.object({
  productId: z.string(),
  variantId: z.string().nullable().default(null),
  modifierIds: z.array(z.string()).default([]),
  qty: z.number().int().min(1).max(999),
  note: z.string().max(200).nullable().default(null),
});

export const refundSchema = z.object({
  items: z.array(z.object({ itemId: z.string(), qty: z.number().int().min(1).max(10000) })).min(1).max(200),
  reason: z.string().trim().min(1).max(200),
  method: z.enum(["cash", "transfer"]),
  // put the ingredients of fully returned items back into stock (unopened goods, not eaten food)
  restock: z.boolean().default(false),
});

export const payOrderSchema = z.object({
  method: z.enum(["cash", "promptpay", "delivery"]),
  received: money.optional(),
  ref: z.string().max(100).optional(),
  // bank reference of a slip checked with /slip/verify (a slip pays one bill only)
  slipRef: z.string().max(64).optional(),
});

// ───────────── Stock ─────────────

const qty = z.number().finite().min(0).max(1e9);

export const ingredientSchema = z.object({
  name: z.string().trim().min(1).max(100),
  unit: z.string().trim().min(1).max(20),
  purchaseUnit: z.string().trim().max(20).nullable().default(null),
  purchaseFactor: z.number().finite().positive().max(1e6).default(1),
  minLevel: qty.default(0),
  active: z.boolean().default(true),
});

export const supplierSchema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: z.string().max(50).nullable().default(null),
  note: z.string().max(500).nullable().default(null),
  active: z.boolean().default(true),
});

export const recipeSchema = z.object({
  lines: z
    .array(
      z.object({
        variantId: z.string().nullable().default(null),
        modifierId: z.string().nullable().default(null),
        ingredientId: z.string(),
        qty: z.number().finite().positive().max(1e6),
      }),
    )
    .max(200),
});

export const receiptSchema = z.object({
  supplierId: z.string().nullable().default(null),
  docNo: z.string().max(50).nullable().default(null),
  note: z.string().max(500).nullable().default(null),
  items: z
    .array(
      z
        .object({
          ingredientId: z.string(),
          // purchase units
          qty: z.number().finite().positive().max(1e6),
          // either the line total as printed on the supplier's bill, or satang per purchase unit
          lineTotal: money.optional(),
          unitPrice: money.optional(),
        })
        .refine((i) => i.lineTotal !== undefined || i.unitPrice !== undefined, "ต้องระบุราคา"),
    )
    .min(1)
    .max(200),
});

export const adjustmentSchema = z.object({
  type: z.enum(["adjust", "waste"]),
  note: z.string().max(500).nullable().default(null),
  items: z
    .array(z.object({ ingredientId: z.string(), qty: z.number().finite().min(-1e9).max(1e9).refine((n) => n !== 0) }))
    .min(1)
    .max(200),
});

export const countSchema = z.object({
  note: z.string().max(500).nullable().default(null),
  items: z.array(z.object({ ingredientId: z.string(), counted: qty })).min(1).max(1000),
});

// ───────────── Import (CSV / Excel) ─────────────

export const menuImportSchema = z.object({
  rows: z
    .array(
      z.object({
        category: z.string().trim().max(100).nullable().default(null),
        name: z.string().trim().min(1).max(200),
        nameEn: z.string().trim().max(200).nullable().default(null),
        price: money,
        sku: z.string().trim().max(50).nullable().default(null),
        station: z.enum(["kitchen", "bar"]).nullable().default(null),
      }),
    )
    .min(1)
    .max(2000),
});

export const ingredientImportSchema = z.object({
  rows: z.array(ingredientSchema.omit({ active: true })).min(1).max(2000),
});

// ───────────── Branches ─────────────

export const branchSchema = z.object({
  name: z.string().trim().min(1).max(100),
  address: z.string().max(500).nullable().default(null),
  phone: z.string().max(50).nullable().default(null),
  taxBranchCode: z.string().regex(/^\d{5}$/, "รหัสสาขา 5 หลัก").nullable().default(null),
  active: z.boolean().default(true),
});

// ───────────── Tax invoice / promotions ─────────────

export const taxIdSchema = z
  .string()
  .transform((s) => s.replace(/\D/g, ""))
  .pipe(z.string().regex(/^\d{13}$/, "เลขประจำตัวผู้เสียภาษี 13 หลัก"));

export const taxInvoiceSchema = z.object({
  buyerName: z.string().trim().min(1).max(200),
  buyerTaxId: taxIdSchema,
  buyerBranch: z.string().regex(/^\d{5}$/, "รหัสสาขา 5 หลัก").default("00000"),
  buyerAddress: z.string().trim().min(1).max(500),
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const promotionSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    type: z.enum(["bill_percent", "bill_amount", "item_percent", "buy_x_get_y"]),
    value: z.number().int().min(0).max(100_000_000),
    buyQty: z.number().int().min(1).max(50).default(1),
    getQty: z.number().int().min(1).max(50).default(1),
    productIds: z.array(z.string()).max(500).default([]),
    categoryIds: z.array(z.string()).max(100).default([]),
    minSubtotal: money.default(0),
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/, "โค้ด A-Z 0-9 3-30 ตัว").nullable().default(null),
    days: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    startTime: hhmm.nullable().default(null),
    endTime: hhmm.nullable().default(null),
    startsAt: z.number().int().nullable().default(null),
    endsAt: z.number().int().nullable().default(null),
    maxUses: z.number().int().min(1).max(1_000_000).nullable().default(null),
    sort: z.number().int().default(0),
    active: z.boolean().default(true),
  })
  .refine((p) => p.type === "bill_amount" || p.type === "buy_x_get_y" || (p.value > 0 && p.value <= 10000), "เปอร์เซ็นต์ต้องอยู่ระหว่าง 0-100")
  .refine((p) => p.type !== "bill_amount" || p.value > 0, "ต้องมากกว่า 0")
  .refine((p) => !p.startTime === !p.endTime, "ต้องใส่ทั้งเวลาเริ่มและเวลาสิ้นสุด");

export const transferSchema = z.object({
  toBranchId: z.string(),
  note: z.string().max(500).nullable().default(null),
  items: z.array(z.object({ ingredientId: z.string(), qty: z.number().finite().positive().max(1e9) })).min(1).max(200),
});

// ───────────── Members ─────────────

export const phoneSchema = z
  .string()
  .transform((s) => s.replace(/\D/g, ""))
  .pipe(z.string().regex(/^0\d{8,9}$/, "เบอร์โทรไม่ถูกต้อง"));

export const birthdaySchema = z
  .string()
  .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "วันเกิดไม่ถูกต้อง")
  .nullable()
  .default(null);

export const customerSchema = z.object({
  phone: phoneSchema,
  name: z.string().trim().max(100).nullable().default(null),
  note: z.string().max(500).nullable().default(null),
  birthday: birthdaySchema,
});

// ───────────── Accounting ─────────────

export const EXPENSE_CATEGORIES = ["ค่าเช่า", "เงินเดือน / ค่าแรง", "ค่าน้ำ", "ค่าไฟ", "ค่าแก๊ส", "ซื้อของสด / ของใช้", "บรรจุภัณฑ์", "การตลาด", "ซ่อมบำรุง", "อื่นๆ"];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const expenseSchema = z.object({
  category: z.string().trim().min(1).max(50),
  amount: money.refine((n) => n > 0, "ต้องมากกว่า 0"),
  date: isoDate,
  note: z.string().max(500).nullable().default(null),
  paidFromDrawer: z.boolean().default(false),
});

export const rangeSchema = z.object({ from: isoDate, to: isoDate });

// ───────────── Platform / billing ─────────────

export const RENEW_MONTHS = [1, 3, 6, 12] as const;

export const planSchema = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,30}$/),
  name: z.string().trim().min(1).max(50),
  priceMonthly: money,
  maxBranches: z.number().int().min(1).max(1000),
  maxUsers: z.number().int().min(1).max(10000),
  maxProducts: z.number().int().min(1).max(100000),
  features: z.array(z.enum(FEATURES)).max(20).default([]),
  active: z.boolean(),
});

export const extendSchema = z.object({
  planId: z.string(),
  months: z.number().int().min(1).max(36),
  amount: money,
  note: z.string().max(500).nullable().default(null),
});

export const tenantStatusSchema = z.object({ status: z.enum(["trial", "active", "suspended"]) });

export const reviewSchema = z.object({ note: z.string().max(500).nullable().default(null) });

export const platformPaymentSchema = z.object({
  promptpayId: z.string().max(20).nullable(),
  bankName: z.string().max(100).nullable(),
  accountName: z.string().max(100).nullable(),
  accountNo: z.string().max(50).nullable(),
  contact: z.string().max(200).nullable(),
  note: z.string().max(1000).nullable(),
});
export type PlatformPayment = z.infer<typeof platformPaymentSchema>;

export const openShiftSchema = z.object({ openingCash: money });
export const closeShiftSchema = z.object({ closingCash: money, note: z.string().max(500).optional() });

/** Price of a renewal: paying a whole year up front costs 10 months (2 months free). */
export const renewalAmount = (priceMonthly: number, months: number) => priceMonthly * (months === 12 ? 10 : months);

// ───────────── Food courts (areas) ─────────────

const areaSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/, "ใช้ a-z, 0-9, - ความยาว 3-32 ตัว");

export const areaCreateSchema = z.object({ name: z.string().trim().min(1).max(100), slug: areaSlug });

export const areaSignupSchema = areaCreateSchema.extend({
  ownerName: z.string().trim().min(1).max(100),
  email: z.email().trim().toLowerCase(),
  password: z.string().min(8).max(200),
});

export const areaUpdateSchema = z.object({ name: z.string().trim().min(1).max(100).optional(), active: z.boolean().optional() });

// a shop's slug, or its full link (…/s/{slug}/…) pasted as is
export const areaInviteSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .max(300)
    .transform((s) => /\/s\/([a-z0-9-]+)/.exec(s)?.[1] ?? s.replace(/\/+$/, ""))
    .pipe(z.string().min(1).max(40)),
});

export const areaTablesSchema = z.object({ names: z.array(z.string().trim().min(1).max(40)).min(1).max(100) });

export const areaTableUpdateSchema = z.object({ name: z.string().trim().min(1).max(40).optional(), active: z.boolean().optional(), regenerate: z.boolean().optional() });

export const areaOrderSchema = z.object({
  items: z
    .array(
      z.object({
        shopId: z.string().min(1),
        productId: z.string(),
        variantId: z.string().nullable().default(null),
        modifierIds: z.array(z.string()).max(30).default([]),
        qty: z.number().int().min(1).max(50),
        note: z.string().max(200).nullable().default(null),
      }),
    )
    .min(1)
    .max(40),
});

export const areaAcceptSchema = z.object({ branchId: z.string().min(1) });
