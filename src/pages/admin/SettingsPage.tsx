import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isValidPromptPayId } from "../../../shared/promptpay";
import { api } from "../../lib/api";
import { useSettings } from "../../lib/queries";
import { applyTheme } from "../../lib/theme";
import { APP_BASE } from "../../lib/tenant";
import type { Settings } from "../../lib/types";
import { Button, Card, cx, ErrorText, Field, Input, PageHeader, Select } from "../../components/ui";
import { t } from "../../lib/i18n";

const PRESETS = ["#0f766e", "#2563eb", "#7c3aed", "#db2777", "#dc2626", "#ea580c", "#ca8a04", "#16a34a", "#18181b"];

export function SettingsPage() {
  const { data: settings } = useSettings();
  if (!settings) return null;
  return <SettingsForm initial={settings} />;
}

function SettingsForm({ initial }: { initial: Settings }) {
  const qc = useQueryClient();
  const [f, setF] = useState(initial);
  const [saved, setSaved] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => {
    setSaved(false);
    setF((cur) => ({ ...cur, [k]: v }));
  };

  // live preview of theme; restore saved theme when leaving without saving
  useEffect(() => applyTheme({ primaryColor: f.primaryColor, themeMode: f.themeMode }), [f.primaryColor, f.themeMode]);
  useEffect(() => () => {
    const it = qc.getQueryData<{ primaryColor: string; themeMode: Settings["themeMode"] }>(["public-tenant"]);
    if (it) applyTheme({ primaryColor: it.primaryColor, themeMode: it.themeMode });
  }, [qc]);

  const refreshBranding = () => {
    qc.invalidateQueries({ queryKey: ["settings"] });
    qc.invalidateQueries({ queryKey: ["public-tenant"] });
  };

  const save = useMutation({
    mutationFn: () => {
      const { logoUrl: _logo, ...rest } = f;
      const nullIfEmpty = (s: string | null) => (s?.trim() ? s.trim() : null);
      return api.put("/settings", {
        ...rest,
        address: nullIfEmpty(f.address),
        phone: nullIfEmpty(f.phone),
        taxId: nullIfEmpty(f.taxId),
        receiptHeader: nullIfEmpty(f.receiptHeader),
        receiptFooter: nullIfEmpty(f.receiptFooter),
        promptpayId: nullIfEmpty(f.promptpayId),
      });
    },
    onSuccess: () => {
      setSaved(true);
      refreshBranding();
    },
  });

  const upload = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      return api.post<{ logoUrl: string }>("/settings/logo", fd);
    },
    onSuccess: (r) => {
      setF((cur) => ({ ...cur, logoUrl: r.logoUrl }));
      refreshBranding();
    },
  });
  const removeLogo = useMutation({
    mutationFn: () => api.del("/settings/logo"),
    onSuccess: () => {
      setF((cur) => ({ ...cur, logoUrl: null }));
      refreshBranding();
    },
  });

  const ppInvalid = !!f.promptpayId?.trim() && !isValidPromptPayId(f.promptpayId);

  return (
    <>
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <PageHeader title={t("ตั้งค่าร้าน")} />
      <div className="space-y-5">
        <Section title={t("แบรนด์ร้าน")} desc={t("ที่อยู่เว็บ: {0}{1}", location.host, APP_BASE)}>
          <div className="flex items-center gap-4">
            {f.logoUrl ? (
              <img src={f.logoUrl} alt={t("โลโก้")} className="h-20 w-20 rounded-xl border border-line object-contain" />
            ) : (
              <div className="flex h-20 w-20 items-center justify-center rounded-xl bg-brand text-3xl font-bold text-brand-fg">{f.shopName.charAt(0)}</div>
            )}
            <div className="space-y-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) upload.mutate(file);
                  e.target.value = "";
                }}
              />
              <div className="flex gap-2">
                <Button type="button" variant="secondary" size="sm" loading={upload.isPending} onClick={() => fileRef.current?.click()}>
                  {t("อัปโหลดโลโก้")}
                </Button>
                {f.logoUrl && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => removeLogo.mutate()}>
                    {t("ลบ")}
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted">{t("PNG, JPG หรือ WEBP ไม่เกิน 2MB แนะนำภาพสี่เหลี่ยมจัตุรัส")}</p>
              <ErrorText error={upload.error} />
            </div>
          </div>
          <Field label={t("ชื่อร้าน")}>
            <Input required value={f.shopName} onChange={(e) => set("shopName", e.target.value)} />
          </Field>
          <Field label={t("สีหลักของร้าน")}>
            <div className="flex flex-wrap items-center gap-2">
              {PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => set("primaryColor", c)}
                  aria-label={c}
                  className={cx("h-9 w-9 rounded-full border-2", f.primaryColor === c ? "border-fg" : "border-transparent")}
                  style={{ background: c }}
                />
              ))}
              <input type="color" value={f.primaryColor} onChange={(e) => set("primaryColor", e.target.value)} className="h-9 w-12 cursor-pointer rounded border border-line bg-transparent" aria-label={t("เลือกสีเอง")} />
            </div>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("โหมดสี")}>
              <Select value={f.themeMode} onChange={(e) => set("themeMode", e.target.value as Settings["themeMode"])}>
                <option value="system">{t("ตามอุปกรณ์")}</option>
                <option value="light">{t("สว่าง")}</option>
                <option value="dark">{t("มืด")}</option>
              </Select>
            </Field>
            <Field label={t("ภาษา")}>
              <Select value={f.language} onChange={(e) => set("language", e.target.value as Settings["language"])}>
                <option value="th">{t("ไทย")}</option>
                <option value="en">English</option>
              </Select>
            </Field>
          </div>
        </Section>

        <Section title={t("ข้อมูลบนใบเสร็จ")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("ที่อยู่")}>
              <Input value={f.address ?? ""} onChange={(e) => set("address", e.target.value)} />
            </Field>
            <Field label={t("เบอร์โทร")}>
              <Input value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} />
            </Field>
            <Field label={t("ข้อความหัวใบเสร็จ")}>
              <Input value={f.receiptHeader ?? ""} onChange={(e) => set("receiptHeader", e.target.value)} />
            </Field>
            <Field label={t("ข้อความท้ายใบเสร็จ")}>
              <Input value={f.receiptFooter ?? ""} onChange={(e) => set("receiptFooter", e.target.value)} placeholder={t("ขอบคุณที่ใช้บริการ")} />
            </Field>
          </div>
        </Section>

        <Section title={t("ภาษีและค่าบริการ")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="VAT">
              <Select value={f.vatMode} onChange={(e) => set("vatMode", e.target.value as Settings["vatMode"])}>
                <option value="none">{t("ไม่จด VAT")}</option>
                <option value="included">{t("ราคารวม VAT แล้ว")}</option>
                <option value="excluded">{t("บวก VAT เพิ่มจากราคา")}</option>
              </Select>
            </Field>
            <Field label={t("อัตรา VAT (%)")}>
              <Input type="number" min={0} max={100} step="0.01" disabled={f.vatMode === "none"} value={f.vatRate / 100} onChange={(e) => set("vatRate", Math.round(Number(e.target.value) * 100))} />
            </Field>
            <Field label={t("เลขประจำตัวผู้เสียภาษี")}>
              <Input inputMode="numeric" value={f.taxId ?? ""} onChange={(e) => set("taxId", e.target.value)} />
            </Field>
            <Field label={t("Service charge (%) — ทานที่ร้านเท่านั้น")}>
              <Input type="number" min={0} max={100} step="0.01" value={f.serviceChargeRate / 100} onChange={(e) => set("serviceChargeRate", Math.round(Number(e.target.value) * 100))} />
            </Field>
          </div>
        </Section>

        <Section title={t("รับชำระเงิน")}>
          <Field label="PromptPay ID" hint={ppInvalid ? <span className="text-danger">{t("ต้องเป็นเบอร์มือถือ 10 หลัก หรือเลขบัตร/ผู้เสียภาษี 13 หลัก")}</span> : t("ใช้สร้าง QR ตามยอดบิลอัตโนมัติ")}>
            <Input inputMode="numeric" value={f.promptpayId ?? ""} onChange={(e) => set("promptpayId", e.target.value)} placeholder="08x-xxx-xxxx" />
          </Field>
        </Section>

        <Section title={t("สต็อก")}>
          <Field label={t("ตัดสต็อกวัตถุดิบเมื่อ")} hint={t("ตามสูตรที่ตั้งไว้ในหน้า “สูตรอาหาร” — ยกเลิกรายการ/บิลแล้วระบบคืนสต็อกให้")}>
            <Select value={f.stockDeductOn} onChange={(e) => set("stockDeductOn", e.target.value as Settings["stockDeductOn"])}>
              <option value="pay">{t("ชำระเงิน")}</option>
              <option value="send">{t("ส่งเข้าครัว")}</option>
            </Select>
          </Field>
        </Section>

        <Section title={t("QR สั่งอาหารที่โต๊ะ")} desc={t("พิมพ์ QR ของแต่ละโต๊ะได้ที่หน้า “โต๊ะ”")}>
          <Field label={t("เมื่อลูกค้าสั่งผ่าน QR")}>
            <Select value={f.qrMode} onChange={(e) => set("qrMode", e.target.value as Settings["qrMode"])}>
              <option value="auto">{t("ส่งเข้าครัวทันที")}</option>
              <option value="confirm">{t("รอพนักงานกดยืนยันก่อน")}</option>
              <option value="off">{t("ปิดการสั่งผ่าน QR")}</option>
            </Select>
          </Field>
        </Section>

        <Section title={t("สะสมแต้มสมาชิก")}>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.loyaltyEnabled} onChange={(e) => set("loyaltyEnabled", e.target.checked)} />
            {t("เปิดระบบสะสมแต้ม")}
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("ได้ 1 แต้มทุกๆ (บาท)")}>
              <Input type="number" min={1} disabled={!f.loyaltyEnabled} value={f.loyaltyEarnBaht} onChange={(e) => set("loyaltyEarnBaht", Math.max(1, Math.round(Number(e.target.value))))} />
            </Field>
            <Field label={t("1 แต้มแลกเป็นส่วนลด (บาท)")}>
              <Input type="number" min={0.01} step="0.01" disabled={!f.loyaltyEnabled} value={f.loyaltyPointValue / 100} onChange={(e) => set("loyaltyPointValue", Math.max(1, Math.round(Number(e.target.value) * 100)))} />
            </Field>
          </div>
          {f.loyaltyEnabled && (
            <p className="text-sm text-muted">
              {t("คืนกลับให้ลูกค้าประมาณ {0}% ของยอดซื้อ", ((f.loyaltyPointValue / 100 / f.loyaltyEarnBaht) * 100).toFixed(1))}
            </p>
          )}
        </Section>
      </div>

      <div className="sticky bottom-0 mt-6 flex items-center justify-end gap-3 border-t border-line bg-bg py-3">
        <ErrorText error={save.error} />
        {saved && <span className="text-sm text-ok">{t("บันทึกแล้ว")}</span>}
        <Button type="submit" loading={save.isPending} disabled={ppInvalid}>
          {t("บันทึกการตั้งค่า")}
        </Button>
      </div>
    </form>
    <LineSettings settings={initial} />
    </>
  );
}

