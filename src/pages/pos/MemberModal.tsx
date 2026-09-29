import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { t } from "../../lib/i18n";
import { baht } from "../../lib/format";
import type { Customer, Order, Settings } from "../../lib/types";
import { Button, ErrorText, Field, Input, Modal } from "../../components/ui";

const digits = (s: string) => s.replace(/\D/g, "");

/** Attach a member to the bill by phone (creating them if new) and optionally redeem points. */
export function MemberModal({ order, settings, onClose, onDone }: { order: Order; settings: Settings; onClose: () => void; onDone: () => void }) {
  const [phone, setPhone] = useState(order.customer?.phone ?? "");
  const [name, setName] = useState("");
  const [points, setPoints] = useState(String(order.pointsRedeemed || ""));
  const valid = /^0\d{8,9}$/.test(digits(phone));

  const lookup = useQuery({
    queryKey: ["customer-lookup", digits(phone)],
    queryFn: () => api.get<{ customer: Customer | null }>(`/customers/lookup?phone=${digits(phone)}`).then((r) => r.customer),
    enabled: valid && !order.customer,
  });
  useEffect(() => {
    if (lookup.data?.name) setName(lookup.data.name);
  }, [lookup.data]);

  const attach = useMutation({
    mutationFn: () => api.post(`/orders/${order.id}/customer`, { phone: digits(phone), name: name.trim() || null }),
    onSuccess: onDone,
  });
  const detach = useMutation({ mutationFn: () => api.del(`/orders/${order.id}/customer`), onSuccess: onDone });
  const redeem = useMutation({
    mutationFn: () => api.post(`/orders/${order.id}/redeem`, { points: Number(points || 0) }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });

  const member = order.customer;
  const room = Math.max(0, order.subtotal - order.discount);
  const maxRedeem = member ? Math.min(member.points, Math.floor(room / settings.loyaltyPointValue)) : 0;

  return (
    <Modal open onClose={onClose} title={t("สมาชิก")}>
      {!member ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            attach.mutate();
          }}
        >
          <Field label={t("เบอร์โทรลูกค้า")}>
            <Input type="tel" inputMode="tel" autoFocus required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08x-xxx-xxxx" />
          </Field>
          {valid && !lookup.isLoading && (
            <p className="text-sm">
              {lookup.data ? t("สมาชิกเดิม · {0} แต้ม", lookup.data.points) : t("ยังไม่เป็นสมาชิก — จะสมัครให้อัตโนมัติ")}
            </p>
          )}
          <Field label={t("ชื่อ (ไม่บังคับ)")}>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          </Field>
          <ErrorText error={attach.error} />
          <Button type="submit" className="w-full" disabled={!valid} loading={attach.isPending}>
            {t("ผูกกับบิลนี้")}
          </Button>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="rounded-lg bg-surface-2 p-3">
            <div className="font-semibold">{member.name ?? member.phone}</div>
            <div className="text-sm text-muted">
              {member.phone} · {t("{0} แต้ม", member.points)}
            </div>
          </div>
          {settings.loyaltyEnabled && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                redeem.mutate();
              }}
            >
              <Field label={t("ใช้แต้มเป็นส่วนลด (1 แต้ม = {0})", baht(settings.loyaltyPointValue))} hint={t("ใช้ได้สูงสุด {0} แต้มในบิลนี้", maxRedeem)}>
                <Input type="number" min={0} max={maxRedeem} value={points} onChange={(e) => setPoints(e.target.value)} />
              </Field>
              <p className="text-sm text-muted">{t("ส่วนลด {0}", baht(Math.min(Number(points || 0), maxRedeem) * settings.loyaltyPointValue))}</p>
              <ErrorText error={redeem.error} />
              <Button type="submit" className="w-full" loading={redeem.isPending} disabled={Number(points || 0) > maxRedeem}>
                {t("ใช้แต้ม")}
              </Button>
            </form>
          )}
          <Button variant="ghost" className="w-full text-danger" loading={detach.isPending} onClick={() => detach.mutate()}>
            {t("เอาสมาชิกออกจากบิล")}
          </Button>
        </div>
      )}
    </Modal>
  );
}
