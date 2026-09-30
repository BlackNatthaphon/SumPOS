import { useState } from "react";
import type { ModifierGroup, Product } from "../../lib/types";
import { baht } from "../../lib/format";
import { Button, cx, Input, Modal } from "../../components/ui";
import { ln, t } from "../../lib/i18n";
import { channelUnitPrice, type ChannelPricing } from "../../../shared/pricing";

export interface ItemSelection {
  productId: string;
  variantId: string | null;
  modifierIds: string[];
  qty: number;
  note: string | null;
}

export function needsOptions(p: Product) {
  return p.variants.length > 0 || p.modifierGroupIds.length > 0;
}

export function ProductOptionsModal({
  product,
  groups,
  onClose,
  onAdd,
  pending,
  pricing,
}: {
  product: Product;
  /** the bill's channel pricing (delivery apps), so the total matches what gets charged */
  pricing?: ChannelPricing | null;
  groups: ModifierGroup[];
  onClose: () => void;
  onAdd: (sel: ItemSelection) => void;
  pending: boolean;
}) {
  const myGroups = groups.filter((g) => product.modifierGroupIds.includes(g.id));
  const [variantId, setVariantId] = useState<string | null>(product.variants[0]?.id ?? null);
  const [mods, setMods] = useState<string[]>([]);
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");

  const toggle = (g: ModifierGroup, id: string) => {
    setMods((cur) => {
      if (cur.includes(id)) return cur.filter((m) => m !== id);
      const inGroup = cur.filter((m) => g.modifiers.some((x) => x.id === m));
      // single-choice groups behave like radio buttons
      if (g.maxSelect === 1) return [...cur.filter((m) => !inGroup.includes(m)), id];
      if (inGroup.length >= g.maxSelect) return cur;
      return [...cur, id];
    });
  };

  const extras =
    (product.variants.find((v) => v.id === variantId)?.priceDelta ?? 0) +
    myGroups.flatMap((g) => g.modifiers).filter((m) => mods.includes(m.id)).reduce((s, m) => s + m.priceDelta, 0);
  const unit = channelUnitPrice(pricing, product.id, product.price, extras);

  const unmet = myGroups.find((g) => g.modifiers.filter((m) => mods.includes(m.id)).length < g.minSelect);

  return (
    <Modal open onClose={onClose} title={ln(product)}>
      <div className="space-y-5">
        {product.variants.length > 0 && (
          <section>
            <h3 className="mb-2 font-medium">{t("ขนาด / แบบ")}</h3>
            <div className="flex flex-wrap gap-2">
              {product.variants.map((v) => (
                <Chip key={v.id} active={variantId === v.id} onClick={() => setVariantId(v.id)}>
                  {ln(v)}
                  {v.priceDelta !== 0 && <span className="opacity-70"> {v.priceDelta > 0 ? "+" : ""}{baht(v.priceDelta)}</span>}
                </Chip>
              ))}
            </div>
          </section>
        )}

        {myGroups.map((g) => (
          <section key={g.id}>
            <h3 className="mb-2 font-medium">
              {ln(g)}{" "}
              <span className="text-sm font-normal text-muted">
                {g.minSelect > 0 ? t("(ต้องเลือก {0})", g.minSelect) : t("(ไม่บังคับ)")}
                {g.maxSelect > 1 && t(" สูงสุด {0}", g.maxSelect)}
              </span>
            </h3>
            <div className="flex flex-wrap gap-2">
              {g.modifiers.filter((m) => m.active).map((m) => (
                <Chip key={m.id} active={mods.includes(m.id)} onClick={() => toggle(g, m.id)}>
                  {ln(m)}
                  {m.priceDelta !== 0 && <span className="opacity-70"> +{baht(m.priceDelta)}</span>}
                </Chip>
              ))}
            </div>
          </section>
        ))}

        <Input placeholder={t("หมายเหตุ เช่น ไม่ใส่ผัก")} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />

        <div className="flex items-center gap-3">
          <div className="flex items-center rounded-lg border border-line">
            <button className="h-12 w-12 text-xl" onClick={() => setQty(Math.max(1, qty - 1))} aria-label={t("ลด")}>−</button>
            <span className="w-10 text-center text-lg tabular-nums">{qty}</span>
            <button className="h-12 w-12 text-xl" onClick={() => setQty(qty + 1)} aria-label={t("เพิ่ม")}>+</button>
          </div>
          <Button
            size="lg"
            className="flex-1"
            disabled={!!unmet}
            loading={pending}
            onClick={() => onAdd({ productId: product.id, variantId, modifierIds: mods, qty, note: note.trim() || null })}
          >
            {unmet ? t("เลือก “{0}”", ln(unmet)) : t("เพิ่ม {0}", baht(unit * qty))}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx("min-h-11 rounded-lg border px-4 py-2", active ? "border-brand bg-brand text-brand-fg" : "border-line hover:border-brand")}
    >
      {children}
    </button>
  );
}
