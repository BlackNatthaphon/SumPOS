import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { LOCALE, t } from "../../lib/i18n";
import { useCan } from "../../lib/auth";
import { useSettings } from "../../lib/queries";
import { baht, fmtDateTime } from "../../lib/format";
import { csvBaht, downloadCsv } from "../../lib/csv";
import type { Customer } from "../../lib/types";
import { Button, Empty, ErrorText, Field, Input, Modal, PageHeader, Select } from "../../components/ui";
import { LineJoinCard } from "../../components/LineJoinQr";
import { confirmThen } from "../../components/Dialogs";

export function CustomersPage() {
  const [q, setQ] = useState("");
  const { data: settings } = useSettings();
  const { data } = useQuery({
    queryKey: ["customers", q],
    queryFn: () => api.get<{ customers: Customer[] }>(`/customers?q=${encodeURIComponent(q)}`).then((r) => r.customers),
    placeholderData: (p) => p,
  });
  const [edit, setEdit] = useState<Customer | null>(null);

  return (
    <>
      <PageHeader title={t("สมาชิก")} />
      {settings && !settings.loyaltyEnabled && <p className="mb-4 rounded-lg bg-warn/15 p-3 text-sm">{t("ระบบสะสมแต้มยังปิดอยู่ — เปิดได้ที่ “ตั้งค่าร้าน”")}</p>}
      {settings && <LineJoinCard settings={settings} />}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Input className="max-w-xs" placeholder={t("ค้นหาเบอร์โทร / ชื่อ")} value={q} onChange={(e) => setQ(e.target.value)} />
        {!!data?.length && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              downloadCsv(
                "members.csv",
                [t("เบอร์โทร"), t("ชื่อ"), t("แต้ม"), t("จำนวนครั้ง"), t("ยอดใช้จ่ายรวม")],
                data.map((c) => [c.phone, c.name, c.points, c.visits, csvBaht(c.totalSpent)]),
              )
            }
          >
            {t("ส่งออก CSV")}
          </Button>
        )}
      </div>
      {!data?.length ? (
        <Empty>{t("ยังไม่มีสมาชิก — ผูกเบอร์ลูกค้าได้จากหน้าบิลตอนขาย")}</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-muted">
              <tr>
                <th className="p-3">{t("สมาชิก")}</th>
                <th className="p-3 text-right">{t("แต้ม")}</th>
                <th className="p-3 text-right">{t("จำนวนครั้ง")}</th>
                <th className="p-3 text-right">{t("ยอดใช้จ่ายรวม")}</th>
                <th className="p-3">{t("มาล่าสุด")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.map((c) => (
                <tr key={c.id} onClick={() => setEdit(c)} className="cursor-pointer hover:bg-surface-2">
                  <td className="p-3">
                    <div className="font-medium">
                      {c.name ?? "—"} {c.lineUserId && <span className="ml-1 rounded bg-[#06c755] px-1.5 py-0.5 text-[10px] font-semibold text-white">LINE</span>}
                    </div>
                    <div className="text-xs text-muted">{c.phone}</div>
                  </td>
                  <td className="p-3 text-right tabular-nums">
                    {c.points.toLocaleString()}
                    {settings?.stampEnabled && (
                      <div className="text-xs text-muted">
                        {t("ดวง {0}/{1}", c.stamps, settings.stampGoal)}
                        {c.stampRewards > 0 && ` · 🎁${c.stampRewards}`}
                      </div>
                    )}
                  </td>
                  <td className="p-3 text-right tabular-nums">{c.visits}</td>
                  <td className="p-3 text-right tabular-nums">{baht(c.totalSpent)}</td>
                  <td className="p-3 text-muted">{c.lastVisitAt ? fmtDateTime(c.lastVisitAt) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <CustomerForm customer={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function CustomerForm({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const [f, setF] = useState({
    phone: customer.phone,
    name: customer.name ?? "",
    note: customer.note ?? "",
    // "MM-DD" stored; edited as day / month
    bdDay: customer.birthday ? String(Number(customer.birthday.slice(3))) : "",
    bdMonth: customer.birthday ? String(Number(customer.birthday.slice(0, 2))) : "",
  });
  const birthday = f.bdDay && f.bdMonth ? `${f.bdMonth.padStart(2, "0")}-${f.bdDay.padStart(2, "0")}` : null;
  const [delta, setDelta] = useState("");
  const done = () => {
    qc.invalidateQueries({ queryKey: ["customers"] });
    onClose();
  };
  const save = useMutation({
    mutationFn: () => api.put(`/customers/${customer.id}`, { phone: f.phone, name: f.name.trim() || null, note: f.note.trim() || null, birthday }),
    onSuccess: done,
  });
  const adjust = useMutation({ mutationFn: () => api.post(`/customers/${customer.id}/points`, { delta: Number(delta) }), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.del(`/customers/${customer.id}`), onSuccess: done });
  return (
    <Modal open onClose={onClose} title={customer.name ?? customer.phone}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label={t("เบอร์โทร")}>
          <Input required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label={t("ชื่อ")}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t("หมายเหตุ")}>
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={t("เช่น แพ้ถั่ว")} />
        </Field>
        <Field label={t("วันเกิด (วัน / เดือน)")}>
          <div className="flex gap-2">
            <Input type="number" min={1} max={31} placeholder={t("วัน")} value={f.bdDay} onChange={(e) => setF({ ...f, bdDay: e.target.value })} />
            <Select value={f.bdMonth} onChange={(e) => setF({ ...f, bdMonth: e.target.value })}>
              <option value="">{t("— เดือน —")}</option>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {new Intl.DateTimeFormat(LOCALE, { month: "long", timeZone: "UTC" }).format(Date.UTC(2000, i, 1))}
                </option>
              ))}
            </Select>
          </div>
        </Field>
        <ErrorText error={save.error} />
        <Button type="submit" className="w-full" loading={save.isPending}>
          {t("บันทึก")}
        </Button>
      </form>
      {can("order.discount") && (
        <div className="mt-5 space-y-2 border-t border-line pt-4">
          <Field label={t("ปรับแต้ม (+/−) · ตอนนี้ {0} แต้ม", customer.points)}>
            <Input type="number" value={delta} onChange={(e) => setDelta(e.target.value)} />
          </Field>
          <ErrorText error={adjust.error} />
          <Button variant="secondary" className="w-full" disabled={!Number(delta)} loading={adjust.isPending} onClick={() => adjust.mutate()}>
            {t("ปรับแต้ม")}
          </Button>
          <ErrorText error={remove.error} />
          <Button
            variant="ghost"
            className="w-full text-danger"
            loading={remove.isPending}
            onClick={() => confirmThen(t("ลบสมาชิกนี้และข้อมูลส่วนตัวถาวร? (บิลเก่ายังอยู่แต่ไม่ผูกกับสมาชิก)"), () => remove.mutate(), { danger: true })}
          >
            {t("ลบสมาชิก (ตามคำขอ PDPA)")}
          </Button>
        </div>
      )}
    </Modal>
  );
}
