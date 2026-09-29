import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import type { Ingredient, MovementType, Supplier } from "../../lib/types";
import { Select } from "../../components/ui";

export const useIngredients = () =>
  useQuery({ queryKey: ["stock", "ingredients"], queryFn: () => api.get<{ ingredients: Ingredient[] }>("/stock/ingredients").then((r) => r.ingredients) });

export const useSuppliers = () =>
  useQuery({ queryKey: ["stock", "suppliers"], queryFn: () => api.get<{ suppliers: Supplier[] }>("/stock/suppliers").then((r) => r.suppliers) });

const qtyFmt = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 3 });
export const fmtQty = (n: number) => qtyFmt.format(n);

const costFmt = new Intl.NumberFormat("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
/** Cost in baht from satang, keeping small per-gram costs readable. */
export const fmtCost = (satang: number) => `฿${costFmt.format(satang / 100)}`;

export const isLow = (i: Ingredient) => i.minLevel > 0 && i.onHand <= i.minLevel;

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  sale: "ขาย",
  sale_return: "คืนจากยกเลิก",
  receive: "รับของ",
  adjust: "ปรับยอด",
  waste: "ของเสีย",
  count: "ตรวจนับ",
};

export function IngredientSelect({ value, onChange, ingredients }: { value: string; onChange: (id: string) => void; ingredients: Ingredient[] }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} required>
      <option value="">— เลือกวัตถุดิบ —</option>
      {ingredients
        .filter((i) => i.active || i.id === value)
        .map((i) => (
          <option key={i.id} value={i.id}>
            {i.name} ({i.unit})
          </option>
        ))}
    </Select>
  );
}
