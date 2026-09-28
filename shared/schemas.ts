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
});
export type SettingsInput = z.infer<typeof settingsSchema>;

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
    .array(z.object({ name: z.string().trim().min(1).max(50), priceDelta: z.number().int() }))
    .default([]),
  modifierGroupIds: z.array(z.string()).default([]),
});

export const modifierGroupSchema = z.object({
  name: z.string().trim().min(1).max(100),
  minSelect: z.number().int().min(0).max(20),
  maxSelect: z.number().int().min(1).max(20),
  sort: z.number().int().default(0),
  modifiers: z
    .array(z.object({ name: z.string().trim().min(1).max(100), priceDelta: z.number().int() }))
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

export const openShiftSchema = z.object({ openingCash: money });
export const closeShiftSchema = z.object({ closingCash: money, note: z.string().max(500).optional() });
