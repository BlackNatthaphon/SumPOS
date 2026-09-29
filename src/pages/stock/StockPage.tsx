import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImportModal, parseNumber } from "../../components/ImportModal";
import { api } from "../../lib/api";
import { baht, fmtDateTime } from "../../lib/format";
import type { GoodsReceipt, Ingredient, MovementType, StockMovement, Supplier } from "../../lib/types";
import { Badge, Button, cx, Empty, Input, PageHeader, Select } from "../../components/ui";
import { AdjustModal, CountModal, IngredientForm, ReceiveModal, SupplierForm, TransferModal } from "./StockModals";
import { useBranches } from "../../components/BranchSwitch";
import { fmtCost, fmtQty, isLow, MOVEMENT_LABEL, useIngredients, useSuppliers } from "./stockShared";
import { t } from "../../lib/i18n";

type Tab = "ingredients" | "receipts" | "movements" | "suppliers";
type Dialog = null | "receive" | "adjust" | "count" | "transfer" | "import" | { ingredient: Ingredient | null } | { supplier: Supplier | null };

export function StockPage() {
  const { data: ingredients } = useIngredients();
  const { data: branchData } = useBranches();
  const openBranches = branchData?.branches.filter((b) => b.active) ?? [];
  const [tab, setTab] = useState<Tab>("ingredients");
  const [dialog, setDialog] = useState<Dialog>(null);
  const list = ingredients ?? [];
  const close = () => setDialog(null);
  const qc = useQueryClient();

  return (
    <>
      <PageHeader
        title={t("สต็อกวัตถุดิบ")}
        actions={
          <>
            {openBranches.length > 1 && (
              <Button variant="secondary" onClick={() => setDialog("transfer")} disabled={!list.length}>
                {t("โอนสต็อก")}
              </Button>
            )}
            <Button variant="secondary" onClick={() => setDialog("count")} disabled={!list.length}>
              {t("ตรวจนับ")}
            </Button>
            <Button variant="secondary" onClick={() => setDialog("adjust")} disabled={!list.length}>
              {t("ปรับ / ของเสีย")}
            </Button>
            <Button variant="secondary" onClick={() => setDialog("import")}>
              {t("นำเข้าจาก Excel")}
            </Button>
            <Button onClick={() => setDialog("receive")} disabled={!list.length}>
              {t("รับของ")}
            </Button>
          </>
        }
      />
      {dialog === "import" && (
        <ImportModal
          title={t("นำเข้าวัตถุดิบจาก Excel / CSV")}
          templateName="ingredients-template.csv"
          endpoint="/stock/ingredients/import"
          columns={[
            { key: "name", label: t("ชื่อวัตถุดิบ"), required: true, example: t("เนื้อหมูสับ") },
            { key: "unit", label: t("หน่วยที่ใช้ในสูตร"), required: true, example: "g" },
            { key: "purchaseUnit", label: t("หน่วยที่ซื้อ"), example: "kg" },
            { key: "purchaseFactor", label: t("1 หน่วยซื้อ = กี่หน่วยใช้"), example: "1000" },
            { key: "minLevel", label: t("แจ้งเตือนเมื่อเหลือต่ำกว่า"), example: "500" },
          ]}
          toRow={(r) => {
            const factor = r.purchaseFactor ? parseNumber(r.purchaseFactor) : 1;
            const min = r.minLevel ? parseNumber(r.minLevel) : 0;
            if (factor === null || factor <= 0) return t("จำนวนต่อหน่วยซื้อไม่ถูกต้อง");
            if (min === null || min < 0) return t("จุดแจ้งเตือนไม่ถูกต้อง");
            return { name: r.name, unit: r.unit, purchaseUnit: r.purchaseUnit || null, purchaseFactor: factor, minLevel: min };
          }}
          onClose={close}
          onDone={() => qc.invalidateQueries({ queryKey: ["stock"] })}
        />
      )}
      <div className="mb-4 flex gap-2 overflow-x-auto">
        {(
          [
            ["ingredients", t("วัตถุดิบ")],
            ["receipts", t("ประวัติรับของ")],
            ["movements", t("ความเคลื่อนไหว")],
            ["suppliers", t("ผู้ขาย")],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cx("h-10 shrink-0 rounded-full px-4", tab === k ? "bg-fg text-bg" : "border border-line bg-surface")}>
            {l}
          </button>
        ))}
      </div>

      {tab === "ingredients" && <IngredientsTab ingredients={list} onEdit={(i) => setDialog({ ingredient: i })} />}
      {tab === "receipts" && <ReceiptsTab />}
      {tab === "movements" && <MovementsTab ingredients={list} />}
      {tab === "suppliers" && <SuppliersTab onEdit={(s) => setDialog({ supplier: s })} />}

      {dialog === "receive" && <ReceiveModal ingredients={list} onClose={close} />}
      {dialog === "adjust" && <AdjustModal ingredients={list} onClose={close} />}
      {dialog === "count" && <CountModal ingredients={list} onClose={close} />}
      {dialog === "transfer" && <TransferModal ingredients={list} branches={openBranches} currentId={branchData?.currentId ?? null} onClose={close} />}
      {dialog && typeof dialog === "object" && "ingredient" in dialog && <IngredientForm ingredient={dialog.ingredient} onClose={close} />}
      {dialog && typeof dialog === "object" && "supplier" in dialog && <SupplierForm supplier={dialog.supplier} onClose={close} />}
    </>
  );
}

