import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Navigate } from "react-router";
import { api } from "../../lib/api";
import { FullPageSpinner } from "../../lib/auth";

export interface AdminUser {
  id: string;
  name: string;
  email: string;
}

export function useAdminMe() {
  return useQuery({
    queryKey: ["admin-me"],
    queryFn: () => api.get<{ user: AdminUser | null }>("/admin/auth/me").then((r) => r.user),
    staleTime: 60_000,
  });
}

export function RequireSuperAdmin({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useAdminMe();
  if (isLoading) return <FullPageSpinner />;
  if (!me) return <Navigate to="/platform/login" replace />;
  return <>{children}</>;
}
