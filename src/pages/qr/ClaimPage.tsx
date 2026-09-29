import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { api } from "../../lib/api";
import { baht, fmtDateTime } from "../../lib/format";
import { Button, Card, ErrorText, Field, Input } from "../../components/ui";
import { LangSwitch } from "../../components/LangSwitch";
import { t } from "../../lib/i18n";

type Status = "open" | "claimed" | "expired" | "void" | "not_found" | "disabled";

interface ClaimInfo {
  shop: { name: string; logoUrl: string | null };
  status: Status;
  bill: { receiptNo: string | null; total: number; paidAt: number | null; expiresAt: number } | null;
  points: number;
  lineUrl: string | null;
}

const CLOSED: Record<Exclude<Status, "open">, string> = {
  claimed: t("บิลนี้รับแต้มไปแล้ว"),
  expired: t("หมดเวลารับแต้มแล้ว (ภายใน 3 วันหลังชำระ)"),
  void: t("บิลนี้ถูกยกเลิก"),
  not_found: t("ไม่พบบิลนี้"),
  disabled: t("ร้านปิดระบบสะสมแต้ม"),
};

/** Behind the receipt QR: collect this bill's points via LINE or by phone number, once. */
export function ClaimPage() {
  const { token = "" } = useParams();
  const [phone, setPhone] = useState("");
  const { data, isLoading, error } = useQuery({ queryKey: ["claim", token], queryFn: () => api.get<ClaimInfo>(`/claim/${token}`) });
  const claim = useMutation({ mutationFn: () => api.post<{ earned: number }>(`/claim/${token}`, { phone }) });

  if (isLoading) return <div className="p-10 text-center text-muted">{t("กำลังโหลด…")}</div>;
  if (error || !data) return <div className="p-10 text-center">{error?.message ?? t("ไม่พบบิลนี้")}</div>;

  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col gap-4 p-4">
      <header className="flex items-center gap-3">
        {data.shop.logoUrl && <img src={data.shop.logoUrl} alt="" className="h-12 w-12 rounded-lg object-contain" />}
        <div className="min-w-0 flex-1 truncate text-lg font-semibold">{data.shop.name}</div>
        <LangSwitch />
      </header>

      <Card className="space-y-4 p-6 text-center">
        {claim.data ? (
          <>
            <div className="text-5xl">🎉</div>
            <div className="text-2xl font-bold">{t("ได้รับ +{0} แต้ม", claim.data.earned)}</div>
            <p className="text-muted">{t("แต้มถูกเก็บไว้ที่เบอร์ {0} แล้ว — แจ้งเบอร์นี้ครั้งหน้าเพื่อสะสมต่อหรือใช้แต้ม", phone)}</p>
            {data.lineUrl && <p className="text-sm text-muted">{t("เพิ่มร้านเป็นเพื่อนใน LINE เพื่อเช็คแต้มได้ทุกเมื่อ")}</p>}
          </>
        ) : data.status !== "open" ? (
          <>
            <div className="text-4xl">🧾</div>
            <p className="text-lg">{CLOSED[data.status]}</p>
          </>
        ) : (
          <>
            <div>
              <div className="text-sm text-muted">{t("บิล {0} · {1}", data.bill?.receiptNo ?? "-", data.bill?.paidAt ? fmtDateTime(data.bill.paidAt) : "")}</div>
              <div className="text-sm text-muted">{t("ยอด {0}", baht(data.bill?.total ?? 0))}</div>
              <div className="mt-2 text-3xl font-bold text-brand">{t("รับ {0} แต้ม", data.points)}</div>
            </div>
            {data.lineUrl && (
              <>
                <a href={data.lineUrl} className="flex h-12 w-full items-center justify-center rounded-lg bg-[#06c755] font-semibold text-white">
                  {t("รับแต้มผ่าน LINE")}
                </a>
                <p className="text-xs text-muted">{t("เปิดแชท LINE ของร้านพร้อมข้อความ กดส่งได้เลย — ครั้งแรกระบบจะขอเบอร์โทรเพื่อสมัครสมาชิก")}</p>
                <div className="flex items-center gap-3 text-xs text-muted">
                  <span className="h-px flex-1 bg-line" />
                  {t("หรือ")}
                  <span className="h-px flex-1 bg-line" />
                </div>
              </>
            )}
            <form
              className="space-y-3 text-left"
              onSubmit={(e) => {
                e.preventDefault();
                claim.mutate();
              }}
            >
              <Field label={t("เบอร์โทรศัพท์")} hint={t("ยังไม่เป็นสมาชิกก็ได้ — ระบบสมัครให้อัตโนมัติ")}>
                <Input required inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08x-xxx-xxxx" className="h-12 text-lg" />
              </Field>
              <ErrorText error={claim.error} />
              <Button type="submit" size="lg" className="w-full" loading={claim.isPending}>
                {t("รับแต้ม")}
              </Button>
            </form>
            {data.bill && <p className="text-xs text-muted">{t("รับได้ครั้งเดียว ภายใน {0}", fmtDateTime(data.bill.expiresAt))}</p>}
          </>
        )}
      </Card>
    </div>
  );
}
