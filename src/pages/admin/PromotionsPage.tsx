import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { bkkDayStart, bkkIsoDate, DAY_MS } from "../../../shared/time";
import { promoLive, type PromoType } from "../../../shared/promotions";
import { api } from "../../lib/api";
import { useMenu } from "../../lib/queries";
import { baht } from "../../lib/format";
import type { Promotion } from "../../lib/types";
import { Badge, Button, Card, cx, Empty, ErrorText, Field, Input, Modal, PageHeader, Select } from "../../components/ui";
import { t } from "../../lib/i18n";
import { confirmThen } from "../../components/Dialogs";

const TYPE_LABEL: Record<PromoType, string> = {
  bill_percent: t("ลด % ทั้งบิล"),
  bill_amount: t("ลดเป็นบาท ทั้งบิล"),
  item_percent: t("ลด % เฉพาะเมนู/หมวด"),
  buy_x_get_y: t("ซื้อ X แถม Y"),
};

const DAY_LABEL = [t("อา"), t("จ"), t("อ"), t("พ"), t("พฤ"), t("ศ"), t("ส")];

const usePromotions = () =>
  useQuery({ queryKey: ["promotions"], queryFn: () => api.get<{ promotions: Promotion[] }>("/promotions").then((r) => r.promotions) });

/** One-line description of what a promotion does and when. */
function describe(p: Promotion) {
  const what =
    p.type === "bill_percent"
      ? t("ลด {0}% ทั้งบิล", p.value / 100)
      : p.type === "bill_amount"
        ? t("ลด {0} ทั้งบิล", baht(p.value))
        : p.type === "item_percent"
          ? t("ลด {0}% ต่อชิ้น", p.value / 100)
          : t("ซื้อ {0} แถม {1}", p.buyQty, p.getQty);
  const when = [
    p.days.length && p.days.length < 7 ? p.days.map((d) => DAY_LABEL[d]).join(" ") : null,
    p.startTime && p.endTime ? `${p.startTime}–${p.endTime}` : null,
    p.minSubtotal ? t("ขั้นต่ำ {0}", baht(p.minSubtotal)) : null,
    p.endsAt ? t("ถึง {0}", bkkIsoDate(p.endsAt - 1)) : null,
  ].filter(Boolean);
  return [what, ...when].join(" · ");
}

