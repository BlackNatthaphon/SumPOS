import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toSatang } from "../../../shared/money";
import { api } from "../../lib/api";
import { baht } from "../../lib/format";
import type { Ingredient, Supplier } from "../../lib/types";
import { Button, cx, ErrorText, Field, Input, Modal, Select } from "../../components/ui";
import { fmtQty, IngredientSelect, useSuppliers } from "./stockShared";
import { t } from "../../lib/i18n";
import { askText, confirmThen } from "../../components/Dialogs";

function useStockMutation<T>(fn: (v: T) => Promise<unknown>, onDone: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["stock"] });
      onDone();
    },
  });
}

const UNIT_SUGGESTIONS = ["g", "kg", "ml", "l", t("ชิ้น"), t("ฟอง"), t("ขวด"), t("แพ็ค"), t("ถุง"), t("กล่อง")];

export function IngredientForm({ ingredient, onClose }: { ingredient: Ingredient | null; onClose: () => void }) {
  const [f, setF] = useState({
    name: ingredient?.name ?? "",
    unit: ingredient?.unit ?? "g",
    purchaseUnit: ingredient?.purchaseUnit ?? "",
    purchaseFactor: String(ingredient?.purchaseFactor ?? 1),
    minLevel: String(ingredient?.minLevel ?? 0),
    active: ingredient?.active ?? true,
  });
  const save = useStockMutation(
    () => {
      const body = {
        name: f.name,
        unit: f.unit,
        purchaseUnit: f.purchaseUnit.trim() || null,
        purchaseFactor: f.purchaseUnit.trim() ? Number(f.purchaseFactor) || 1 : 1,
        minLevel: Number(f.minLevel) || 0,
        active: f.active,
      };
      return ingredient ? api.put(`/stock/ingredients/${ingredient.id}`, body) : api.post("/stock/ingredients", body);
    },
    onClose,
  );
  const del = useStockMutation(() => api.del(`/stock/ingredients/${ingredient!.id}`), onClose);

  return (
    <Modal open onClose={onClose} title={ingredient ? t("แก้ไขวัตถุดิบ") : t("เพิ่มวัตถุดิบ")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <datalist id="units">
          {UNIT_SUGGESTIONS.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
        <Field label={t("ชื่อวัตถุดิบ")}>
          <Input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={t("เช่น ผงชาไทย, นมสด, หมูสับ")} />
        </Field>
        <Field label={t("หน่วยที่ใช้ในสูตร")} hint={t("หน่วยเล็กที่สุดที่ใช้ตวง เช่น g, ml, ฟอง")}>
          <Input required list="units" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("หน่วยที่ซื้อ (ถ้าต่างกัน)")}>
            <Input list="units" value={f.purchaseUnit} onChange={(e) => setF({ ...f, purchaseUnit: e.target.value })} placeholder={t("เช่น kg")} />
          </Field>
          <Field label={t("1 {0} = กี่ {1}", f.purchaseUnit || t("หน่วยซื้อ"), f.unit)}>
            <Input type="number" min={0.001} step="any" disabled={!f.purchaseUnit.trim()} value={f.purchaseFactor} onChange={(e) => setF({ ...f, purchaseFactor: e.target.value })} />
          </Field>
        </div>
        <Field label={t("แจ้งเตือนเมื่อเหลือไม่เกิน ({0})", f.unit)} hint={t("ใส่ 0 ถ้าไม่ต้องการแจ้งเตือน")}>
          <Input type="number" min={0} step="any" value={f.minLevel} onChange={(e) => setF({ ...f, minLevel: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          {t("ใช้งาน")}
        </label>
        <ErrorText error={save.error ?? del.error} />
        <div className="flex gap-2">
          {ingredient && (
            <Button type="button" variant="ghost" className="text-danger" onClick={() => confirmThen(t("ลบวัตถุดิบนี้?"), () => del.mutate(undefined), { danger: true })}>
              {t("ลบ")}
            </Button>
          )}
          <Button type="submit" className="flex-1" loading={save.isPending}>
            {t("บันทึก")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// price = line total from the supplier's bill; the per-unit price is worked out for you
type ReceiveRow = { ingredientId: string; qty: string; price: string };

export function ReceiveModal({ ingredients, onClose }: { ingredients: Ingredient[]; onClose: () => void }) {
  const { data: suppliers } = useSuppliers();
  const [supplierId, setSupplierId] = useState("");
  const [docNo, setDocNo] = useState("");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<ReceiveRow[]>([{ ingredientId: "", qty: "", price: "" }]);
  const setRow = (i: number, patch: Partial<ReceiveRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const valid = rows.filter((r) => r.ingredientId && Number(r.qty) > 0);
  const total = valid.reduce((s, r) => s + toSatang(Number(r.price || 0)), 0);

  const save = useStockMutation(
    () =>
      api.post("/stock/receipts", {
        supplierId: supplierId || null,
        docNo: docNo.trim() || null,
        note: note.trim() || null,
        items: valid.map((r) => ({ ingredientId: r.ingredientId, qty: Number(r.qty), lineTotal: toSatang(Number(r.price || 0)) })),
      }),
    onClose,
  );

  return (
    <Modal open onClose={onClose} title={t("รับของเข้าสต็อก")} wide>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("ผู้ขาย")}>
            <SupplierSelect value={supplierId} onChange={setSupplierId} suppliers={suppliers ?? []} />
          </Field>
          <Field label={t("เลขที่บิล")}>
            <Input value={docNo} onChange={(e) => setDocNo(e.target.value)} />
          </Field>
          <Field label={t("หมายเหตุ")}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        <div className="space-y-2">
          <div className="hidden grid-cols-[1fr_7rem_8rem_6rem_2.5rem] gap-2 text-xs text-muted sm:grid">
            <span>{t("วัตถุดิบ")}</span>
            <span>{t("จำนวน")}</span>
            <span>{t("ราคารวม (บาท)")}</span>
            <span className="text-right">{t("ต่อหน่วย")}</span>
            <span />
          </div>
          {rows.map((r, i) => {
            const ing = ingredients.find((x) => x.id === r.ingredientId);
            const unit = ing?.purchaseUnit || ing?.unit || "";
            return (
              <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border border-line p-2 sm:grid-cols-[1fr_7rem_8rem_6rem_2.5rem] sm:border-0 sm:p-0">
                <div className="col-span-2 sm:col-span-1">
                  <IngredientSelect value={r.ingredientId} onChange={(id) => setRow(i, { ingredientId: id })} ingredients={ingredients} />
                </div>
                <div className="relative">
                  <Input type="number" min={0} step="any" placeholder={t("จำนวน")} value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} className="pr-10" />
                  <span className="pointer-events-none absolute right-2 top-2.5 text-xs text-muted">{unit}</span>
                </div>
                <Input type="number" min={0} step="0.01" placeholder={t("ราคารวมตามบิล")} value={r.price} onChange={(e) => setRow(i, { price: e.target.value })} />
                <span className="self-center text-right text-sm tabular-nums text-muted">
                  {Number(r.qty) > 0 && r.price !== "" ? `${baht(Math.round(toSatang(Number(r.price)) / Number(r.qty)))}/${unit}` : "—"}
                </span>
                <Button type="button" variant="ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={t("ลบแถว")} disabled={rows.length === 1}>
                  ✕
                </Button>
                {ing && ing.purchaseUnit && Number(r.qty) > 0 && (
                  <span className="col-span-full text-xs text-muted">
                    = {fmtQty(Number(r.qty) * ing.purchaseFactor)} {ing.unit}
                  </span>
                )}
              </div>
            );
          })}
          <Button type="button" variant="secondary" size="sm" onClick={() => setRows([...rows, { ingredientId: "", qty: "", price: "" }])}>
            {t("+ เพิ่มรายการ")}
          </Button>
        </div>
        <div className="flex items-center justify-between border-t border-line pt-3">
          <span className="text-lg font-semibold">{t("รวม")}{" "}{baht(total)}</span>
          <Button type="submit" loading={save.isPending} disabled={!valid.length}>
            {t("บันทึกรับของ")}
          </Button>
        </div>
        <ErrorText error={save.error} />
      </form>
    </Modal>
  );
}

function SupplierSelect({ value, onChange, suppliers }: { value: string; onChange: (id: string) => void; suppliers: Supplier[] }) {
  const qc = useQueryClient();
  const add = useMutation({
    mutationFn: (name: string) => api.post<{ id: string }>("/stock/suppliers", { name }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["stock", "suppliers"] });
      onChange(r.id);
    },
  });
  return (
    <Select
      value={value}
      onChange={(e) => {
        if (e.target.value === "__new") {
          void askText(t("ชื่อผู้ขายใหม่"), { placeholder: t("เช่น ตลาดไท, แม็คโคร"), confirmLabel: t("เพิ่ม") }).then((name) => name && add.mutate(name));
        } else onChange(e.target.value);
      }}
    >
      <option value="">{t("— ไม่ระบุ —")}</option>
      {suppliers
        .filter((s) => s.active)
        .map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      <option value="__new">{t("+ เพิ่มผู้ขายใหม่…")}</option>
    </Select>
  );
}

type AdjustRow = { ingredientId: string; qty: string };

export function AdjustModal({ ingredients, onClose }: { ingredients: Ingredient[]; onClose: () => void }) {
  const [type, setType] = useState<"waste" | "adjust">("waste");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<AdjustRow[]>([{ ingredientId: "", qty: "" }]);
  const setRow = (i: number, patch: Partial<AdjustRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const valid = rows.filter((r) => r.ingredientId && Number(r.qty) !== 0 && r.qty !== "");
  const save = useStockMutation(
    () => api.post("/stock/adjustments", { type, note: note.trim() || null, items: valid.map((r) => ({ ingredientId: r.ingredientId, qty: Number(r.qty) })) }),
    onClose,
  );

  return (
    <Modal open onClose={onClose} title={t("ปรับสต็อก / ของเสีย")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["waste", t("ของเสีย / หมดอายุ")],
              ["adjust", t("ปรับยอด (+/−)")],
            ] as const
          ).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setType(k)} className={cx("h-10 rounded-lg border", type === k ? "border-brand bg-brand text-brand-fg" : "border-line")}>
              {l}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted">{type === "waste" ? t("ใส่จำนวนที่ทิ้ง ระบบจะหักออกจากสต็อก") : t("ใส่ค่าบวกเพื่อเพิ่ม ค่าลบเพื่อลด")}</p>
        {rows.map((r, i) => {
          const ing = ingredients.find((x) => x.id === r.ingredientId);
          return (
            <div key={i} className="flex gap-2">
              <div className="flex-1">
                <IngredientSelect value={r.ingredientId} onChange={(id) => setRow(i, { ingredientId: id })} ingredients={ingredients} />
              </div>
              <div className="relative w-32">
                <Input type="number" step="any" min={type === "waste" ? 0 : undefined} value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} className="pr-10" />
                <span className="pointer-events-none absolute right-2 top-2.5 text-xs text-muted">{ing?.unit}</span>
              </div>
            </div>
          );
        })}
        <Button type="button" variant="secondary" size="sm" onClick={() => setRows([...rows, { ingredientId: "", qty: "" }])}>
          {t("+ เพิ่มรายการ")}
        </Button>
        <Field label={t("เหตุผล / หมายเหตุ")}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={type === "waste" ? t("เช่น หมดอายุ, ทำหก") : t("เช่น ยืมไปสาขาอื่น")} />
        </Field>
        <ErrorText error={save.error} />
        <Button type="submit" className="w-full" loading={save.isPending} disabled={!valid.length}>
          {t("บันทึก")}
        </Button>
      </form>
    </Modal>
  );
}

export function CountModal({ ingredients, onClose }: { ingredients: Ingredient[]; onClose: () => void }) {
  const active = ingredients.filter((i) => i.active);
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [result, setResult] = useState<number | null>(null);
  const filled = active.filter((i) => counted[i.id] !== undefined && counted[i.id] !== "");
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      api.post<{ differences: number }>("/stock/counts", {
        note: note.trim() || null,
        items: filled.map((i) => ({ ingredientId: i.id, counted: Number(counted[i.id]) })),
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["stock"] });
      setResult(r.differences);
    },
  });

  return (
    <Modal open onClose={onClose} title={t("ตรวจนับสต็อก")} wide>
      {result !== null ? (
        <div className="space-y-4 text-center">
          <p className="text-lg">{t("บันทึกผลการนับแล้ว")}</p>
          <p className="text-muted">{result ? t("ปรับยอด {0} รายการให้ตรงกับที่นับได้", result) : t("ยอดตรงกับระบบทุกรายการ")}</p>
          <Button onClick={onClose}>{t("ปิด")}</Button>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <p className="text-sm text-muted">{t("กรอกเฉพาะรายการที่นับ ช่องที่เว้นว่างจะไม่ถูกเปลี่ยน")}</p>
          <div className="max-h-[55vh] divide-y divide-line overflow-auto rounded-lg border border-line">
            {active.map((i) => {
              const v = counted[i.id];
              const diff = v !== undefined && v !== "" ? Number(v) - i.onHand : null;
              return (
                <div key={i.id} className="grid grid-cols-[1fr_7rem_8rem] items-center gap-2 p-2 text-sm">
                  <span className="truncate">{i.name}</span>
                  <span className="text-right text-muted tabular-nums">
                    {t("ระบบ")}{" "}{fmtQty(i.onHand)} {i.unit}
                  </span>
                  <div>
                    <Input type="number" min={0} step="any" value={v ?? ""} onChange={(e) => setCounted({ ...counted, [i.id]: e.target.value })} />
                    {diff !== null && diff !== 0 && (
                      <span className={cx("text-xs", diff < 0 ? "text-danger" : "text-ok")}>
                        {diff > 0 ? "+" : ""}
                        {fmtQty(diff)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <Field label={t("หมายเหตุ")}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </Field>
          <ErrorText error={save.error} />
          <Button type="submit" className="w-full" loading={save.isPending} disabled={!filled.length}>
            {t("บันทึกผลนับ (")}{filled.length}{" "}{t("รายการ)")}
          </Button>
        </form>
      )}
    </Modal>
  );
}

export function SupplierForm({ supplier, onClose }: { supplier: Supplier | null; onClose: () => void }) {
  const [f, setF] = useState({ name: supplier?.name ?? "", phone: supplier?.phone ?? "", note: supplier?.note ?? "", active: supplier?.active ?? true });
  const save = useStockMutation(() => {
    const body = { name: f.name, phone: f.phone.trim() || null, note: f.note.trim() || null, active: f.active };
    return supplier ? api.put(`/stock/suppliers/${supplier.id}`, body) : api.post("/stock/suppliers", body);
  }, onClose);
  return (
    <Modal open onClose={onClose} title={supplier ? t("แก้ไขผู้ขาย") : t("เพิ่มผู้ขาย")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label={t("ชื่อ")}>
          <Input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t("เบอร์โทร")}>
          <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label={t("หมายเหตุ")}>
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          {t("ใช้งาน")}
        </label>
        <ErrorText error={save.error} />
        <Button type="submit" className="w-full" loading={save.isPending}>
          {t("บันทึก")}
        </Button>
      </form>
    </Modal>
  );
}

export function TransferModal({ ingredients, branches, currentId, onClose }: { ingredients: Ingredient[]; branches: { id: string; name: string }[]; currentId: string | null; onClose: () => void }) {
  const targets = branches.filter((b) => b.id !== currentId);
  const [to, setTo] = useState(targets[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<AdjustRow[]>([{ ingredientId: "", qty: "" }]);
  const setRow = (i: number, patch: Partial<AdjustRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const valid = rows.filter((r) => r.ingredientId && Number(r.qty) > 0);
  const save = useStockMutation(
    () => api.post("/stock/transfers", { toBranchId: to, note: note.trim() || null, items: valid.map((r) => ({ ingredientId: r.ingredientId, qty: Number(r.qty) })) }),
    onClose,
  );
  return (
    <Modal open onClose={onClose} title={t("โอนสต็อกไปสาขาอื่น")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label={t("สาขาปลายทาง")}>
          <Select value={to} onChange={(e) => setTo(e.target.value)} required>
            {targets.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        {rows.map((r, i) => {
          const ing = ingredients.find((x) => x.id === r.ingredientId);
          return (
            <div key={i} className="flex gap-2">
              <div className="flex-1">
                <IngredientSelect value={r.ingredientId} onChange={(id) => setRow(i, { ingredientId: id })} ingredients={ingredients} />
              </div>
              <div className="relative w-32">
                <Input type="number" step="any" min={0} value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} className="pr-10" />
                <span className="pointer-events-none absolute right-2 top-2.5 text-xs text-muted">{ing?.unit}</span>
              </div>
            </div>
          );
        })}
        <Button type="button" variant="secondary" size="sm" onClick={() => setRows([...rows, { ingredientId: "", qty: "" }])}>
          {t("+ เพิ่มรายการ")}
        </Button>
        <Field label={t("หมายเหตุ")}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>
        <ErrorText error={save.error} />
        <Button type="submit" className="w-full" loading={save.isPending} disabled={!valid.length || !to}>
          {t("โอนสต็อก")}
        </Button>
      </form>
    </Modal>
  );
}
