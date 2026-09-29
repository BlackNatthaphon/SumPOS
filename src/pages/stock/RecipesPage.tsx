import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useMenu } from "../../lib/queries";
import { baht } from "../../lib/format";
import type { Ingredient, Modifier, Product, RecipeLineRow } from "../../lib/types";
import { Badge, Button, Card, cx, Empty, ErrorText, Input, PageHeader } from "../../components/ui";
import { fmtCost, IngredientSelect, useIngredients } from "./stockShared";
import { t } from "../../lib/i18n";

type EditLine = { variantId: string | null; ingredientId: string; qty: string };

const useRecipes = () =>
  useQuery({ queryKey: ["stock", "recipes"], queryFn: () => api.get<{ lines: RecipeLineRow[] }>("/stock/recipes").then((r) => r.lines) });

const costOf = (lines: { ingredientId: string; qty: number }[], ings: Ingredient[]) =>
  lines.reduce((s, l) => s + l.qty * (ings.find((i) => i.id === l.ingredientId)?.avgCost ?? 0), 0);

function FoodCostBadge({ cost, price }: { cost: number; price: number }) {
  if (!cost) return <Badge>{t("ยังไม่มีสูตร")}</Badge>;
  const pct = price ? (cost / price) * 100 : 0;
  return <Badge tone={pct > 45 ? "danger" : pct > 35 ? "warn" : "ok"}>{t("ต้นทุน")}{" "}{pct.toFixed(0)}%</Badge>;
}

export function RecipesPage() {
  const { data: menu } = useMenu();
  const { data: ingredients } = useIngredients();
  const { data: lines } = useRecipes();
  const [tab, setTab] = useState<"products" | "modifiers">("products");
  const [productId, setProductId] = useState<string | null>(null);
  const [modifierId, setModifierId] = useState<string | null>(null);

  if (!menu || !ingredients || !lines) return null;
  const product = menu.products.find((p) => p.id === productId) ?? null;
  const modifiers = menu.modifierGroups.flatMap((g) => g.modifiers.map((m) => ({ ...m, groupName: g.name })));
  const modifier = modifiers.find((m) => m.id === modifierId) ?? null;

  return (
    <>
      <PageHeader title={t("สูตรอาหาร (ตัดสต็อก)")} />
      {!ingredients.length && <Empty>{t("เพิ่มวัตถุดิบที่หน้า “สต็อกวัตถุดิบ” ก่อน แล้วค่อยกลับมาตั้งสูตร")}</Empty>}
      {ingredients.length > 0 && (
        <>
          <div className="mb-4 flex gap-2">
            {(
              [
                ["products", t("เมนู")],
                ["modifiers", t("ตัวเลือกเสริม")],
              ] as const
            ).map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} className={cx("h-10 rounded-full px-4", tab === k ? "bg-fg text-bg" : "border border-line bg-surface")}>
                {l}
              </button>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
            <ul className="max-h-[70vh] divide-y divide-line overflow-auto rounded-xl border border-line bg-surface">
              {tab === "products"
                ? menu.products.map((p) => {
                    const base = lines.filter((l) => l.productId === p.id && !l.variantId);
                    return (
                      <li key={p.id}>
                        <button onClick={() => setProductId(p.id)} className={cx("w-full p-3 text-left hover:bg-surface-2", productId === p.id && "bg-surface-2")}>
                          <div className="font-medium">{p.name}</div>
                          <div className="mt-1 flex items-center gap-2 text-xs text-muted">
                            {baht(p.price)} <FoodCostBadge cost={costOf(base, ingredients)} price={p.price} />
                          </div>
                        </button>
                      </li>
                    );
                  })
                : modifiers.map((m) => (
                    <li key={m.id}>
                      <button onClick={() => setModifierId(m.id)} className={cx("w-full p-3 text-left hover:bg-surface-2", modifierId === m.id && "bg-surface-2")}>
                        <div className="font-medium">{m.name}</div>
                        <div className="text-xs text-muted">
                          {m.groupName} · {lines.some((l) => l.modifierId === m.id) ? t("มีสูตร") : t("ไม่ตัดสต็อก")}
                        </div>
                      </button>
                    </li>
                  ))}
            </ul>

            {tab === "products" &&
              (product ? (
                <ProductRecipe key={product.id} product={product} ingredients={ingredients} initial={lines.filter((l) => l.productId === product.id)} />
              ) : (
                <Empty>{t("เลือกเมนูทางซ้ายเพื่อตั้งสูตร")}</Empty>
              ))}
            {tab === "modifiers" &&
              (modifier ? (
                <ModifierRecipe key={modifier.id} modifier={modifier} ingredients={ingredients} initial={lines.filter((l) => l.modifierId === modifier.id)} />
              ) : (
                <Empty>{t("เลือกตัวเลือก เช่น “เพิ่มไข่” เพื่อกำหนดว่าตัดวัตถุดิบอะไรเพิ่ม")}</Empty>
              ))}
          </div>
        </>
      )}
    </>
  );
}

