import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import type { Ingredient, MovementType, Supplier } from "../../lib/types";
import { Select } from "../../components/ui";
import { t, LOCALE } from "../../lib/i18n";

export const useIngredients = () =>
  useQuery({ queryKey: ["stock", "ingredients"], queryFn: () => api.get<{ ingredients: Ingredient[] }>("/stock/ingredients").then((r) => r.ingredients) });

export const useSuppliers = () =>
  useQuery({ queryKey: ["stock", "suppliers"], queryFn: () => api.get<{ suppliers: Supplier[] }>("/stock/suppliers").then((r) => r.suppliers) });

const qtyFmt = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 3 });
export const fmtQty = (n: number) => qtyFmt.format(n);

const costFmt = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
/** Cost in baht from satang, keeping small per-gram costs readable. */
export const fmtCost = (satang: number) => t("฿{0}", costFmt.format(satang / 100));

export const isLow = (i: Ingredient) => i.minLevel > 0 && i.onHand <= i.minLevel;

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  sale: t("ขาย"),
  sale_return: t("คืนจากยกเลิก"),
  receive: t("รับของ"),
  adjust: t("ปรับยอด"),
  waste: t("ของเสีย"),
  count: t("ตรวจนับ"),
  transfer: t("โอนระหว่างสาขา"),
};

export function IngredientSelect({ value, onChange, ingredients }: { value: string; onChange: (id: string) => void; ingredients: Ingredient[] }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} required>
      <option value="">{t("— เลือกวัตถุดิบ —")}</option>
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
