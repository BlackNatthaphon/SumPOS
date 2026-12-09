import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toSatang } from "../../../shared/money";
import { api } from "../../lib/api";
import { useMenu, useSettings } from "../../lib/queries";
import { baht } from "../../lib/format";
import type { Category, ModifierGroup, Product } from "../../lib/types";
import { Badge, Button, cx, Empty, ErrorText, Field, Input, Modal, PageHeader, Select } from "../../components/ui";
import { t } from "../../lib/i18n";
import { ImportModal, parseBaht } from "../../components/ImportModal";
import { resizeImage } from "../../lib/image";
import { confirmThen } from "../../components/Dialogs";

type Tab = "products" | "categories" | "modifiers";
const bahtStr = (satang: number) => String(satang / 100);

function useSave(onDone: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ method, path, body }: { method: "post" | "put" | "del"; path: string; body?: unknown }) =>
      method === "del" ? api.del(path) : api[method](path, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["menu"] });
      onDone();
    },
  });
}

export function MenuPage() {
  const { data: menu } = useMenu();
  const [tab, setTab] = useState<Tab>("products");
  const [editProduct, setEditProduct] = useState<Product | "new" | null>(null);
  const [editCategory, setEditCategory] = useState<Category | "new" | null>(null);
  const [editGroup, setEditGroup] = useState<ModifierGroup | "new" | null>(null);
  // false = closed; a string opens the import preview with those rows (from the AI photo scan)
  const [importing, setImporting] = useState<string | false>(false);
  const { data: settings } = useSettings();
  const photoRef = useRef<HTMLInputElement>(null);
  const scan = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("photo", file);
      return api.post<{ items: { category: string | null; name: string; nameEn: string | null; price: number }[] }>("/menu/scan", fd);
    },
    // tab-separated in the template's column order: category, name, English name, price
    onSuccess: (r) => setImporting(r.items.map((i) => [i.category ?? "", i.name, i.nameEn ?? "", String(i.price)].join("\t")).join("\n")),
  });
  const qc = useQueryClient();

  const addLabel = { products: t("เพิ่มเมนู"), categories: t("เพิ่มหมวดหมู่"), modifiers: t("เพิ่มกลุ่มตัวเลือก") }[tab];
  const onAdd = () => (tab === "products" ? setEditProduct("new") : tab === "categories" ? setEditCategory("new") : setEditGroup("new"));

  return (
    <>
      <PageHeader
        title={t("เมนูอาหาร")}
        actions={
          <>
            {settings?.features?.ai && (
              <>
                <input
                  ref={photoRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) scan.mutate(f);
                    e.target.value = "";
                  }}
                />
                <Button variant="secondary" loading={scan.isPending} onClick={() => photoRef.current?.click()}>
                  {t("📷 อ่านเมนูจากรูป (AI)")}
                </Button>
              </>
            )}
            <Button variant="secondary" onClick={() => setImporting("")}>
              {t("นำเข้าจาก Excel")}
            </Button>
            <Button onClick={onAdd}>{addLabel}</Button>
          </>
        }
      />
      <ErrorText error={scan.error} />
      {importing !== false && (
        <ImportModal
          initialText={importing}
          title={t("นำเข้าเมนูจาก Excel / CSV")}
          templateName="menu-template.csv"
          endpoint="/menu/import"
          columns={[
            { key: "category", label: t("หมวดหมู่"), example: t("เครื่องดื่ม") },
            { key: "name", label: t("ชื่อเมนู"), required: true, example: t("ชาไทยเย็น") },
            { key: "nameEn", label: t("ชื่อภาษาอังกฤษ"), example: "Iced Thai tea" },
            { key: "price", label: t("ราคา"), required: true, example: "45" },
            { key: "sku", label: "SKU", example: "D001" },
            { key: "station", label: t("ส่งไป (ครัว/บาร์)"), example: t("บาร์") },
          ]}
          toRow={(r) => {
            const price = parseBaht(r.price);
            if (price === null) return t("ราคาไม่ถูกต้อง");
            const st = r.station.trim().toLowerCase();
            return {
              category: r.category || null,
              name: r.name,
              nameEn: r.nameEn || null,
              price,
              sku: r.sku || null,
              // "bar" or the word for bar in the UI language goes to the bar, anything else to the kitchen
              station: !st ? null : st === "bar" || st === t("บาร์").toLowerCase() ? "bar" : "kitchen",
            };
          }}
          onClose={() => setImporting(false)}
          onDone={() => qc.invalidateQueries({ queryKey: ["menu"] })}
        />
      )}
      <div className="mb-4 flex gap-2">
        {(
          [
            ["products", t("เมนู")],
            ["categories", t("หมวดหมู่")],
            ["modifiers", t("ตัวเลือกเสริม")],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cx("h-10 rounded-full px-4", tab === k ? "bg-fg text-bg" : "border border-line bg-surface")}>
            {l}
          </button>
        ))}
      </div>

      {menu && tab === "products" && (
        <List
          empty={t("ยังไม่มีเมนู")}
          rows={menu.products.map((p) => ({
            key: p.id,
            image: p.imageUrl ?? undefined,
            title: [p.recommended && "⭐", p.bestSellerRank && "🔥", p.isService && "🛎️", p.name].filter(Boolean).join(" "),
            tag: p.soldOut ? t("หมด") : undefined,
            sub: [p.nameEn, menu.categories.find((c) => c.id === p.categoryId)?.name ?? t("ไม่มีหมวด"), p.variants.length ? t("{0} แบบ", p.variants.length) : null].filter(Boolean).join(" · "),
            right: baht(p.price),
            inactive: !p.active,
            onClick: () => setEditProduct(p),
          }))}
        />
      )}
      {menu && tab === "categories" && (
        <List
          empty={t("ยังไม่มีหมวดหมู่")}
          rows={menu.categories.map((c) => ({
            key: c.id,
            title: c.name,
            sub: c.station === "bar" ? t("ส่งไปบาร์") : t("ส่งไปครัว"),
            right: t("{0} เมนู", menu.products.filter((p) => p.categoryId === c.id).length),
            inactive: !c.active,
            onClick: () => setEditCategory(c),
          }))}
        />
      )}
      {menu && tab === "modifiers" && (
        <List
          empty={t("ยังไม่มีกลุ่มตัวเลือก")}
          rows={menu.modifierGroups.map((g) => ({
            key: g.id,
            title: g.name,
            sub: g.modifiers.map((m) => m.name).join(", "),
            right: g.minSelect > 0 ? t("บังคับเลือก") : t("ไม่บังคับ"),
            onClick: () => setEditGroup(g),
          }))}
        />
      )}

      {menu && editProduct && (
        <ProductForm product={editProduct === "new" ? null : editProduct} categories={menu.categories} groups={menu.modifierGroups} onClose={() => setEditProduct(null)} />
      )}
      {editCategory && <CategoryForm category={editCategory === "new" ? null : editCategory} onClose={() => setEditCategory(null)} />}
      {editGroup && <GroupForm group={editGroup === "new" ? null : editGroup} onClose={() => setEditGroup(null)} />}
    </>
  );
}

