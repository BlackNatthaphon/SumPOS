import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import type { Plan, TenantStatus } from "../../lib/types";
import { Badge } from "../../components/ui";
import { t, LOCALE } from "../../lib/i18n";

const DAY = 86_400_000;
export const daysLeft = (paidUntil: number) => Math.ceil((paidUntil - Date.now()) / DAY);

const dateFmt = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeZone: "Asia/Bangkok" });
export const fmtDate = (ts: number) => dateFmt.format(ts);

export function TenantStatusBadge({ status, paidUntil }: { status: TenantStatus; paidUntil: number }) {
  if (status === "suspended") return <Badge tone="danger">{t("ระงับ")}</Badge>;
  const d = daysLeft(paidUntil);
  if (d <= 0) return <Badge tone="danger">{t("หมดอายุ")}</Badge>;
  if (status === "trial") return <Badge tone="warn">{t("ทดลอง ·")}{" "}{d}{" "}{t("วัน")}</Badge>;
  return <Badge tone={d <= 7 ? "warn" : "ok"}>{t("ใช้งาน ·")}{" "}{d}{" "}{t("วัน")}</Badge>;
}

export const useAdminPlans = () =>
  useQuery({ queryKey: ["admin", "plans"], queryFn: () => api.get<{ plans: Plan[] }>("/admin/plans").then((r) => r.plans) });
