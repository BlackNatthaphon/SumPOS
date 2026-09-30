import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { toSatang } from "../../../shared/money";
import { ROLE_LABELS, type Role } from "../../../shared/permissions";
import { api } from "../../lib/api";
import { baht, fmtDateTime } from "../../lib/format";
import type { AdminTenantDetail, Plan, TenantStatus } from "../../lib/types";
import { Badge, Button, Card, ErrorText, Field, Input, Modal, Select } from "../../components/ui";
import { fmtDate, TenantStatusBadge, useAdminPlans } from "./shared";
import { t } from "../../lib/i18n";
import { confirmThen } from "../../components/Dialogs";
import { FEATURE_INFO, type Feature } from "../../../shared/features";

/** PDPA deletion the owner asked for: wipes the shop's data and files for good. */
function PurgeBox({ id, slug, requestedAt }: { id: string; slug: string; requestedAt: number }) {
  const [confirm, setConfirm] = useState("");
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => api.post<{ files: number }>(`/admin/tenants/${id}/purge`, { confirm }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin"] });
      location.assign("/platform/tenants");
    },
  });
  return (
    <Card className="mb-4 space-y-3 border-danger/50 bg-danger/5">
      <div className="font-semibold text-danger">{t("เจ้าของร้านขอลบข้อมูล (PDPA) เมื่อ {0}", fmtDateTime(requestedAt))}</div>
      <p className="text-sm text-muted">{t("ลบร้าน ข้อมูลทุกตาราง และไฟล์ (โลโก้ รูปเมนู สลิป) ถาวร — กู้คืนได้จากไฟล์สำรองภายใน 30 วันเท่านั้น")}</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t("พิมพ์ “{0}” เพื่อยืนยัน", slug)}>
          <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
        </Field>
        <Button variant="danger" disabled={confirm.trim() !== slug} loading={m.isPending} onClick={() => m.mutate()}>
          {t("ลบร้านถาวร")}
        </Button>
      </div>
      <ErrorText error={m.error} />
    </Card>
  );
}

const SUB_STATUS ={ pending: [t("รอตรวจ"), "warn"], approved: [t("อนุมัติ"), "ok"], rejected: [t("ปฏิเสธ"), "danger"] } as const;

