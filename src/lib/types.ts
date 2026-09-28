// Shapes returned by the API (kept in one place for the UI).
import type { Permission, Role } from "../../shared/permissions";

export type ChannelType = "dine_in" | "takeaway" | "delivery";
export type KitchenStatus = "new" | "sent" | "preparing" | "ready" | "served" | "void";

export interface Me {
  id: string;
  name: string;
  email: string;
  role: Role;
  branchId: string | null;
  impersonating: boolean;
  permissions: Permission[];
}

export interface PublicTenant {
  slug: string;
  shopName: string;
  logoUrl: string | null;
  primaryColor: string;
  themeMode: "light" | "dark" | "system";
  language: "th" | "en";
  status: "trial" | "active" | "suspended";
  paidUntil: number;
}

export interface Settings {
  shopName: string;
  logoUrl: string | null;
  primaryColor: string;
  themeMode: "light" | "dark" | "system";
  language: "th" | "en";
  address: string | null;
  phone: string | null;
  taxId: string | null;
  receiptHeader: string | null;
  receiptFooter: string | null;
  vatMode: "none" | "included" | "excluded";
  vatRate: number;
  serviceChargeRate: number;
  promptpayId: string | null;
  stockDeductOn: "send" | "pay";
}

export interface Category {
  id: string;
  name: string;
  station: "kitchen" | "bar";
  sort: number;
  active: boolean;
}

export interface Variant {
  id: string;
  name: string;
  priceDelta: number;
}

export interface Modifier {
  id: string;
  groupId: string;
  name: string;
  priceDelta: number;
  active: boolean;
}

export interface ModifierGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  sort: number;
  modifiers: Modifier[];
}

export interface Product {
  id: string;
  categoryId: string | null;
  name: string;
  sku: string | null;
  price: number;
  imageUrl: string | null;
  sort: number;
  active: boolean;
  variants: Variant[];
  modifierGroupIds: string[];
}

export interface Menu {
  categories: Category[];
  products: Product[];
  modifierGroups: ModifierGroup[];
}

export interface Zone {
  id: string;
  name: string;
  sort: number;
}

export interface DiningTable {
  id: string;
  zoneId: string | null;
  name: string;
  seats: number;
  sort: number;
  active: boolean;
  openOrder: { id: string; orderNo: string; total: number; createdAt: number } | null;
}

export interface Channel {
  id: string;
  name: string;
  type: ChannelType;
  gpRate: number;
  sort: number;
  active: boolean;
}

export interface OrderItem {
  id: string;
  productId: string;
  name: string;
  variantName: string | null;
  modifiers: { id: string; name: string; priceDelta: number }[];
  unitPrice: number;
  qty: number;
  lineTotal: number;
  note: string | null;
  station: "kitchen" | "bar";
  kitchenStatus: KitchenStatus;
  sentAt: number | null;
}

export interface Payment {
  id: string;
  method: "cash" | "promptpay" | "delivery";
  amount: number;
  received: number | null;
  change: number | null;
  ref: string | null;
  createdAt: number;
}

export interface OrderSummary {
  id: string;
  orderNo: string;
  receiptNo: string | null;
  channelType: ChannelType;
  tableId: string | null;
  status: "open" | "paid" | "void";
  customerName: string | null;
  total: number;
  createdAt: number;
  paidAt: number | null;
}

export interface Order extends OrderSummary {
  channelId: string;
  externalRef: string | null;
  subtotal: number;
  discount: number;
  serviceCharge: number;
  vat: number;
  gpAmount: number;
  voidReason: string | null;
  tableName: string | null;
  channel: Channel | null;
  items: OrderItem[];
  payments: Payment[];
}

export interface KdsItem extends OrderItem {
  orderId: string;
  orderNo: string;
  channelType: ChannelType;
  customerName: string | null;
  tableName: string | null;
  channelName: string | null;
}

export interface ShiftSummary {
  byMethod: { method: string; amount: number; count: number }[];
  counts: { status: string; count: number; total: number; discount: number }[];
  expectedCash: number;
}

export interface Shift {
  id: string;
  openedAt: number;
  openingCash: number;
  closedAt: number | null;
  closingCash: number | null;
  expectedCash: number | null;
  note: string | null;
  summary?: ShiftSummary;
}

export interface StaffUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  active: boolean;
  hasPin: boolean;
  createdAt: number;
}
