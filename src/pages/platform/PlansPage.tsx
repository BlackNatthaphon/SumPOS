import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toSatang } from "../../../shared/money";
import { api } from "../../lib/api";
import { baht } from "../../lib/format";
import type { Plan } from "../../lib/types";
import { Badge, Button, ErrorText, Field, Input, Modal, PageHeader } from "../../components/ui";
import { useAdminPlans } from "./shared";
import { t } from "../../lib/i18n";
import { FEATURE_INFO, FEATURES } from "../../../shared/features";

export function PlansPage() {
  const { data: plans } = useAdminPlans();
  const [edit, setEdit] = useState<Plan | "new" | null>(null);
  return (
    <>
      <PageHeader title={t("แพ็กเกจ")} actions={<Button onClick={() => setEdit("new")}>{t("เพิ่มแพ็กเกจ")}</Button>} />
      <p className="mb-4 text-sm text-muted">{t("แพ็กเกจที่ “เปิดขาย” จะให้ร้านเลือกตอนต่ออายุ แก้ราคาแล้วไม่กระทบรายการที่ชำระไปแล้ว — ติ๊กฟีเจอร์ของแต่ละแพ็กเกจได้ มีผลกับทุกร้านในแพ็กเกจนั้นทันที")}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {plans?.map((p) => (
          <button key={p.id} onClick={() => setEdit(p)} className="rounded-xl border border-line bg-surface p-4 text-left hover:border-brand">
            <div className="flex items-center justify-between">
              <span className="text-lg font-semibold">{p.name}</span>
              {p.active ? <Badge tone="ok">{t("เปิดขาย")}</Badge> : <Badge>{t("ปิดขาย")}</Badge>}
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">
              {baht(p.priceMonthly)}
              <span className="text-sm font-normal text-muted">{t("/เดือน")}</span>
            </div>
            <ul className="mt-3 space-y-0.5 text-sm text-muted">
              <li>{p.maxBranches}{" "}{t("สาขา")}</li>
              <li>{t("พนักงาน")}{" "}{p.maxUsers}{" "}{t("คน")}</li>
              <li>{t("เมนู")}{" "}{p.maxProducts}{" "}{t("รายการ")}</li>
              <li>{t("ใช้อยู่")}{" "}{p.tenantCount ?? 0}{" "}{t("ร้าน")}</li>
            </ul>
            <div className="mt-3 flex flex-wrap gap-1">
              {FEATURES.map((k) => (
                <span key={k} className={p.features.includes(k) ? "rounded-full bg-ok/15 px-2 py-0.5 text-xs text-ok" : "rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted line-through"}>
                  {t(FEATURE_INFO[k].name)}
                </span>
              ))}
            </div>
          </button>
        ))}
      </div>
      {edit && <PlanForm plan={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function PlanForm({ plan, onClose }: { plan: Plan | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    code: plan?.code ?? "",
    name: plan?.name ?? "",
    price: plan ? String(plan.priceMonthly / 100) : "",
    maxBranches: plan?.maxBranches ?? 1,
    maxUsers: plan?.maxUsers ?? 5,
    maxProducts: plan?.maxProducts ?? 200,
    features: plan?.features ?? ([] as string[]),
    active: plan?.active ?? true,
  });
  const m = useMutation({
    mutationFn: () => {
      const body = { code: f.code, name: f.name, priceMonthly: toSatang(Number(f.price || 0)), maxBranches: f.maxBranches, maxUsers: f.maxUsers, maxProducts: f.maxProducts, features: f.features, active: f.active };
      return plan ? api.put(`/admin/plans/${plan.id}`, body) : api.post("/admin/plans", body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "plans"] });
      onClose();
    },
  });
  const num = (k: "maxBranches" | "maxUsers" | "maxProducts") => (e: { target: { value: string } }) => setF({ ...f, [k]: Number(e.target.value) });
  return (
    <Modal open onClose={onClose} title={plan ? t("แก้ไข {0}", plan.name) : t("เพิ่มแพ็กเกจ")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("ชื่อ")}>
            <Input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label={t("รหัส (a-z)")}>
            <Input required pattern="[a-z0-9\-]{2,30}" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })} />
          </Field>
        </div>
        <Field label={t("ราคาต่อเดือน (บาท)")}>
          <Input required type="number" min={0} step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label={t("สาขา")}>
            <Input type="number" min={1} value={f.maxBranches} onChange={num("maxBranches")} />
          </Field>
          <Field label={t("พนักงาน")}>
            <Input type="number" min={1} value={f.maxUsers} onChange={num("maxUsers")} />
          </Field>
          <Field label={t("เมนู")}>
            <Input type="number" min={1} value={f.maxProducts} onChange={num("maxProducts")} />
          </Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">{t("ฟีเจอร์ในแพ็กเกจ (ฟีเจอร์หลัก POS ใช้ได้ทุกแพ็กเกจ)")}</legend>
          {FEATURES.map((k) => (
            <label key={k} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-brand"
                checked={f.features.includes(k)}
                onChange={(e) => setF({ ...f, features: e.target.checked ? [...f.features, k] : f.features.filter((x) => x !== k) })}
              />
              <span>
                <span className="font-medium">{t(FEATURE_INFO[k].name)}</span>
                <span className="block text-xs text-muted">{t(FEATURE_INFO[k].desc)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          {t("เปิดขาย (ร้านเลือกได้ตอนต่ออายุ)")}
        </label>
        <ErrorText error={m.error} />
        <Button type="submit" className="w-full" loading={m.isPending}>
          {t("บันทึก")}
        </Button>
      </form>
    </Modal>
  );
}