export function TenantDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { data: plans } = useAdminPlans();
  const { data: it } = useQuery({
    queryKey: ["admin", "tenant", id],
    queryFn: () => api.get<{ tenant: AdminTenantDetail }>(`/admin/tenants/${id}`).then((r) => r.tenant),
  });
  const [extending, setExtending] = useState(false);

  const refresh = () => qc.invalidateQueries({ queryKey: ["admin"] });
  const setStatus = useMutation({
    mutationFn: (status: TenantStatus) => api.post(`/admin/tenants/${id}/status`, { status }),
    onSuccess: refresh,
  });
  const setPlan = useMutation({
    mutationFn: (planId: string) => api.post(`/admin/tenants/${id}/plan`, { planId }),
    onSuccess: refresh,
  });
  const impersonate = useMutation({
    mutationFn: () => api.post<{ redirect: string }>(`/admin/tenants/${id}/impersonate`),
    onSuccess: (r) => location.assign(r.redirect),
  });

  if (!it) return null;
  const planName = (pid: string | null) => plans?.find((p) => p.id === pid)?.name ?? "—";

  /** Spell out what the shop gains and loses before switching, since it applies instantly. */
  const confirmPlanChange = (planId: string) => {
    const from = plans?.find((p) => p.id === it.planId);
    const to = plans?.find((p) => p.id === planId);
    if (!to || planId === it.planId) return;
    const names = (fs: string[]) => fs.map((f) => t(FEATURE_INFO[f as Feature]?.name ?? f)).join(", ");
    const gained = to.features.filter((f) => !from?.features.includes(f));
    const lost = (from?.features ?? []).filter((f) => !to.features.includes(f));
    const lines = [
      t("{0} → {1} ({2}/เดือน)", from?.name ?? "—", to.name, baht(to.priceMonthly)),
      gained.length ? t("✅ ได้เพิ่ม: {0}", names(gained)) : null,
      lost.length ? t("⛔ จะใช้ไม่ได้: {0}", names(lost)) : null,
      t("มีผลกับร้านทันที วันหมดอายุไม่เปลี่ยน"),
    ];
    confirmThen(lines.filter(Boolean).join("\n"), () => setPlan.mutate(planId), {
      title: t("เปลี่ยนแพ็กเกจร้าน \"{0}\"?", it.name),
      confirmLabel: t("เปลี่ยนแพ็กเกจ"),
      danger: lost.length > 0,
    });
  };

  return (
    <>
      <Link to="/platform/tenants" className="text-sm text-muted hover:text-fg">
        {t("← ร้านค้าทั้งหมด")}
      </Link>
      <div className="mb-5 mt-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {it.logoUrl ? (
            <img src={it.logoUrl} alt="" className="h-12 w-12 rounded-lg border border-line object-contain" />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-surface-2 text-xl font-bold">{it.name.charAt(0)}</div>
          )}
          <div>
            <h1 className="text-2xl font-semibold">{it.name}</h1>
            <a href={`/s/${it.slug}`} target="_blank" rel="noopener" className="text-sm text-muted hover:underline">
              {location.host}/s/{it.slug}
            </a>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={impersonate.isPending} disabled={it.status === "suspended"} onClick={() => impersonate.mutate()}>
            {t("เข้าดูร้าน (ในฐานะเจ้าของ)")}
          </Button>
          <Button onClick={() => setExtending(true)}>{t("ต่ออายุ")}</Button>
        </div>
      </div>
      <ErrorText error={impersonate.error ?? setStatus.error ?? setPlan.error} />
      {it.deleteRequestedAt && <PurgeBox slug={it.slug} id={it.id} requestedAt={it.deleteRequestedAt} />}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="space-y-3">
          <h2 className="font-semibold">{t("สถานะ")}</h2>
          <div className="flex items-center justify-between">
            <TenantStatusBadge status={it.status} paidUntil={it.paidUntil} />
            <span className="text-sm text-muted">{t("ถึง")}{" "}{fmtDate(it.paidUntil)}</span>
          </div>
          <Field label={t("แพ็กเกจ")}>
            <Select value={it.planId ?? ""} onChange={(e) => confirmPlanChange(e.target.value)} disabled={setPlan.isPending}>
              {plans?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({baht(p.priceMonthly)}{t("/เดือน)")}{!p.active && t(" — ปิดขาย")}
                </option>
              ))}
            </Select>
          </Field>
          {it.status === "suspended" ? (
            <Button variant="secondary" className="w-full" loading={setStatus.isPending} onClick={() => setStatus.mutate(it.subscriptions.some((s) => s.status === "approved" && s.months > 0) ? "active" : "trial")}>
              {t("เปิดใช้งานร้านอีกครั้ง")}
            </Button>
          ) : (
            <Button
              variant="danger"
              className="w-full"
              loading={setStatus.isPending}
              onClick={() => confirmThen(t("ระงับร้าน \"{0}\"? ทุกคนในร้านจะถูกออกจากระบบทันที", it.name), () => setStatus.mutate("suspended"), { danger: true })}
            >
              {t("ระงับร้าน")}
            </Button>
          )}
        </Card>

        <Card className="space-y-2">
          <h2 className="font-semibold">{t("การใช้งาน")}</h2>
          <Stat l={t("ยอดขาย 30 วัน")} r={baht(it.usage.sales30d)} />
          <Stat l={t("จำนวนบิล 30 วัน")} r={String(it.usage.orders30d)} />
          <Stat l={t("ขายล่าสุด")} r={it.usage.lastOrderAt ? fmtDateTime(it.usage.lastOrderAt) : t("ยังไม่มี")} />
          <Stat l={t("เมนู")} r={String(it.usage.products)} />
          <Stat l={t("พนักงานที่ใช้งาน")} r={String(it.usage.activeUsers)} />
          <Stat l={t("สมัครเมื่อ")} r={fmtDate(it.createdAt)} />
        </Card>

        <Card>
          <h2 className="mb-2 font-semibold">{t("ผู้ใช้")}</h2>
          <ul className="space-y-2 text-sm">
            {it.users.map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-2">
                <span className={u.active ? "" : "text-muted line-through"}>
                  {u.name}
                  <span className="block text-xs text-muted">{u.email}</span>
                </span>
                <Badge>{ROLE_LABELS[u.role as Role] ? t(ROLE_LABELS[u.role as Role]) : u.role}</Badge>
              </li>
            ))}
          </ul>
          {it.phone && <p className="mt-3 text-sm text-muted">{t("โทรร้าน:")}{" "}{it.phone}</p>}
        </Card>
      </div>

      <h2 className="mb-3 mt-8 font-semibold">{t("ประวัติการชำระ / ต่ออายุ")}</h2>
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-left text-muted">
            <tr>
              <th className="p-3">{t("วันที่")}</th>
              <th className="p-3">{t("แพ็กเกจ")}</th>
              <th className="p-3">{t("ช่วงเวลา")}</th>
              <th className="p-3 text-right">{t("ยอด")}</th>
              <th className="p-3">{t("สถานะ")}</th>
              <th className="p-3">{t("หมายเหตุ")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {it.subscriptions.map((s) => (
              <tr key={s.id}>
                <td className="p-3">{fmtDate(s.createdAt)}</td>
                <td className="p-3">
                  {planName(s.planId)} {s.months > 0 && t("× {0} เดือน", s.months)}
                </td>
                <td className="p-3 text-muted">{s.startsAt ? `${fmtDate(s.startsAt)} – ${fmtDate(s.endsAt)}` : "—"}</td>
                <td className="p-3 text-right tabular-nums">{baht(s.amount)}</td>
                <td className="p-3">
                  <Badge tone={SUB_STATUS[s.status][1]}>{SUB_STATUS[s.status][0]}</Badge>
                </td>
                <td className="p-3 text-muted">{s.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {extending && plans && <ExtendModal tenant={it} plans={plans} onClose={() => setExtending(false)} onDone={refresh} />}
    </>
  );
}

function Stat({ l, r }: { l: string; r: string }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-muted">{l}</span>
      <span className="tabular-nums">{r}</span>
    </div>
  );
}

function ExtendModal({ tenant, plans, onClose, onDone }: { tenant: AdminTenantDetail; plans: Plan[]; onClose: () => void; onDone: () => void }) {
  const initialPlan = plans.find((p) => p.id === tenant.planId && p.active) ?? plans.find((p) => p.active) ?? plans[0];
  const [planId, setPlanId] = useState(initialPlan?.id ?? "");
  const [months, setMonths] = useState(1);
  const plan = plans.find((p) => p.id === planId);
  const [amount, setAmount] = useState(String(((plan?.priceMonthly ?? 0) * 1) / 100));
  const [note, setNote] = useState("");

  const recalc = (p: Plan | undefined, m: number) => setAmount(String(((p?.priceMonthly ?? 0) * m) / 100));

  const m = useMutation({
    mutationFn: () => api.post(`/admin/tenants/${tenant.id}/extend`, { planId, months, amount: toSatang(Number(amount || 0)), note: note.trim() || null }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title={t("ต่ออายุ {0}", tenant.name)}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label={t("แพ็กเกจ")}>
          <Select
            value={planId}
            onChange={(e) => {
              setPlanId(e.target.value);
              recalc(plans.find((p) => p.id === e.target.value), months);
            }}
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({baht(p.priceMonthly)}{t("/เดือน)")}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("จำนวนเดือน")}>
          <Input
            type="number"
            min={1}
            max={36}
            value={months}
            onChange={(e) => {
              const n = Number(e.target.value);
              setMonths(n);
              recalc(plan, n);
            }}
          />
        </Field>
        <Field label={t("ยอดที่ได้รับ (บาท)")} hint={t("ใส่ 0 ถ้าให้ใช้ฟรี")}>
          <Input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label={t("หมายเหตุ")}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("เช่น โอนเข้าบัญชี 29/09")} maxLength={500} />
        </Field>
        <p className="text-sm text-muted">
          {t("จะต่อจาก")}{" "}{fmtDate(Math.max(Date.now(), tenant.paidUntil))}{" "}{t("ออกไป")}{" "}{months}{" "}{t("เดือน")}
        </p>
        <ErrorText error={m.error} />
        <Button type="submit" className="w-full" loading={m.isPending}>
          {t("ยืนยันต่ออายุ")}
        </Button>
      </form>
    </Modal>
  );
}
