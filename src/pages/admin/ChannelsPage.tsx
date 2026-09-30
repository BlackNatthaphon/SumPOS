import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { channelUnitPrice, type ChannelPricing } from "../../../shared/pricing";
import { toSatang } from "../../../shared/money";
import { api } from "../../lib/api";
import { useChannels, useMenu } from "../../lib/queries";
import { baht, CHANNEL_LABEL } from "../../lib/format";
import type { Channel, ChannelType } from "../../lib/types";
import { Badge, Button, cx, ErrorText, Field, Input, Modal, PageHeader, Select } from "../../components/ui";
import { ln, t } from "../../lib/i18n";
import { DeliveryLogo } from "../../components/DeliveryLogo";

// satang steps a price is rounded up to
const ROUND_OPTIONS = [0, 100, 500, 1000];
const roundLabel = (step: number) => (step ? t("ปัดขึ้นเป็น {0} บาท", step / 100) : t("ไม่ปัด"));

export function ChannelsPage() {
  const { data: channels } = useChannels();
  const [edit, setEdit] = useState<Channel | "new" | null>(null);
  const [pricing, setPricing] = useState<Channel | null>(null);
  return (
    <>
      <PageHeader title={t("ช่องทางขาย")} actions={<Button onClick={() => setEdit("new")}>{t("เพิ่มช่องทาง")}</Button>} />
      <p className="mb-4 text-sm text-muted">{t("ตั้งค่า GP ของแอป Delivery เพื่อให้รายงานคำนวณกำไรสุทธิได้ถูกต้อง")}</p>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {channels?.map((c) => {
          const fixed = Object.keys(c.prices ?? {}).length;
          return (
            <li key={c.id} className="flex flex-wrap items-center gap-3 p-3">
              <button onClick={() => setEdit(c)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                {c.type === "delivery" && <DeliveryLogo name={c.name} />}
                <span className="min-w-0">
                  <span className="font-medium">{c.name}</span> <Badge>{CHANNEL_LABEL[c.type]}</Badge> {!c.active && <Badge tone="danger">{t("ปิด")}</Badge>}
                  {c.type === "delivery" && (
                    <span className="block text-sm text-muted">
                      GP {c.gpRate / 100}%
                      {" · "}
                      {c.priceMarkup ? t("ราคาบนแอป +{0}%", c.priceMarkup / 100) : t("ราคาเท่าหน้าร้าน")}
                      {fixed > 0 && ` · ${t("ตั้งราคาเอง {0} เมนู", fixed)}`}
                    </span>
                  )}
                </span>
              </button>
              {c.type === "delivery" && (
                <Button variant="secondary" size="sm" onClick={() => setPricing(c)}>
                  {t("ราคาเมนูบนแอป")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {edit && <ChannelForm channel={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
      {pricing && <PriceList channel={pricing} onClose={() => setPricing(null)} />}
    </>
  );
}

function ChannelForm({ channel, onClose }: { channel: Channel | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: channel?.name ?? "",
    type: channel?.type ?? ("delivery" as ChannelType),
    gp: channel ? String(channel.gpRate / 100) : "30",
    markup: channel ? String((channel.priceMarkup ?? 0) / 100) : "0",
    round: channel?.priceRound ?? 0,
    sort: channel?.sort ?? 10,
    active: channel?.active ?? true,
  });
  const delivery = f.type === "delivery";
  const m = useMutation({
    mutationFn: () => {
      const body = {
        name: f.name,
        type: f.type,
        gpRate: delivery ? Math.round(Number(f.gp || 0) * 100) : 0,
        priceMarkup: delivery ? Math.round(Number(f.markup || 0) * 100) : 0,
        priceRound: delivery ? f.round : 0,
        sort: f.sort,
        active: f.active,
      };
      return channel ? api.put(`/channels/${channel.id}`, body) : api.post("/channels", body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["channels"] });
      onClose();
    },
  });
  // e.g. "เมนู 60 บาท → บนแอป 72 บาท"
  const example = channelUnitPrice({ priceMarkup: Math.round(Number(f.markup || 0) * 100), priceRound: f.round }, "", 6000);
  return (
    <Modal open onClose={onClose} title={channel ? t("แก้ไขช่องทาง") : t("เพิ่มช่องทาง")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label={t("ชื่อ")} hint={delivery ? t("ใช้ชื่อแอป เช่น LINE MAN, Grab, ShopeeFood — ระบบจะใส่สีและโลโก้ให้") : undefined}>
          <Input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t("ประเภท")}>
          <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as ChannelType })} disabled={!!channel}>
            {Object.entries(CHANNEL_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        {delivery && (
          <>
            <Field label="GP (%)">
              <Input type="number" min={0} max={100} step="0.01" value={f.gp} onChange={(e) => setF({ ...f, gp: e.target.value })} />
            </Field>
            <fieldset className="space-y-3 rounded-lg border border-line p-3">
              <legend className="px-1 text-sm font-medium">{t("ราคาเมนูบนแอป")}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("บวกเพิ่มจากราคาหน้าร้าน (%)")}>
                  <Input type="number" min={0} max={200} step="0.01" value={f.markup} onChange={(e) => setF({ ...f, markup: e.target.value })} />
                </Field>
                <Field label={t("ปัดราคา")}>
                  <Select value={f.round} onChange={(e) => setF({ ...f, round: Number(e.target.value) })}>
                    {ROUND_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {roundLabel(r)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <p className="text-sm text-muted">{t("ตัวอย่าง: เมนู {0} → บนแอป {1} · ตั้งราคาเองรายเมนูได้ที่ปุ่ม “ราคาเมนูบนแอป”", baht(6000), baht(example))}</p>
            </fieldset>
          </>
        )}
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          {t("เปิดใช้งาน")}
        </label>
        <ErrorText error={m.error} />
        <Button type="submit" className="w-full" loading={m.isPending}>
          {t("บันทึก")}
        </Button>
      </form>
    </Modal>
  );
}

/** Every dish with its price on the app; type a price to fix it, leave empty to follow the markup. */
function PriceList({ channel, onClose }: { channel: Channel; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: menu } = useMenu();
  const [q, setQ] = useState("");
  const [fixed, setFixed] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(channel.prices ?? {}).map(([id, p]) => [id, String(p / 100)])),
  );
  const auto: ChannelPricing = { priceMarkup: channel.priceMarkup ?? 0, priceRound: channel.priceRound ?? 0 };
  const products = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (menu?.products ?? []).filter((p) => p.active && (!needle || p.name.toLowerCase().includes(needle) || !!p.nameEn?.toLowerCase().includes(needle)));
  }, [menu, q]);

  const save = useMutation({
    mutationFn: () =>
      api.put(`/channels/${channel.id}/prices`, {
        prices: Object.entries(fixed)
          .filter(([, v]) => v.trim() !== "" && Number(v) >= 0)
          .map(([productId, v]) => ({ productId, price: toSatang(Number(v)) })),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["channels"] });
      onClose();
    },
  });
  // fill every empty box with the markup price, as a starting point to edit
  const fillAll = () =>
    setFixed((cur) => ({ ...Object.fromEntries(products.map((p) => [p.id, String(channelUnitPrice(auto, p.id, p.price) / 100)])), ...Object.fromEntries(Object.entries(cur).filter(([, v]) => v.trim())) }));

  return (
    <Modal open onClose={onClose} title={t("ราคาเมนูบน {0}", channel.name)} wide>
      <p className="mb-3 text-sm text-muted">
        {t("ช่องว่าง = ใช้ราคาอัตโนมัติ ({0}) · ใส่ตัวเลข = ใช้ราคานั้นบนแอปนี้ ขนาด/ตัวเลือกเสริมจะบวกเพิ่มตาม % เดียวกัน", channel.priceMarkup ? `+${channel.priceMarkup / 100}%` : t("เท่าหน้าร้าน"))}
      </p>
      <div className="mb-3 flex flex-wrap gap-2">
        <Input className="max-w-xs flex-1" type="search" placeholder={t("ค้นหาเมนู")} value={q} onChange={(e) => setQ(e.target.value)} />
        <Button type="button" variant="secondary" size="sm" className="h-10" onClick={fillAll}>
          {t("เติมราคาอัตโนมัติทุกช่อง")}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-10" onClick={() => setFixed({})}>
          {t("ล้างทั้งหมด")}
        </Button>
      </div>
      <div className="max-h-[55vh] overflow-auto rounded-lg border border-line">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface-2 text-left text-muted">
            <tr>
              <th className="p-2 font-medium">{t("เมนู")}</th>
              <th className="p-2 text-right font-medium">{t("หน้าร้าน")}</th>
              <th className="p-2 text-right font-medium">{t("อัตโนมัติ")}</th>
              <th className="w-32 p-2 text-right font-medium">{t("ราคาบนแอป")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {products.map((p) => {
              const v = fixed[p.id] ?? "";
              return (
                <tr key={p.id}>
                  <td className="p-2">{ln(p)}</td>
                  <td className="p-2 text-right tabular-nums text-muted">{baht(p.price)}</td>
                  <td className={cx("p-2 text-right tabular-nums", v.trim() ? "text-muted line-through" : "font-medium")}>{baht(channelUnitPrice(auto, p.id, p.price))}</td>
                  <td className="p-1">
                    <Input
                      className="h-9 text-right tabular-nums"
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      aria-label={t("ราคาบนแอป")}
                      value={v}
                      onChange={(e) => setFixed({ ...fixed, [p.id]: e.target.value })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ErrorText error={save.error} />
      <Button className="mt-4 w-full" loading={save.isPending} onClick={() => save.mutate()}>
        {t("บันทึกราคา")}
      </Button>
    </Modal>
  );
}
