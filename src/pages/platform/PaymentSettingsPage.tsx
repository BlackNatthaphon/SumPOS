import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isValidPromptPayId } from "../../../shared/promptpay";
import { api } from "../../lib/api";
import type { PlatformPayment } from "../../lib/types";
import { Button, Card, ErrorText, Field, Input, PageHeader } from "../../components/ui";
import { t } from "../../lib/i18n";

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
    </>
  );
}
