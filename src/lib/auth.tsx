import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import type { Permission } from "../../shared/permissions";
import { api } from "./api";
import { TENANT_SLUG } from "./tenant";
import type { Me, PublicTenant } from "./types";
import { t } from "./i18n";

export function useTenant() {
  return useQuery({
    queryKey: ["public-tenant"],
    queryFn: () =>
      TENANT_SLUG ? api.get<{ tenant: PublicTenant | null }>("/public/tenant").then((r) => r.tenant) : Promise.resolve(null),
    staleTime: 5 * 60_000,
  });
}

/** `fresh`: always ask the server on mount (the login page must not trust a cached user). */
export function useMe({ fresh = false } = {}) {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api.get<{ user: Me | null }>("/auth/me").then((r) => r.user),
    staleTime: 60_000,
    ...(fresh ? { refetchOnMount: "always" as const } : {}),
  });
}

export function useCan() {
  const { data: me } = useMe();
  return (perm: Permission) => !!me?.permissions.includes(perm);
}

export function RequireAuth({ perm, children }: { perm?: Permission; children: ReactNode }) {
  const { data: me, isLoading } = useMe();
  const location = useLocation();
  if (isLoading) return <FullPageSpinner />;
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (perm && !me.permissions.includes(perm)) {
    return <div className="p-10 text-center text-muted">{t("คุณไม่มีสิทธิ์ใช้งานหน้านี้")}</div>;
  }
  return <>{children}</>;
}

export function FullPageSpinner() {
  return (
    <div className="flex h-full items-center justify-center text-muted" role="status">
      {t("กำลังโหลด…")}
    </div>
  );
}
