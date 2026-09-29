import { z } from "zod";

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
});

export const loginSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(1).max(200),
});

export const pinLoginSchema = z.object({
  userId: z.string().min(1),
  pin: z.string().regex(/^\d{4,6}$/),
});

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
  qrMode: z.enum(["off", "auto", "confirm"]),
  loyaltyEnabled: z.boolean(),
  loyaltyEarnBaht: z.number().int().min(1).max(100000),
  loyaltyPointValue: z.number().int().min(1).max(100000),
});
export type SettingsInput = z.infer<typeof settingsSchema>;

export const LINE_EVENTS = ["shift_close", "low_stock", "void", "qr_order"] as const;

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
  role: z.enum(["owner", "manager", "cashier", "kitchen"]),
  password: z.string().min(8).max(200).optional(),
  pin: z.string().regex(/^\d{4,6}$/).optional(),
  active: z.boolean().default(true),
});

export const categorySchema = z.object({
  name: z.string().trim().min(1).max(100),
  station: z.enum(["kitchen", "bar"]),
  sort: z.number().int().default(0),
  active: z.boolean().default(true),
});

export const productSchema = z.object({
  categoryId: z.string().nullable(),
  name: z.string().trim().min(1).max(200),
  sku: z.string().max(50).nullable().default(null),
  price: money,
  sort: z.number().int().default(0),
  active: z.boolean().default(true),
  variants: z
    .array(z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(50), priceDelta: z.number().int() }))
    .default([]),
  modifierGroupIds: z.array(z.string()).default([]),
});

export const modifierGroupSchema = z.object({
  name: z.string().trim().min(1).max(100),
  minSelect: z.number().int().min(0).max(20),
  maxSelect: z.number().int().min(1).max(20),
  sort: z.number().int().default(0),
  modifiers: z
    .array(z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(100), priceDelta: z.number().int() }))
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
  sort: z.number().int().default(0),
  active: z.boolean().default(true),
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

export const payOrderSchema = z.object({
  method: z.enum(["cash", "promptpay", "delivery"]),
  received: money.optional(),
  ref: z.string().max(100).optional(),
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

// ───────────── Branches ─────────────

export const branchSchema = z.object({
  name: z.string().trim().min(1).max(100),
  address: z.string().max(500).nullable().default(null),
  phone: z.string().max(50).nullable().default(null),
  active: z.boolean().default(true),
});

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

export const customerSchema = z.object({
  phone: phoneSchema,
  name: z.string().trim().max(100).nullable().default(null),
  note: z.string().max(500).nullable().default(null),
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