function IngredientsTab({ ingredients, onEdit }: { ingredients: Ingredient[]; onEdit: (i: Ingredient | null) => void }) {
  const [q, setQ] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const rows = ingredients.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase()) && (!lowOnly || isLow(i)));
  const value = ingredients.reduce((s, i) => s + Math.max(i.onHand, 0) * i.avgCost, 0);
  const lowCount = ingredients.filter((i) => i.active && isLow(i)).length;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input className="max-w-xs" placeholder={t("ค้นหาวัตถุดิบ")} value={q} onChange={(e) => setQ(e.target.value)} />
        <button onClick={() => setLowOnly(!lowOnly)} className={cx("h-10 rounded-full px-4 text-sm", lowOnly ? "bg-danger text-white" : "border border-line")}>
          {t("ใกล้หมด")}{" "}{lowCount > 0 && `(${lowCount})`}
        </button>
        <div className="flex-1" />
        <span className="text-sm text-muted">{t("มูลค่าคงคลัง")}{" "}{baht(Math.round(value))}</span>
        <Button variant="secondary" onClick={() => onEdit(null)}>
          {t("เพิ่มวัตถุดิบ")}
        </Button>
      </div>
      {!ingredients.length ? (
        <Empty>{t("ยังไม่มีวัตถุดิบ — เริ่มจาก “เพิ่มวัตถุดิบ” แล้วไปตั้งสูตรที่หน้า “สูตรอาหาร”")}</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-muted">
              <tr>
                <th className="p-3">{t("วัตถุดิบ")}</th>
                <th className="p-3 text-right">{t("คงเหลือ")}</th>
                <th className="p-3 text-right">{t("ขั้นต่ำ")}</th>
                <th className="p-3 text-right">{t("ต้นทุนเฉลี่ย")}</th>
                <th className="p-3 text-right">{t("มูลค่า")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((i) => (
                <tr key={i.id} onClick={() => onEdit(i)} className={cx("cursor-pointer hover:bg-surface-2", !i.active && "opacity-50")}>
                  <td className="p-3 font-medium">
                    {i.name} {isLow(i) && i.active && <Badge tone="danger">{t("ใกล้หมด")}</Badge>}
                  </td>
                  <td className={cx("p-3 text-right tabular-nums", i.onHand < 0 && "text-danger")}>
                    {fmtQty(i.onHand)} {i.unit}
                    {i.purchaseUnit && i.purchaseFactor !== 1 && (
                      <div className="text-xs text-muted">
                        ≈ {fmtQty(i.onHand / i.purchaseFactor)} {i.purchaseUnit}
                      </div>
                    )}
                  </td>
                  <td className="p-3 text-right text-muted tabular-nums">{i.minLevel ? `${fmtQty(i.minLevel)} ${i.unit}` : "—"}</td>
                  <td className="p-3 text-right tabular-nums">
                    {i.purchaseUnit ? `${fmtCost(i.avgCost * i.purchaseFactor)}/${i.purchaseUnit}` : `${fmtCost(i.avgCost)}/${i.unit}`}
                  </td>
                  <td className="p-3 text-right tabular-nums">{baht(Math.round(Math.max(i.onHand, 0) * i.avgCost))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function ReceiptsTab() {
  const { data } = useQuery({ queryKey: ["stock", "receipts"], queryFn: () => api.get<{ receipts: GoodsReceipt[] }>("/stock/receipts").then((r) => r.receipts) });
  if (!data?.length) return <Empty>{t("ยังไม่มีการรับของ")}</Empty>;
  return (
    <ul className="space-y-3">
      {data.map((r) => (
        <li key={r.id} className="rounded-xl border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold">{r.supplierName ?? t("ไม่ระบุผู้ขาย")}</span>
              {r.docNo && <span className="text-muted">{" "}{t("· บิล")}{" "}{r.docNo}</span>}
              <div className="text-xs text-muted">
                {fmtDateTime(r.createdAt)} · {r.userName}
              </div>
            </div>
            <span className="text-lg font-semibold tabular-nums">{baht(r.total)}</span>
          </div>
          <ul className="mt-2 text-sm text-muted">
            {r.items.map((i) => (
              <li key={i.id}>
                {i.name} {fmtQty(i.qty)} {i.unit} × {baht(i.unitPrice)} = {baht(i.lineTotal)}
              </li>
            ))}
          </ul>
          {r.note && <p className="mt-1 text-sm">{r.note}</p>}
        </li>
      ))}
    </ul>
  );
}

function MovementsTab({ ingredients }: { ingredients: Ingredient[] }) {
  const [ingredientId, setIngredientId] = useState("");
  const [type, setType] = useState("");
  const { data } = useQuery({
    queryKey: ["stock", "movements", ingredientId, type],
    queryFn: () => api.get<{ movements: StockMovement[] }>(`/stock/movements?${new URLSearchParams({ ingredientId, type })}`).then((r) => r.movements),
    placeholderData: (p) => p,
  });
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <Select className="max-w-xs" value={ingredientId} onChange={(e) => setIngredientId(e.target.value)}>
          <option value="">{t("ทุกวัตถุดิบ")}</option>
          {ingredients.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </Select>
        <Select className="w-44" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">{t("ทุกประเภท")}</option>
          {(Object.keys(MOVEMENT_LABEL) as MovementType[]).map((it) => (
            <option key={it} value={it}>
              {MOVEMENT_LABEL[it]}
            </option>
          ))}
        </Select>
      </div>
      {!data?.length ? (
        <Empty>{t("ไม่มีรายการ")}</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-muted">
              <tr>
                <th className="p-3">{t("เวลา")}</th>
                <th className="p-3">{t("วัตถุดิบ")}</th>
                <th className="p-3">{t("ประเภท")}</th>
                <th className="p-3 text-right">{t("จำนวน")}</th>
                <th className="p-3">{t("โดย / หมายเหตุ")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.map((m) => (
                <tr key={m.id}>
                  <td className="p-3 whitespace-nowrap text-muted">{fmtDateTime(m.createdAt)}</td>
                  <td className="p-3">{m.name}</td>
                  <td className="p-3">
                    <Badge tone={m.type === "waste" ? "danger" : m.type === "receive" ? "ok" : "neutral"}>{MOVEMENT_LABEL[m.type]}</Badge>
                  </td>
                  <td className={cx("p-3 text-right tabular-nums", m.qty < 0 ? "text-danger" : "text-ok")}>
                    {m.qty > 0 ? "+" : ""}
                    {fmtQty(m.qty)} {m.unit}
                  </td>
                  <td className="p-3 text-muted">
                    {m.userName}
                    {m.note && ` · ${m.note}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function SuppliersTab({ onEdit }: { onEdit: (s: Supplier | null) => void }) {
  const { data } = useSuppliers();
  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button variant="secondary" onClick={() => onEdit(null)}>
          {t("เพิ่มผู้ขาย")}
        </Button>
      </div>
      {!data?.length ? (
        <Empty>{t("ยังไม่มีผู้ขาย")}</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {data.map((s) => (
            <li key={s.id}>
              <button onClick={() => onEdit(s)} className={cx("flex w-full items-center justify-between p-3 text-left hover:bg-surface-2", !s.active && "opacity-50")}>
                <span>
                  <span className="font-medium">{s.name}</span>
                  {s.note && <span className="block text-sm text-muted">{s.note}</span>}
                </span>
                <span className="text-muted">{s.phone}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