const LINE_EVENT_LABEL: Record<string, string> = {
  shift_close: t("ปิดกะ (สรุปยอดและเงินสด)"),
  low_stock: t("วัตถุดิบใกล้หมด"),
  void: t("ยกเลิกบิล"),
  qr_order: t("ออเดอร์ใหม่จาก QR"),
};

/** LINE Messaging API: secrets are write-only; recipients arrive through the webhook. */
function LineSettings({ settings }: { settings: Settings }) {
  const qc = useQueryClient();
  const [token, setToken] = useState("");
  const [secret, setSecret] = useState("");
  const [events, setEvents] = useState<string[]>(settings.lineEvents);
  const save = useMutation({
    mutationFn: () => api.put("/settings/line", { events, ...(token.trim() ? { token: token.trim() } : {}), ...(secret.trim() ? { secret: secret.trim() } : {}) }),
    onSuccess: () => {
      setToken("");
      setSecret("");
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
  });
  const test = useMutation({ mutationFn: () => api.post<{ sent: number }>("/settings/line/test") });
  const clear = useMutation({ mutationFn: () => api.put("/settings/line", { events, token: null, secret: null, targets: [] }), onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }) });

  return (
    <div className="mt-5">
      <Section title={t("แจ้งเตือนทาง LINE")} desc={t("ใช้ LINE Official Account ของร้าน (Messaging API)")}>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>{t("สร้าง Messaging API channel ที่ developers.line.biz แล้วคัดลอก Channel secret และ Channel access token มาใส่ด้านล่าง")}</li>
          <li>
            {t("ตั้ง Webhook URL เป็น")} <code className="break-all rounded bg-surface-2 px-1 text-fg">{settings.lineWebhookUrl}</code> {t("และเปิด Use webhook")}
          </li>
          <li>{t("เพิ่มบอทเป็นเพื่อน หรือเชิญเข้ากลุ่มไลน์ของร้าน — ระบบจะบันทึกผู้รับให้อัตโนมัติ")}</li>
        </ol>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Channel secret" hint={settings.hasLineSecret ? t("ตั้งไว้แล้ว — ใส่ใหม่เพื่อเปลี่ยน") : undefined}>
            <Input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />
          </Field>
          <Field label="Channel access token" hint={settings.hasLineToken ? t("ตั้งไว้แล้ว — ใส่ใหม่เพื่อเปลี่ยน") : undefined}>
            <Input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
          </Field>
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t("แจ้งเมื่อ")}</legend>
          <div className="flex flex-wrap gap-4">
            {Object.entries(LINE_EVENT_LABEL).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-brand"
                  checked={events.includes(k)}
                  onChange={(e) => setEvents(e.target.checked ? [...events, k] : events.filter((x) => x !== k))}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-sm">{t("ผู้รับตอนนี้: {0}", settings.lineTargets.length ? t("{0} ราย", settings.lineTargets.length) : t("ยังไม่มี"))}</p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ErrorText error={save.error ?? test.error ?? clear.error} />
          {test.data && <span className="text-sm text-ok">{t("ส่งแล้ว {0} ราย", test.data.sent)}</span>}
          {(settings.hasLineToken || settings.hasLineSecret) && (
            <Button type="button" variant="ghost" className="text-danger" onClick={() => confirm(t("ลบการเชื่อมต่อ LINE ทั้งหมด?")) && clear.mutate()}>
              {t("ยกเลิกการเชื่อมต่อ")}
            </Button>
          )}
          <Button type="button" variant="secondary" loading={test.isPending} disabled={!settings.hasLineToken} onClick={() => test.mutate()}>
            {t("ส่งข้อความทดสอบ")}
          </Button>
          <Button type="button" loading={save.isPending} onClick={() => save.mutate()}>
            {t("บันทึก LINE")}
          </Button>
        </div>
      </Section>
    </div>
  );
}

function Section({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {desc && <p className="text-sm text-muted">{desc}</p>}
      </div>
      {children}
    </Card>
  );
}
