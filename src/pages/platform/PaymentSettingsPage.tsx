import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isValidPromptPayId } from "../../../shared/promptpay";
import { api } from "../../lib/api";
import type { PlatformPayment } from "../../lib/types";
import { Button, Card, ErrorText, Field, Input, PageHeader } from "../../components/ui";
import { t } from "../../lib/i18n";
import { LineWebhookStatus, type WebhookStatus } from "../../components/LineWebhookStatus";

const EMPTY: PlatformPayment = { promptpayId: null, bankName: null, accountName: null, accountNo: null, contact: null, note: null };

export function PaymentSettingsPage() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["admin", "payment"],
    queryFn: () => api.get<{ payment: PlatformPayment }>("/admin/settings/payment").then((r) => r.payment),
  });
  const [f, setF] = useState<PlatformPayment>(EMPTY);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (data) setF(data);
  }, [data]);

  const save = useMutation({
    mutationFn: () => {
      const clean = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v?.trim() ? v.trim() : null]));
      return api.put("/admin/settings/payment", clean);
    },
    onSuccess: () => {
      setSaved(true);
      qc.invalidateQueries({ queryKey: ["admin", "payment"] });
    },
  });
  const set = (k: keyof PlatformPayment) => (e: { target: { value: string } }) => {
    setSaved(false);
    setF({ ...f, [k]: e.target.value });
  };
  const ppInvalid = !!f.promptpayId?.trim() && !isValidPromptPayId(f.promptpayId);

  return (
    <>
      <PageHeader title={t("บัญชีรับเงินค่าบริการ")} />
      <p className="mb-4 text-sm text-muted">{t("ข้อมูลนี้จะแสดงในหน้า “ต่ออายุ” ของทุกร้าน พร้อม QR PromptPay ตามยอดแพ็กเกจที่เลือก")}</p>
      <Card className="space-y-4 p-5">
        <Field label="PromptPay ID" hint={ppInvalid ? <span className="text-danger">{t("เบอร์มือถือ 10 หลัก หรือเลข 13 หลัก")}</span> : undefined}>
          <Input inputMode="numeric" value={f.promptpayId ?? ""} onChange={set("promptpayId")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("ธนาคาร")}>
            <Input value={f.bankName ?? ""} onChange={set("bankName")} />
          </Field>
          <Field label={t("ชื่อบัญชี")}>
            <Input value={f.accountName ?? ""} onChange={set("accountName")} />
          </Field>
          <Field label={t("เลขบัญชี")}>
            <Input value={f.accountNo ?? ""} onChange={set("accountNo")} />
          </Field>
        </div>
        <Field label={t("ช่องทางติดต่อ (LINE / โทร)")}>
          <Input value={f.contact ?? ""} onChange={set("contact")} />
        </Field>
        <Field label={t("ข้อความเพิ่มเติม")}>
          <Input value={f.note ?? ""} onChange={set("note")} />
        </Field>
        <div className="flex items-center justify-end gap-3">
          <ErrorText error={save.error} />
          {saved && <span className="text-sm text-ok">{t("บันทึกแล้ว")}</span>}
          <Button loading={save.isPending} disabled={ppInvalid} onClick={() => save.mutate()}>
            {t("บันทึก")}
          </Button>
        </div>
      </Card>
      <PlatformLineSettings />
    </>
  );
}

/** The platform owner's LINE account, notified when a shop submits a payment slip. */
export function PlatformLineSettings() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["admin", "line"],
    queryFn: () => api.get<{ hasToken: boolean; hasSecret: boolean; targets: string[]; webhookUrl: string; webhookStatus: WebhookStatus }>("/admin/settings/line"),
    // picks up recipients as soon as someone messages the bot
    refetchInterval: 10_000,
  });
  const [token, setToken] = useState("");
  const [secret, setSecret] = useState("");
  const save = useMutation({
    mutationFn: () => api.put("/admin/settings/line", { ...(token.trim() ? { token: token.trim() } : {}), ...(secret.trim() ? { secret: secret.trim() } : {}) }),
    onSuccess: () => {
      setToken("");
      setSecret("");
      qc.invalidateQueries({ queryKey: ["admin", "line"] });
    },
  });
  const test = useMutation({ mutationFn: () => api.post<{ sent: number }>("/admin/settings/line/test") });
  if (!data) return null;
  return (
    <Card className="mt-5 space-y-4 p-5">
      <div>
        <h2 className="font-semibold">{t("แจ้งเตือน LINE เมื่อมีสลิปใหม่")}</h2>
        <p className="text-sm text-muted">
          {t("ตั้ง Webhook URL เป็น")} <code className="break-all rounded bg-surface-2 px-1 text-fg">{data.webhookUrl}</code>
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Channel secret" hint={data.hasSecret ? t("ตั้งไว้แล้ว — ใส่ใหม่เพื่อเปลี่ยน") : undefined}>
          <Input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />
        </Field>
        <Field label="Channel access token" hint={data.hasToken ? t("ตั้งไว้แล้ว — ใส่ใหม่เพื่อเปลี่ยน") : undefined}>
          <Input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
        </Field>
      </div>
      <LineWebhookStatus status={data.webhookStatus} recipients={data.targets.length} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ErrorText error={save.error ?? test.error} />
        {test.data && <span className="text-sm text-ok">{t("ส่งแล้ว {0} ราย", test.data.sent)}</span>}
        <Button variant="secondary" loading={test.isPending} disabled={!data.hasToken} onClick={() => test.mutate()}>
          {t("ส่งข้อความทดสอบ")}
        </Button>
        <Button loading={save.isPending} onClick={() => save.mutate()}>
          {t("บันทึก LINE")}
        </Button>
      </div>
    </Card>
  );
}
