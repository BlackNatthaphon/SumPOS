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
  onPaidPlan?: boolean;
  googleLogin?: boolean;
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
  qrMode: "off" | "auto" | "confirm";
  loyaltyEnabled: boolean;
  loyaltyEarnBaht: number;
  loyaltyPointValue: number;
  hasLineToken: boolean;
  hasLineSecret: boolean;
  lineWebhookUrl: string;
  lineLinkCode: string | null;
  lineAddFriendUrl: string | null;
  lineMemberPush: boolean;
  stampEnabled: boolean;
  stampGoal: number;
  stampProductIds: string[];
  stampCategoryIds: string[];
  stampRewardName: string | null;
  winbackEnabled: boolean;
  winbackDays: number;
  winbackPromotionId: string | null;
  birthdayEnabled: boolean;
  birthdayPromotionId: string | null;
  reviewUrl: string | null;
  siteEnabled: boolean;
  siteAbout: string | null;
  siteHours: string | null;
  siteMapUrl: string | null;
  queueEnabled: boolean;
  aiTipsEnabled: boolean;
  /** platform features turned on by the provider (API keys) */
  features?: { slipVerify: boolean; slipSource?: "shop" | "platform" | null; ai: boolean };
  hasSlipokKey?: boolean;
  plan?: { code: string; name: string; features: string[] };
  stockEnabled: boolean;
  slipokBranchId?: string | null;
  lineWebhookStatus?: import("../components/LineWebhookStatus").WebhookStatus;
  lineTargets: string[];
  lineEvents: string[];
}

export interface Category {
  id: string;
  name: string;
  nameEn?: string | null;
  station: "kitchen" | "bar";
  sort: number;
  active: boolean;
}

export interface Variant {
  id: string;
  name: string;
  nameEn?: string | null;
  priceDelta: number;
}

export interface Modifier {
  id: string;
  groupId: string;
  name: string;
  nameEn?: string | null;
  priceDelta: number;
  active: boolean;
}

export interface ModifierGroup {
  id: string;
  name: string;
  nameEn?: string | null;
  minSelect: number;
  maxSelect: number;
  sort: number;
  modifiers: Modifier[];
}

export interface Product {
  id: string;
  categoryId: string | null;
  name: string;
  nameEn?: string | null;
  sku: string | null;
  price: number;
  imageUrl: string | null;
  description?: string | null;
  recommended?: boolean;
  /** a service: skips the kitchen and stock */
  isService?: boolean;
  soldOut?: boolean;
  /** 1 = sold most in the last 30 days; null/undefined when not a best seller */
  bestSellerRank?: number | null;
  sort: number;
  active: boolean;
  variants: Variant[];
  modifierGroupIds: string[];
}

export interface Menu {
  categories: Category[];
  products: Product[];
  modifierGroups: ModifierGroup[];
  promotions: Promotion[];
}

export type { Promo as Promotion } from "../../shared/promotions";
import type { AppliedPromo, Promo as Promotion } from "../../shared/promotions";

export interface TaxInvoice {
  invoiceNo: string;
  buyerName: string;
  buyerTaxId: string;
  buyerBranch: string;
  buyerAddress: string;
  createdAt: number;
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
  qrToken: string | null;
  openOrder: OpenBill | null;
  /** more than one after a split bill */
  openOrders: OpenBill[];
}

export type OpenBill = { id: string; orderNo: string; total: number; createdAt: number; pendingQr: number };

export interface Channel {
  id: string;
  name: string;
  type: ChannelType;
  gpRate: number;
  /** delivery-app prices: markup (basis points) and round-up step (satang) */
  priceMarkup?: number;
  priceRound?: number;
  /** productId → set price on this channel */
  prices?: Record<string, number>;
  sort: number;
  active: boolean;
}

export interface OrderItem {
  id: string;
  productId: string;
  name: string;
  variantName: string | null;
  nameEn?: string | null;
  variantNameEn?: string | null;
  modifiers: { id: string; name: string; nameEn?: string | null; priceDelta: number }[];
  unitPrice: number;
  qty: number;
  lineTotal: number;
  note: string | null;
  station: "kitchen" | "bar";
  kitchenStatus: KitchenStatus;
  source?: "staff" | "qr";
  sentAt: number | null;
  returnedQty?: number;
  servedBy?: string | null;
}

export interface Refund {
  id: string;
  refundNo: string;
  method: "cash" | "transfer";
  amount: number;
  reason: string;
  items: { itemId: string; name: string; qty: number; amount: number }[];
  restocked: boolean;
  createdBy: string;
  approvedBy: string | null;
  createdAt: number;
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
  channelId: string;
  externalRef: string | null;
  tableId: string | null;
  status: "open" | "paid" | "void";
  customerName: string | null;
  total: number;
  createdAt: number;
  paidAt: number | null;
}

