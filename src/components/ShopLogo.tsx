import { useTenant } from "../lib/auth";

export function ShopLogo({ size = 36 }: { size?: number }) {
  const { data: tenant } = useTenant();
  if (tenant?.logoUrl) {
    return <img src={tenant.logoUrl} alt={tenant.shopName} width={size} height={size} className="rounded-lg object-contain" style={{ width: size, height: size }} />;
  }
  return (
    <div
      className="flex items-center justify-center rounded-lg bg-brand font-bold text-brand-fg"
      style={{ width: size, height: size, fontSize: size * 0.45 }}
      aria-hidden
    >
      {tenant?.shopName.trim().charAt(0) ?? "P"}
    </div>
  );
}