function LinesEditor({ lines, setLines, ingredients, variantId }: { lines: EditLine[]; setLines: (l: EditLine[]) => void; ingredients: Ingredient[]; variantId: string | null }) {
  const mine = lines.map((l, i) => ({ l, i })).filter(({ l }) => l.variantId === variantId);
  const update = (i: number, patch: Partial<EditLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div className="space-y-2">
      {mine.map(({ l, i }) => {
        const ing = ingredients.find((x) => x.id === l.ingredientId);
        return (
          <div key={i} className="flex gap-2">
            <div className="flex-1">
              <IngredientSelect value={l.ingredientId} onChange={(id) => update(i, { ingredientId: id })} ingredients={ingredients} />
            </div>
            <div className="relative w-32">
              <Input type="number" min={0} step="any" value={l.qty} onChange={(e) => update(i, { qty: e.target.value })} className="pr-10" />
              <span className="pointer-events-none absolute right-2 top-2.5 text-xs text-muted">{ing?.unit}</span>
            </div>
            <span className="hidden w-20 self-center text-right text-xs text-muted tabular-nums sm:block">{ing ? fmtCost(Number(l.qty || 0) * ing.avgCost) : ""}</span>
            <Button type="button" variant="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={t("ลบ")}>
              ✕
            </Button>
          </div>
        );
      })}
      <Button type="button" variant="secondary" size="sm" onClick={() => setLines([...lines, { variantId, ingredientId: "", qty: "" }])}>
        {t("+ เพิ่มวัตถุดิบ")}
      </Button>
    </div>
  );
}

const toEdit = (rows: RecipeLineRow[]): EditLine[] => rows.map((l) => ({ variantId: l.variantId, ingredientId: l.ingredientId, qty: String(l.qty) }));
const toSave = (rows: EditLine[]) => rows.filter((l) => l.ingredientId && Number(l.qty) > 0).map((l) => ({ variantId: l.variantId, ingredientId: l.ingredientId, qty: Number(l.qty) }));

function useSaveRecipe(path: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (lines: ReturnType<typeof toSave>) => api.put(path, { lines }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["stock", "recipes"] }),
  });
}

function ProductRecipe({ product, ingredients, initial }: { product: Product; ingredients: Ingredient[]; initial: RecipeLineRow[] }) {
  const [lines, setLines] = useState<EditLine[]>(() => toEdit(initial));
  const save = useSaveRecipe(`/stock/recipes/products/${product.id}`);
  const parsed = useMemo(() => toSave(lines), [lines]);
  const baseCost = costOf(parsed.filter((l) => !l.variantId), ingredients);

  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{product.name}</h2>
          <p className="text-sm text-muted">{t("ขายเมื่อไหร่ ระบบตัดวัตถุดิบตามนี้ต่อ 1 ที่")}</p>
        </div>
        <div className="text-right text-sm">
          <div>
            {t("ต้นทุน")}{" "}<b className="tabular-nums">{fmtCost(baseCost)}</b>{" "}{t("/ ราคา")}{" "}{baht(product.price)}
          </div>
          <FoodCostBadge cost={baseCost} price={product.price} />
        </div>
      </div>

      <section>
        <h3 className="mb-2 font-medium">{t("สูตรหลัก")}</h3>
        <LinesEditor lines={lines} setLines={setLines} ingredients={ingredients} variantId={null} />
      </section>

      {product.variants.map((v) => {
        const extra = costOf(parsed.filter((l) => l.variantId === v.id), ingredients);
        return (
          <section key={v.id} className="rounded-lg border border-line p-3">
            <h3 className="mb-2 font-medium">
              {t("ใช้เพิ่มเมื่อเลือก “")}{v.name}”{" "}
              <span className="text-sm font-normal text-muted">
                {t("(ต้นทุนรวม")}{" "}{fmtCost(baseCost + extra)}{" "}{t("/ ราคา")}{" "}{baht(product.price + v.priceDelta)})
              </span>
            </h3>
            <LinesEditor lines={lines} setLines={setLines} ingredients={ingredients} variantId={v.id} />
          </section>
        );
      })}

      <div className="flex items-center justify-end gap-3">
        <ErrorText error={save.error} />
        {save.isSuccess && <span className="text-sm text-ok">{t("บันทึกแล้ว")}</span>}
        <Button loading={save.isPending} onClick={() => save.mutate(parsed)}>
          {t("บันทึกสูตร")}
        </Button>
      </div>
    </Card>
  );
}

function ModifierRecipe({ modifier, ingredients, initial }: { modifier: Modifier & { groupName: string }; ingredients: Ingredient[]; initial: RecipeLineRow[] }) {
  const [lines, setLines] = useState<EditLine[]>(() => toEdit(initial));
  const save = useSaveRecipe(`/stock/recipes/modifiers/${modifier.id}`);
  const parsed = toSave(lines);
  return (
    <Card className="space-y-5 p-5">
      <div>
        <h2 className="text-lg font-semibold">{modifier.name}</h2>
        <p className="text-sm text-muted">
          {modifier.groupName}{" "}{t("· ตัดวัตถุดิบเพิ่มทุกครั้งที่ลูกค้าเลือก ไม่ว่าจะเป็นเมนูไหน · ต้นทุน")}{" "}{fmtCost(costOf(parsed, ingredients))}
          {modifier.priceDelta > 0 && t(" / ราคา +{0}", baht(modifier.priceDelta))}
        </p>
      </div>
      <LinesEditor lines={lines} setLines={setLines} ingredients={ingredients} variantId={null} />
      <div className="flex items-center justify-end gap-3">
        <ErrorText error={save.error} />
        {save.isSuccess && <span className="text-sm text-ok">{t("บันทึกแล้ว")}</span>}
        <Button loading={save.isPending} onClick={() => save.mutate(parsed.map((l) => ({ ...l, variantId: null })))}>
          {t("บันทึก")}
        </Button>
      </div>
    </Card>
  );
}