export interface Order extends OrderSummary {
  subtotal: number;
  discount: number;
  serviceCharge: number;
  vat: number;
  gpAmount: number;
  voidReason: string | null;
  loyaltyDiscount?: number;
  pointsRedeemed?: number;
  pointsEarned?: number;
  promoDiscount?: number;
  promotions?: AppliedPromo[];
  couponCode?: string | null;
  /** receipt QR code for claiming points after a bill paid without a member */
  claimToken?: string | null;
  customer?: { id: string; name: string | null; phone: string; points: number; stamps?: number; stampRewards?: number } | null;
  stampRewardsUsed?: number;
  stampDiscount?: number;
  stampsEarned?: number;
  branch?: { name: string; address: string | null; phone: string | null; taxBranchCode: string | null } | null;
  taxInvoice?: TaxInvoice | null;
  tableName: string | null;
  channel: Channel | null;
  items: OrderItem[];
  payments: Payment[];
  refunds?: Refund[];
  staffNames?: Record<string, string>;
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
  drawerExpenses: number;
  refunds?: { cash: number; total: number; count: number };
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

// ───────────── Platform / billing ─────────────

export interface Plan {
  id: string;
  code: string;
  name: string;
  priceMonthly: number;
  maxBranches: number;
  maxUsers: number;
  maxProducts: number;
  features: string[];
  active: boolean;
  tenantCount?: number;
}

export type TenantStatus = "trial" | "active" | "suspended";

export interface Subscription {
  id: string;
  planId: string | null;
  months: number;
  startsAt: number;
  endsAt: number;
  amount: number;
  status: "pending" | "approved" | "rejected";
  note: string | null;
  createdAt: number;
  reviewedAt: number | null;
}

export interface RenewalRequest extends Subscription {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  paidUntil: number;
  hasSlip: boolean;
}

export interface PlatformPayment {
  promptpayId: string | null;
  bankName: string | null;
  accountName: string | null;
  accountNo: string | null;
  contact: string | null;
  note: string | null;
}

export interface Billing {
  status: TenantStatus;
  paidUntil: number;
  plan: Plan | null;
  onPaidPlan: boolean;
  plans: Plan[];
  history: Subscription[];
  payment: PlatformPayment;
  referral?: { url: string; shops: { name: string; rewardedAt: number | null; createdAt: number }[] };
}

export interface AdminTenantRow {
  id: string;
  slug: string;
  name: string;
  status: TenantStatus;
  planId: string | null;
  paidUntil: number;
  createdAt: number;
  ownerEmail: string | null;
  orders30d: number;
  sales30d: number;
  lastOrderAt: number | null;
  hasPending: boolean;
}

export interface AdminTenantDetail {
  id: string;
  slug: string;
  name: string;
  status: TenantStatus;
  planId: string | null;
  paidUntil: number;
  createdAt: number;
  logoUrl: string | null;
  phone: string | null;
  deleteRequestedAt: number | null;
  users: { id: string; name: string; email: string; role: string; active: boolean }[];
  subscriptions: Subscription[];
  usage: { products: number; activeUsers: number; orders30d: number; sales30d: number; lastOrderAt: number | null };
}

export interface AdminStats {
  byStatus: { status: TenantStatus; n: number }[];
  expiringSoon: { id: string; slug: string; name: string; status: TenantStatus; paidUntil: number }[];
  expiredCount: number;
  pendingCount: number;
  revenue30d: number;
  mrr: number;
  payingCount: number;
  revenueByMonth: { month: string; amount: number }[];
  signupsByMonth: { month: string; n: number }[];
  deleteRequests: { id: string; slug: string; name: string; deleteRequestedAt: number }[];
  lastBackup: { key: string; size: number; uploaded: number } | null;
}

export interface BackupFile {
  name: string;
  size: number;
  uploaded: number;
  rows: number;
}

// ───────────── Stock ─────────────

export interface Ingredient {
  id: string;
  name: string;
  unit: string;
  purchaseUnit: string | null;
  purchaseFactor: number;
  minLevel: number;
  /** satang per base unit */
  avgCost: number;
  active: boolean;
  onHand: number;
}

export interface RecipeLineRow {
  id: string;
  productId: string | null;
  variantId: string | null;
  modifierId: string | null;
  ingredientId: string;
  qty: number;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  note: string | null;
  active: boolean;
}

export interface GoodsReceipt {
  id: string;
  docNo: string | null;
  note: string | null;
  total: number;
  createdAt: number;
  supplierName: string | null;
  userName: string | null;
  items: { id: string; ingredientId: string; name: string; unit: string; qty: number; unitPrice: number; lineTotal: number }[];
}

export type MovementType = "sale" | "sale_return" | "receive" | "adjust" | "waste" | "count" | "transfer";

export interface StockMovement {
  id: string;
  ingredientId: string;
  name: string;
  unit: string;
  type: MovementType;
  qty: number;
  unitCost: number;
  refType: string | null;
  refId: string | null;
  note: string | null;
  userName: string | null;
  createdAt: number;
}

// ───────────── Branches / members ─────────────

export interface Branch {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  taxBranchCode: string | null;
  active: boolean;
}

export interface Customer {
  id: string;
  phone: string;
  name: string | null;
  points: number;
  visits: number;
  totalSpent: number;
  note: string | null;
  lastVisitAt: number | null;
  lineUserId: string | null;
  stamps: number;
  stampRewards: number;
  birthday: string | null;
  createdAt: number;
}