function List({
  rows,
  empty,
}: {
  empty: string;
  rows: { key: string; image?: string; title: string; tag?: string; sub?: string; right?: string; inactive?: boolean; onClick: () => void }[];
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const thumbs = rows.some((r) => r.image);
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
      {rows.map((r) => (
        <li key={r.key}>
          <button onClick={r.onClick} className="flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-surface-2">
            {thumbs &&
              (r.image ? (
                <img src={r.image} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="h-12 w-12 shrink-0 rounded-lg bg-surface-2" />
              ))}
            <span className="min-w-0 flex-1">
              <span className="font-medium">{r.title}</span> {r.inactive && <Badge tone="danger">{t("ปิดขาย")}</Badge>} {r.tag && <Badge tone="warn">{r.tag}</Badge>}
              {r.sub && <span className="block truncate text-sm text-muted">{r.sub}</span>}
            </span>
            {r.right && <span className="shrink-0 tabular-nums text-muted">{r.right}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Actions({ save, onDelete }: { save: { isPending: boolean }; onDelete?: () => void }) {
  return (
    <div className="flex gap-2 pt-2">
      {onDelete && (
        <Button type="button" variant="ghost" className="text-danger" onClick={() => confirmThen(t("ยืนยันการลบ?"), () => onDelete(), { danger: true })}>
          {t("ลบ")}
        </Button>
      )}
      <Button type="submit" className="flex-1" loading={save.isPending}>
        {t("บันทึก")}
      </Button>
    </div>
  );
}

function ProductForm({ product, categories, groups, onClose }: { product: Product | null; categories: Category[]; groups: ModifierGroup[]; onClose: () => void }) {
  const save = useSave(onClose);
  const [f, setF] = useState({
    name: product?.name ?? "",
    nameEn: product?.nameEn ?? "",
    categoryId: product?.categoryId ?? categories[0]?.id ?? "",
    price: product ? bahtStr(product.price) : "",
    sku: product?.sku ?? "",
    description: product?.description ?? "",
    recommended: product?.recommended ?? false,
    isService: product?.isService ?? false,
    active: product?.active ?? true,
    variants: product?.variants.map((v) => ({ id: v.id as string | undefined, name: v.name, nameEn: v.nameEn ?? "", priceDelta: bahtStr(v.priceDelta) })) ?? [],
    modifierGroupIds: product?.modifierGroupIds ?? [],
  });

  // photo: a new file waiting to upload, or "remove"; uploaded after the dish is saved (new dishes need an id)
  const [photo, setPhoto] = useState<File | "remove" | null>(null);
  const [preview, setPreview] = useState<string | null>(product?.imageUrl ?? null);
  const photoRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const saveAll = useMutation({
    mutationFn: async () => {
      const body = {
        name: f.name,
        nameEn: f.nameEn.trim() || null,
        description: f.description.trim() || null,
        categoryId: f.categoryId || null,
        price: toSatang(Number(f.price || 0)),
        sku: f.sku.trim() || null,
        recommended: f.recommended,
        isService: f.isService,
        active: f.active,
        variants: f.variants.filter((v) => v.name.trim()).map((v) => ({ id: v.id, name: v.name.trim(), nameEn: v.nameEn.trim() || null, priceDelta: toSatang(Number(v.priceDelta || 0)) })),
        modifierGroupIds: f.modifierGroupIds,
      };
      const id = product ? (await api.put(`/menu/products/${product.id}`, body), product.id) : (await api.post<{ id: string }>("/menu/products", body)).id;
      if (photo === "remove") await api.del(`/menu/products/${id}/image`);
      else if (photo) {
        const fd = new FormData();
        fd.append("file", await resizeImage(photo));
        await api.post(`/menu/products/${id}/image`, fd);
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["menu"] });
      onClose();
    },
  });
  const submit = () => saveAll.mutate();

  return (
    <Modal open onClose={onClose} title={product ? t("แก้ไขเมนู") : t("เพิ่มเมนู")} wide>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex items-center gap-4">
          {preview ? (
            <img src={preview} alt="" className="h-24 w-24 shrink-0 rounded-xl border border-line object-cover" />
          ) : (
            <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-3xl text-muted">{f.name.charAt(0) || "🍽"}</div>
          )}
          <div className="space-y-2">
            <input
              ref={photoRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setPhoto(file);
                  setPreview(URL.createObjectURL(file));
                }
                e.target.value = "";
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => photoRef.current?.click()}>
                {preview ? t("เปลี่ยนรูป") : t("📷 เพิ่มรูปเมนู")}
              </Button>
              {preview && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPhoto(product?.imageUrl ? "remove" : null);
                    setPreview(null);
                  }}
                >
                  {t("ลบรูป")}
                </Button>
              )}
            </div>
            <p className="text-xs text-muted">{t("ถ่ายจากมือถือได้เลย — ระบบย่อรูปให้อัตโนมัติ")}</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("ชื่อเมนู")}>
            <Input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label={t("ชื่อภาษาอังกฤษ")} hint={t("แสดงเมื่อเปลี่ยนเป็น EN — เว้นว่างได้")}>
            <Input value={f.nameEn} onChange={(e) => setF({ ...f, nameEn: e.target.value })} placeholder="Basil pork rice" />
          </Field>
          <Field label={t("หมวดหมู่")}>
            <Select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
              <option value="">{t("— ไม่มี —")}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("ราคา (บาท)")}>
            <Input required type="number" min={0} step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
          </Field>
          <Field label={t("SKU / รหัส (ไม่บังคับ)")}>
            <Input value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} />
          </Field>
          <Field label={t("คำอธิบายสั้นๆ (ไม่บังคับ)")} hint={t("แสดงในเมนู QR และหน้าเว็บร้าน")}>
            <Input value={f.description} maxLength={300} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder={t("เช่น เผ็ดกลาง ใช้หมูสับสด")} />
          </Field>
        </div>
        <label className="flex items-center gap-2 rounded-lg border border-amber-400/60 bg-amber-400/10 p-3">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.recommended} onChange={(e) => setF({ ...f, recommended: e.target.checked })} />
          <span>
            <span className="font-medium">{t("⭐ เมนูแนะนำ")}</span>
            <span className="block text-sm text-muted">{t("ขึ้นป้ายแนะนำและแสดงก่อนในหน้าสั่งอาหาร — ส่วน 🔥 ขายดี ระบบคำนวณให้เองจากยอดขาย 30 วัน")}</span>
          </span>
        </label>
        <label className="flex items-center gap-2 rounded-lg border border-line p-3">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.isService} onChange={(e) => setF({ ...f, isService: e.target.checked })} />
          <span>
            <span className="font-medium">{t("🛎️ เป็นงานบริการ (ไม่ใช่อาหาร)")}</span>
            <span className="block text-sm text-muted">{t("เช่น ค่าเปิดขวด ค่าห้อง VIP ค่าจัดเลี้ยง ค่าส่ง — ไม่ส่งเข้าจอครัว และไม่ตัดสต็อก")}</span>
          </span>
        </label>

        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t("ขนาด / แบบ (เช่น ร้อน/เย็น/ปั่น) — ราคาบวกเพิ่มจากราคาหลัก")}</legend>
          <div className="space-y-2">
            {f.variants.map((v, i) => (
              <div key={i} className="flex gap-2">
                <Input placeholder={t("ชื่อ")} value={v.name} onChange={(e) => setF({ ...f, variants: f.variants.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                <Input placeholder="English" aria-label={t("ชื่อภาษาอังกฤษ")} value={v.nameEn} onChange={(e) => setF({ ...f, variants: f.variants.map((x, j) => (j === i ? { ...x, nameEn: e.target.value } : x)) })} />
                <Input className="w-32" type="number" step="0.01" placeholder={t("+บาท")} value={v.priceDelta} onChange={(e) => setF({ ...f, variants: f.variants.map((x, j) => (j === i ? { ...x, priceDelta: e.target.value } : x)) })} />
                <Button type="button" variant="ghost" onClick={() => setF({ ...f, variants: f.variants.filter((_, j) => j !== i) })} aria-label={t("ลบ")}>
                  ✕
                </Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => setF({ ...f, variants: [...f.variants, { id: undefined, name: "", nameEn: "", priceDelta: "0" }] })}>
              {t("+ เพิ่มแบบ")}
            </Button>
          </div>
        </fieldset>

        {groups.length > 0 && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t("ตัวเลือกเสริม")}</legend>
            <div className="flex flex-wrap gap-3">
              {groups.map((g) => (
                <label key={g.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand"
                    checked={f.modifierGroupIds.includes(g.id)}
                    onChange={(e) =>
                      setF({ ...f, modifierGroupIds: e.target.checked ? [...f.modifierGroupIds, g.id] : f.modifierGroupIds.filter((x) => x !== g.id) })
                    }
                  />
                  {g.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          {t("เปิดขาย")}
        </label>
        <ErrorText error={saveAll.error ?? save.error} />
        <Actions save={{ isPending: saveAll.isPending || save.isPending }} onDelete={product ? () => save.mutate({ method: "del", path: `/menu/products/${product.id}` }) : undefined} />
      </form>
    </Modal>
  );
}

function CategoryForm({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const save = useSave(onClose);
  const [f, setF] = useState({ name: category?.name ?? "", nameEn: category?.nameEn ?? "", station: category?.station ?? "kitchen", sort: category?.sort ?? 0, active: category?.active ?? true });
  return (
    <Modal open onClose={onClose} title={category ? t("แก้ไขหมวดหมู่") : t("เพิ่มหมวดหมู่")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ method: category ? "put" : "post", path: category ? `/menu/categories/${category.id}` : "/menu/categories", body: f });
        }}
      >
        <Field label={t("ชื่อหมวดหมู่")}>
          <Input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t("ชื่อภาษาอังกฤษ")}>
          <Input value={f.nameEn} onChange={(e) => setF({ ...f, nameEn: e.target.value })} placeholder="Drinks" />
        </Field>
        <Field label={t("ส่งออเดอร์ไปที่")}>
          <Select value={f.station} onChange={(e) => setF({ ...f, station: e.target.value as "kitchen" | "bar" })}>
            <option value="kitchen">{t("ครัว")}</option>
            <option value="bar">{t("บาร์เครื่องดื่ม")}</option>
          </Select>
        </Field>
        <Field label={t("ลำดับ")}>
          <Input type="number" value={f.sort} onChange={(e) => setF({ ...f, sort: Number(e.target.value) })} />
        </Field>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          {t("แสดงในหน้าขาย")}
        </label>
        <ErrorText error={save.error} />
        <Actions save={save} onDelete={category ? () => save.mutate({ method: "del", path: `/menu/categories/${category.id}` }) : undefined} />
      </form>
    </Modal>
  );
}

function GroupForm({ group, onClose }: { group: ModifierGroup | null; onClose: () => void }) {
  const save = useSave(onClose);
  const [f, setF] = useState({
    name: group?.name ?? "",
    nameEn: group?.nameEn ?? "",
    minSelect: group?.minSelect ?? 0,
    maxSelect: group?.maxSelect ?? 1,
    modifiers: group?.modifiers.map((m) => ({ id: m.id as string | undefined, name: m.name, nameEn: m.nameEn ?? "", priceDelta: bahtStr(m.priceDelta) })) ?? [{ id: undefined, name: "", nameEn: "", priceDelta: "0" }],
  });
  return (
    <Modal open onClose={onClose} title={group ? t("แก้ไขกลุ่มตัวเลือก") : t("เพิ่มกลุ่มตัวเลือก")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({
            method: group ? "put" : "post",
            path: group ? `/menu/modifier-groups/${group.id}` : "/menu/modifier-groups",
            body: {
              name: f.name,
              nameEn: f.nameEn.trim() || null,
              minSelect: f.minSelect,
              maxSelect: Math.max(f.maxSelect, f.minSelect, 1),
              modifiers: f.modifiers
                .filter((m) => m.name.trim())
                .map((m) => ({ id: m.id, name: m.name.trim(), nameEn: m.nameEn.trim() || null, priceDelta: toSatang(Number(m.priceDelta || 0)) })),
            },
          });
        }}
      >
        <Field label={t("ชื่อกลุ่ม (เช่น ความหวาน, ท็อปปิ้ง)")}>
          <Input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t("ชื่อภาษาอังกฤษ")}>
          <Input value={f.nameEn} onChange={(e) => setF({ ...f, nameEn: e.target.value })} placeholder="Sweetness" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("ต้องเลือกอย่างน้อย")}>
            <Input type="number" min={0} max={20} value={f.minSelect} onChange={(e) => setF({ ...f, minSelect: Number(e.target.value) })} />
          </Field>
          <Field label={t("เลือกได้สูงสุด")}>
            <Input type="number" min={1} max={20} value={f.maxSelect} onChange={(e) => setF({ ...f, maxSelect: Number(e.target.value) })} />
          </Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium">{t("ตัวเลือก")}</legend>
          {f.modifiers.map((m, i) => (
            <div key={i} className="flex gap-2">
              <Input placeholder={t("ชื่อ")} value={m.name} onChange={(e) => setF({ ...f, modifiers: f.modifiers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <Input placeholder="English" aria-label={t("ชื่อภาษาอังกฤษ")} value={m.nameEn} onChange={(e) => setF({ ...f, modifiers: f.modifiers.map((x, j) => (j === i ? { ...x, nameEn: e.target.value } : x)) })} />
              <Input className="w-28" type="number" step="0.01" placeholder={t("+บาท")} value={m.priceDelta} onChange={(e) => setF({ ...f, modifiers: f.modifiers.map((x, j) => (j === i ? { ...x, priceDelta: e.target.value } : x)) })} />
              <Button type="button" variant="ghost" onClick={() => setF({ ...f, modifiers: f.modifiers.filter((_, j) => j !== i) })} aria-label={t("ลบ")}>
                ✕
              </Button>
            </div>
          ))}
          <Button type="button" variant="secondary" size="sm" onClick={() => setF({ ...f, modifiers: [...f.modifiers, { id: undefined, name: "", nameEn: "", priceDelta: "0" }] })}>
            {t("+ เพิ่มตัวเลือก")}
          </Button>
        </fieldset>
        <ErrorText error={save.error} />
        <Actions save={save} onDelete={group ? () => save.mutate({ method: "del", path: `/menu/modifier-groups/${group.id}` }) : undefined} />
      </form>
    </Modal>
  );
}
