export type Role = "owner" | "manager" | "cashier" | "kitchen" | "superadmin";

export const PERMISSIONS = [
  "pos",
  "kds",
  "order.void",
  "order.discount",
  "shift.manage",
  "menu.manage",
  "tables.manage",
  "reports.view",
  "settings.manage",
  "users.manage",
  "stock.manage",
  "billing.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const OWNER_ONLY: readonly Permission[] = ["users.manage", "settings.manage", "billing.manage"];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  superadmin: PERMISSIONS,
  manager: PERMISSIONS.filter((p) => !OWNER_ONLY.includes(p)),
  cashier: ["pos", "kds", "shift.manage"],
  kitchen: ["kds"],
};

export const can = (role: Role, perm: Permission) => ROLE_PERMISSIONS[role].includes(perm);

export const ROLE_LABELS: Record<Role, string> = {
  owner: "เจ้าของร้าน",
  manager: "ผู้จัดการ",
  cashier: "แคชเชียร์",
  kitchen: "ครัว",
  superadmin: "ผู้ดูแลระบบ",
};