export function PromotionsPage() {
  const { data: promos } = usePromotions();
  const [edit, setEdit] = useState<Promotion | "new" | null>(null);
  const now = Date.now();

  return (
    <>
      <PageHeader title={t("โปรโมชัน / คูปอง")} actions={<Button onClick={() => setEdit("new")}>{t("เพิ่มโปรโมชัน")}</Button>} />
      <p className="mb-4 text-sm text-muted">
        {t("โปรโมชันที่ไม่มีโค้ดจะลดให้อัตโนมัติทั้งหน้าขาย ขายด่วน และ QR สั่งอาหาร — ใส่โค้ดเพื่อทำเป็นคูปองที่แคชเชียร์ต้องกรอก")}
      </p>
      {!promos?.length ? (
        <Empty>{t("ยังไม่มีโปรโมชัน — ลองสร้าง “Happy hour ลด 20% 14:00–16:00” หรือ “ซื้อ 1 แถม 1”")}</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {promos.map((p) => {
            const live = promoLive(p, now);
            return (
              <button key={p.id} onClick={() => setEdit(p)} className="text-left">
                <Card className={cx("h-full transition hover:border-brand", !p.active && "opacity-60")}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold">{p.name}</div>
                    {!p.active ? <Badge>{t("ปิด")}</Badge> : live ? <Badge tone="ok">{t("ใช้งานอยู่ตอนนี้")}</Badge> : <Badge tone="warn">{t("นอกเวลา")}</Badge>}
                  </div>
                  <div className="mt-1 text-sm text-muted">{describe(p)}</div>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs">
                    {p.code && <Badge tone="brand">{t("คูปอง {0}", p.code)}</Badge>}
                    <Badge>{p.maxUses ? t("ใช้แล้ว {0}/{1}", p.usedCount, p.maxUses) : t("ใช้แล้ว {0} ครั้ง", p.usedCount)}</Badge>
                  </div>
                </Card>
              </button>
            );
          })}
        </div>
      )}
      {edit && <PromotionForm promo={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function PromotionForm({ promo, onClose }: { promo: Promotion | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: menu } = useMenu();
  const [f, setF] = useState({
    name: promo?.name ?? "",
    type: promo?.type ?? ("bill_percent" as PromoType),
    // satang → baht and basis points → % are both ÷100
    value: promo ? String(promo.value / 100) : "",
    buyQty: promo?.buyQty ?? 1,
    getQty: promo?.getQty ?? 1,
    productIds: promo?.productIds ?? [],
    categoryIds: promo?.categoryIds ?? [],
    minSubtotal: promo?.minSubtotal ? String(promo.minSubtotal / 100) : "",
    code: promo?.code ?? "",
    days: promo?.days ?? [],
    startTime: promo?.startTime ?? "",
    endTime: promo?.endTime ?? "",
    from: promo?.startsAt ? bkkIsoDate(promo.startsAt) : "",
    to: promo?.endsAt ? bkkIsoDate(promo.endsAt - 1) : "",
    maxUses: promo?.maxUses ? String(promo.maxUses) : "",
    active: promo?.active ?? true,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((cur) => ({ ...cur, [k]: v }));
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const itemType = f.type === "item_percent" || f.type === "buy_x_get_y";
  const [search, setSearch] = useState("");

  const done = () => {
    qc.invalidateQueries({ queryKey: ["promotions"] });
    qc.invalidateQueries({ queryKey: ["menu"] });
    onClose();
  };
  const save = useMutation({
    mutationFn: () => {
      const num = Number(f.value || 0);
      const body = {
        name: f.name,
        type: f.type,
        value: f.type === "buy_x_get_y" ? 0 : Math.round(num * 100),
        buyQty: f.buyQty,
        getQty: f.getQty,
        productIds: itemType ? f.productIds : [],
        categoryIds: itemType ? f.categoryIds : [],
        minSubtotal: Math.round(Number(f.minSubtotal || 0) * 100),
        code: f.code.trim() || null,
        days: f.days,
        startTime: f.startTime || null,
        endTime: f.endTime || null,
        startsAt: f.from ? bkkDayStart(f.from) : null,
        endsAt: f.to ? bkkDayStart(f.to) + DAY_MS : null,
        maxUses: f.maxUses ? Number(f.maxUses) : null,
        sort: promo?.sort ?? 0,
        active: f.active,
      };
      return promo ? api.put(`/promotions/${promo.id}`, body) : api.post("/promotions", body);
    },
    onSuccess: done,
  });
  const del = useMutation({ mutationFn: () => api.del(`/promotions/${promo!.id}`), onSuccess: done });

  const products = (menu?.products ?? []).filter((p) => p.active && (!search.trim() || p.name.toLowerCase().includes(search.trim().toLowerCase())));

  return (
    <Modal open onClose={onClose} title={promo ? t("แก้ไขโปรโมชัน") : t("เพิ่มโปรโมชัน")} wide>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("ชื่อโปรโมชัน (แสดงบนใบเสร็จ)")}>
            <Input required autoFocus value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={100} placeholder={t("Happy hour ลด 20%")} />
          </Field>
          <Field label={t("ประเภท")}>
            <Select value={f.type} onChange={(e) => set("type", e.target.value as PromoType)}>
              {Object.entries(TYPE_LABEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          {f.type === "buy_x_get_y" ? (
            <div className="grid grid-cols-2 gap-2">
              <Field label={t("ซื้อ (ชิ้น)")}>
                <Input type="number" min={1} max={50} value={f.buyQty} onChange={(e) => set("buyQty", Math.max(1, Number(e.target.value)))} />
              </Field>
              <Field label={t("แถม (ชิ้น)")}>
                <Input type="number" min={1} max={50} value={f.getQty} onChange={(e) => set("getQty", Math.max(1, Number(e.target.value)))} />
              </Field>
            </div>
          ) : (
            <Field label={f.type === "bill_amount" ? t("ลด (บาท)") : t("ลด (%)")}>
              <Input required type="number" min={0.01} max={f.type === "bill_amount" ? undefined : 100} step="0.01" value={f.value} onChange={(e) => set("value", e.target.value)} />
            </Field>
          )}
          <Field label={t("ยอดขั้นต่ำ (บาท)")}>
            <Input type="number" min={0} step="0.01" value={f.minSubtotal} onChange={(e) => set("minSubtotal", e.target.value)} placeholder="0" />
          </Field>
        </div>

        {itemType && (
          <fieldset className="space-y-2 rounded-lg border border-line p-3">
            <legend className="px-1 text-sm font-medium">{t("ใช้กับ (ไม่เลือก = ทุกเมนู)")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {menu?.categories.map((c) => (
                <Chip key={c.id} on={f.categoryIds.includes(c.id)} onClick={() => set("categoryIds", toggle(f.categoryIds, c.id))}>
                  {t("หมวด")} {c.name}
                </Chip>
              ))}
            </div>
            <Input placeholder={t("ค้นหาเมนู")} value={search} onChange={(e) => setSearch(e.target.value)} className="h-9" />
            <div className="flex max-h-32 flex-wrap gap-1.5 overflow-auto">
              {products.map((p) => (
                <Chip key={p.id} on={f.productIds.includes(p.id)} onClick={() => set("productIds", toggle(f.productIds, p.id))}>
                  {p.name}
                </Chip>
              ))}
            </div>
          </fieldset>
        )}

        <fieldset className="space-y-3 rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-medium">{t("ช่วงเวลา (ไม่ใส่ = ใช้ได้ตลอด)")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {DAY_LABEL.map((l, d) => (
              <Chip key={d} on={f.days.includes(d)} onClick={() => set("days", f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d].sort())}>
                {l}
              </Chip>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Field label={t("เริ่มเวลา")}>
              <Input type="time" value={f.startTime} onChange={(e) => set("startTime", e.target.value)} />
            </Field>
            <Field label={t("ถึงเวลา")}>
              <Input type="time" value={f.endTime} onChange={(e) => set("endTime", e.target.value)} />
            </Field>
            <Field label={t("ตั้งแต่วันที่")}>
              <Input type="date" value={f.from} onChange={(e) => set("from", e.target.value)} />
            </Field>
            <Field label={t("ถึงวันที่")}>
              <Input type="date" value={f.to} onChange={(e) => set("to", e.target.value)} />
            </Field>
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("โค้ดคูปอง (ถ้ามี)")} hint={t("ใส่โค้ด = ลูกค้าต้องแจ้งโค้ด แคชเชียร์กด “คูปอง” เพื่อใช้")}>
            <Input value={f.code} onChange={(e) => set("code", e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))} maxLength={30} placeholder="WELCOME10" />
          </Field>
          <Field label={t("ใช้ได้สูงสุด (ครั้ง)")} hint={t("เว้นว่าง = ไม่จำกัด")}>
            <Input type="number" min={1} value={f.maxUses} onChange={(e) => set("maxUses", e.target.value)} />
          </Field>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.active} onChange={(e) => set("active", e.target.checked)} />
          {t("เปิดใช้งาน")}
        </label>

        <ErrorText error={save.error ?? del.error} />
        <div className="flex justify-between gap-2">
          {promo ? (
            <Button type="button" variant="ghost" className="text-danger" onClick={() => confirmThen(t("ลบโปรโมชันนี้?"), () => del.mutate(), { danger: true })}>
              {t("ลบ")}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" loading={save.isPending}>
            {t("บันทึก")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={cx("h-8 rounded-full px-3 text-sm", on ? "bg-brand text-brand-fg" : "border border-line")}>
      {children}
    </button>
  );
}
