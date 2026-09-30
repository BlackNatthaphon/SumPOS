import type { ReactNode } from "react";
import { Link } from "react-router";
import { FEATURE_INFO, type Feature } from "../../shared/features";
import { useCan } from "./auth";
import { useSettings } from "./queries";
import { Button, Card } from "../components/ui";
import { t } from "./i18n";

/** What the shop's plan includes, and whether stock is switched on. */
export function useFeatures() {
  const { data: s, isLoading } = useSettings();
  const has = (f: Feature) => !!s?.plan?.features.includes(f);
  return { has, stockOn: has("stock") && !!s?.stockEnabled, planName: s?.plan?.name ?? "", loading: isLoading };
}

/** Shown instead of a page (or a section) the plan does not include. */
export function Locked({ feature, compact }: { feature: Feature; compact?: boolean }) {
  const can = useCan();
  const { planName } = useFeatures();
  const info = FEATURE_INFO[feature];
  const body = (
    <>
      <div className="text-4xl">🔒</div>
      <div className="text-lg font-semibold">{t(info.name)}</div>
      <p className="text-sm text-muted">{t(info.desc)}</p>
      <p className="text-sm">{t("แพ็กเกจ {0} ยังไม่มีฟีเจอร์นี้ — ข้อมูลเดิมยังอยู่ครบ อัปเกรดแล้วใช้ต่อได้ทันที", planName)}</p>
      {can("billing.manage") ? (
        <Link to="/admin/billing">
          <Button>{t("ดูแพ็กเกจ / อัปเกรด")}</Button>
        </Link>
      ) : (
        <p className="text-sm text-muted">{t("กรุณาแจ้งเจ้าของร้าน")}</p>
      )}
    </>
  );
  if (compact) return <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-line p-4">{body}</div>;
  return <Card className="mx-auto mt-10 flex max-w-md flex-col items-center gap-3 p-8 text-center">{body}</Card>;
}

/** Route guard: the page if the plan includes the feature, otherwise the upgrade card. */
export function RequireFeature({ feature, children }: { feature: Feature; children: ReactNode }) {
  const { has, loading } = useFeatures();
  if (loading) return null;
  return has(feature) ? <>{children}</> : <Locked feature={feature} />;
}
