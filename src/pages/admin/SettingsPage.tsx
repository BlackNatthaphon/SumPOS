import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isValidPromptPayId } from "../../../shared/promptpay";
import { api } from "../../lib/api";
import { useMenu, useSettings } from "../../lib/queries";
import { Locked, useFeatures } from "../../lib/features";
import { applyTheme } from "../../lib/theme";
import { APP_BASE, TENANT_SLUG } from "../../lib/tenant";
import { fmtDateTime } from "../../lib/format";
import { LineWebhookStatus } from "../../components/LineWebhookStatus";
import type { Promotion, Settings } from "../../lib/types";
import { Button, Card, cx, ErrorText, Field, Input, PageHeader, Select } from "../../components/ui";
import { t } from "../../lib/i18n";
import { confirmThen } from "../../components/Dialogs";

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
  const features = useFeatures();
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
      // only the editable fields; the rest of the settings payload is read-only info
      const { logoUrl: _logo, lineLinkCode: _c, lineAddFriendUrl: _u, lineWebhookStatus: _w, features: _f, hasSlipokKey: _k, slipokBranchId: _b, plan: _p, ...rest } = f;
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

        <Section title={t("สต็อก")} desc={t("ร้านที่ไม่นับสต็อกปิดไว้ได้ — เมนูสต็อก/สูตรอาหารจะถูกซ่อน และขายโดยไม่ตัดวัตถุดิบ")}>
          {!features.has("stock") ? (
            <Locked feature="stock" compact />
          ) : (
            <>
              <label className="flex items-center gap-2">
                <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.stockEnabled} onChange={(e) => set("stockEnabled", e.target.checked)} />
                {t("ใช้ระบบสต็อกวัตถุดิบ")}
              </label>
              {f.stockEnabled && (
                <Field label={t("ตัดสต็อกวัตถุดิบเมื่อ")} hint={t("ตามสูตรที่ตั้งไว้ในหน้า “สูตรอาหาร” — ยกเลิกรายการ/บิลแล้วระบบคืนสต็อกให้")}>
                  <Select value={f.stockDeductOn} onChange={(e) => set("stockDeductOn", e.target.value as Settings["stockDeductOn"])}>
                    <option value="pay">{t("ชำระเงิน")}</option>
                    <option value="send">{t("ส่งเข้าครัว")}</option>
                  </Select>
                </Field>
              )}
            </>
          )}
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
          <label className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-brand" disabled={!f.loyaltyEnabled} checked={f.lineMemberPush} onChange={(e) => set("lineMemberPush", e.target.checked)} />
            {t("ส่งแต้มที่ได้ทาง LINE หลังชำระเงิน (สมาชิกที่สมัครผ่าน LINE)")}
          </label>
          <p className="text-xs text-muted">{t("ลูกค้าสมัครสมาชิกและเช็คแต้มเองได้ใน LINE ของร้าน — ดู QR ได้ที่หน้า “สมาชิก” · ข้อความหลังชำระนับรวมในโควตาข้อความของ LINE OA")}</p>
          {f.loyaltyEnabled && (
            <p className="text-sm text-muted">
              {t("คืนกลับให้ลูกค้าประมาณ {0}% ของยอดซื้อ", ((f.loyaltyPointValue / 100 / f.loyaltyEarnBaht) * 100).toFixed(1))}
            </p>
          )}
        </Section>
        {features.has("loyalty_plus") ? (
          <>
            <StampSettings f={f} set={set} />
            <MarketingSettings f={f} set={set} />
          </>
        ) : (
          <Section title={t("บัตรสะสมดวง + การตลาด LINE")}>
            <Locked feature="loyalty_plus" compact />
          </Section>
        )}
        <Section title={t("เว็บไซต์ร้าน")} desc={t("หน้าเว็บฟรีของร้านที่ {0}{1} — เมนู ราคา เวลาเปิด แผนที่ ปุ่มแอด LINE และรับบัตรคิว", location.host, APP_BASE)}>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.siteEnabled} onChange={(e) => set("siteEnabled", e.target.checked)} />
            {t("เปิดหน้าเว็บไซต์ร้าน")}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.queueEnabled} onChange={(e) => set("queueEnabled", e.target.checked)} />
            {t("เปิดรับบัตรคิวออนไลน์ (ปุ่ม “รับบัตรคิว” และ QR รับคิว)")}
          </label>
          <Field label={t("แนะนำร้าน")}>
            <textarea
              rows={3}
              maxLength={1000}
              value={f.siteAbout ?? ""}
              onChange={(e) => set("siteAbout", e.target.value)}
              placeholder={t("เช่น คาเฟ่เล็กๆ กาแฟคั่วเอง ขนมโฮมเมด")}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("เวลาเปิด-ปิด")}>
              <textarea
                rows={2}
                maxLength={300}
                value={f.siteHours ?? ""}
                onChange={(e) => set("siteHours", e.target.value)}
                placeholder={t("ทุกวัน 08:00–18:00 (หยุดวันจันทร์)")}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2"
              />
            </Field>
            <Field label={t("ลิงก์ Google Maps")}>
              <Input type="url" value={f.siteMapUrl ?? ""} onChange={(e) => set("siteMapUrl", e.target.value)} placeholder="https://maps.app.goo.gl/…" />
            </Field>
          </div>
          <a href={`${APP_BASE}/`} target="_blank" rel="noreferrer" className="text-sm text-brand underline">
            {t("เปิดดูหน้าเว็บไซต์ร้าน ↗")}
          </a>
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
    <SlipOkSettings />
    <PrivacySettings />
    </>
  );
}

/** Stamp card: "collect N, get one free", counted on the chosen items. */
function StampSettings({ f, set }: { f: Settings; set: <K extends keyof Settings>(k: K, v: Settings[K]) => void }) {
  const { data: menu } = useMenu();
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const chip = (on: boolean) => cx("h-8 rounded-full px-3 text-sm", on ? "bg-brand text-brand-fg" : "border border-line");
  return (
    <Section title={t("บัตรสะสมดวง (Stamp card)")} desc={t("เช่น ซื้อครบ 10 แก้ว ฟรี 1 แก้ว — ลูกค้าเห็นดวงสะสมใน LINE และใบเสร็จ")}>
      <label className="flex items-center gap-2">
        <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.stampEnabled} onChange={(e) => set("stampEnabled", e.target.checked)} />
        {t("เปิดบัตรสะสมดวง")}
      </label>
      {f.stampEnabled && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("สะสมครบกี่ดวง")}>
              <Input type="number" min={2} max={100} value={f.stampGoal} onChange={(e) => set("stampGoal", Math.max(2, Math.round(Number(e.target.value))))} />
            </Field>
            <Field label={t("ของรางวัล (ชื่อที่ลูกค้าเห็น)")} hint={t("ได้รายการที่ถูกที่สุดที่ร่วมรายการในบิลนั้นฟรี")}>
              <Input value={f.stampRewardName ?? ""} onChange={(e) => set("stampRewardName", e.target.value)} placeholder={t("เครื่องดื่มฟรี 1 แก้ว")} maxLength={60} />
            </Field>
          </div>
          <div className="space-y-2">
            <div className="text-sm font-medium">{t("นับดวงจาก (ไม่เลือก = ทุกเมนู · 1 ชิ้น = 1 ดวง)")}</div>
            <div className="flex flex-wrap gap-1.5">
              {menu?.categories.map((c) => (
                <button key={c.id} type="button" className={chip(f.stampCategoryIds.includes(c.id))} onClick={() => set("stampCategoryIds", toggle(f.stampCategoryIds, c.id))}>
                  {t("หมวด")} {c.name}
                </button>
              ))}
            </div>
            <div className="flex max-h-32 flex-wrap gap-1.5 overflow-auto">
              {menu?.products
                .filter((p) => p.active)
                .map((p) => (
                  <button key={p.id} type="button" className={chip(f.stampProductIds.includes(p.id))} onClick={() => set("stampProductIds", toggle(f.stampProductIds, p.id))}>
                    {p.name}
                  </button>
                ))}
            </div>
          </div>
        </>
      )}
    </Section>
  );
}

/** Automatic LINE coupons (win-back, birthday) and the review request. */
function MarketingSettings({ f, set }: { f: Settings; set: <K extends keyof Settings>(k: K, v: Settings[K]) => void }) {
  const { data: promos } = useQuery({ queryKey: ["promotions"], queryFn: () => api.get<{ promotions: Promotion[] }>("/promotions").then((r) => r.promotions) });
  const coupons = (promos ?? []).filter((p) => p.code && p.active);
  const CouponSelect = ({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) => (
    <Select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{t("— เลือกคูปอง —")}</option>
      {coupons.map((p) => (
        <option key={p.id} value={p.id}>
          {p.code} · {p.name}
        </option>
      ))}
    </Select>
  );
  return (
    <Section title={t("การตลาดอัตโนมัติผ่าน LINE")} desc={t("ส่งคูปองให้สมาชิกที่สมัครผ่าน LINE อัตโนมัติทุกเช้า 9 โมง — สร้างคูปอง (โปรโมชันที่มีโค้ด) ได้ที่หน้า “โปรโมชัน / คูปอง”")}>
      {!coupons.length && <p className="rounded-lg bg-warn/15 p-2 text-sm">{t("ยังไม่มีคูปอง — สร้างโปรโมชันที่มีโค้ดก่อน เช่น COMEBACK ลด 20 บาท")}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.winbackEnabled} onChange={(e) => set("winbackEnabled", e.target.checked)} />
            {t("ดึงลูกค้าที่หายไปกลับมา")}
          </label>
          <Field label={t("ไม่ได้มาเกิน (วัน)")}>
            <Input type="number" min={7} max={365} disabled={!f.winbackEnabled} value={f.winbackDays} onChange={(e) => set("winbackDays", Math.max(7, Math.round(Number(e.target.value))))} />
          </Field>
          <Field label={t("คูปองที่ส่ง")}>
            <CouponSelect value={f.winbackPromotionId} onChange={(v) => set("winbackPromotionId", v)} />
          </Field>
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.birthdayEnabled} onChange={(e) => set("birthdayEnabled", e.target.checked)} />
            {t("ของขวัญวันเกิด")}
          </label>
          <p className="text-xs text-muted">{t("บอทจะถามวันเกิดตอนสมัคร — ส่งคูปองเช้าวันเกิด ปีละครั้ง")}</p>
          <Field label={t("คูปองที่ส่ง")}>
            <CouponSelect value={f.birthdayPromotionId} onChange={(v) => set("birthdayPromotionId", v)} />
          </Field>
        </div>
      </div>
      {f.features?.ai && f.plan?.features.includes("ai") && (
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.aiTipsEnabled} onChange={(e) => set("aiTipsEnabled", e.target.checked)} />
          {t("💡 เพิ่มคำแนะนำจาก AI ในสรุปยอดทุกเช้า (จากยอดขาย 7 วันล่าสุด)")}
        </label>
      )}
      <Field label={t("ลิงก์รีวิว Google Maps (ไม่บังคับ)")} hint={t("แนบไปกับข้อความขอบคุณหลังชำระเงิน ครั้งแรกและทุกครั้งที่ 5 — ช่วยให้ร้านติดอันดับ Google")}>
        <Input type="url" value={f.reviewUrl ?? ""} onChange={(e) => set("reviewUrl", e.target.value)} placeholder="https://g.page/r/…/review" />
      </Field>
    </Section>
  );
}

/** The shop's own SlipOK account: checks customers' PromptPay slips with the bank. */
function SlipOkSettings() {
  const qc = useQueryClient();
  const { data: s } = useSettings();
  const [apiKey, setApiKey] = useState("");
  const [branchId, setBranchId] = useState<string | null>(null);
  const connected = !!(s?.hasSlipokKey && s.slipokBranchId);
  const quota = useQuery({
    queryKey: ["slipok-quota"],
    queryFn: () => api.get<{ quota: number | null; error?: string | null }>("/settings/slipok/quota"),
    enabled: connected,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["settings"] });
    qc.invalidateQueries({ queryKey: ["slipok-quota"] });
  };
  const save = useMutation({
    mutationFn: () => api.put("/settings/slipok", { ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}), ...(branchId !== null ? { branchId: branchId.trim() || null } : {}) }),
    onSuccess: () => {
      setApiKey("");
      setBranchId(null);
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: () => api.put("/settings/slipok", { apiKey: null, branchId: null }), onSuccess: refresh });
  if (!s) return null;
  return (
    <div className="mt-5">
      <Section title={t("ตรวจสลิปอัตโนมัติ (SlipOK)")} desc={t("กันสลิปปลอม — ถ่ายรูปสลิปของลูกค้าตอนรับเงิน ระบบเช็กกับธนาคารว่าเงินเข้าจริง ยอดตรง และไม่ใช่สลิปที่เคยใช้แล้ว")}>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>{t("สมัครที่ slipok.com แล้วเลือกแพ็กเกจ (คิดค่าบริการต่อสลิปโดย SlipOK)")}</li>
          <li>{t("ในหน้า SlipOK เพิ่มบัญชีรับเงิน / PromptPay ของร้าน แล้วคัดลอก API Key และ Branch ID มาใส่ด้านล่าง")}</li>
        </ol>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Branch ID">
            <Input value={branchId ?? s.slipokBranchId ?? ""} onChange={(e) => setBranchId(e.target.value)} placeholder="12345" autoComplete="off" />
          </Field>
          <Field label="API Key" hint={s.hasSlipokKey ? t("ตั้งไว้แล้ว — ใส่ใหม่เพื่อเปลี่ยน") : undefined}>
            <Input type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="SLIPOK…" />
          </Field>
        </div>
        <div className="text-sm">
          {connected ? (
            <span className="text-ok">
              ✅ {t("เชื่อมต่อแล้ว")}
              {quota.data?.quota != null && ` · ${t("เหลือตรวจได้ {0} สลิป", quota.data.quota.toLocaleString())}`}
              {quota.data?.error && <span className="text-danger"> · {quota.data.error}</span>}
            </span>
          ) : s.features?.slipSource === "platform" ? (
            <span className="text-muted">{t("ตอนนี้ใช้ระบบตรวจสลิปของผู้ให้บริการ — ใส่บัญชี SlipOK ของร้านเองได้")}</span>
          ) : (
            <span className="text-muted">{t("ยังไม่ได้เชื่อมต่อ — ปุ่มตรวจสลิปจะขึ้นในหน้าชำระเงินเมื่อเชื่อมต่อแล้ว")}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ErrorText error={save.error ?? remove.error} />
          {connected && (
            <Button type="button" variant="ghost" className="text-danger" onClick={() => confirmThen(t("ยกเลิกการเชื่อมต่อ SlipOK?"), () => remove.mutate(), { danger: true })}>
              {t("ยกเลิกการเชื่อมต่อ")}
            </Button>
          )}
          <Button type="button" loading={save.isPending} disabled={!apiKey.trim() && branchId === null} onClick={() => save.mutate()}>
            {t("บันทึก SlipOK")}
          </Button>
        </div>
      </Section>
    </div>
  );
}

/** PDPA: download everything the shop has in the system, or ask for it to be deleted. */
function PrivacySettings() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["privacy"], queryFn: () => api.get<{ deleteRequestedAt: number | null }>("/privacy") });
  const [confirmSlug, setConfirmSlug] = useState("");
  const exportData = useMutation({
    mutationFn: async () => {
      const json = await api.get<unknown>("/privacy/export");
      const url = URL.createObjectURL(new Blob([JSON.stringify(json, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${TENANT_SLUG}-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
  const request = useMutation({
    mutationFn: () => api.post("/privacy/delete-request", { confirm: confirmSlug }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["privacy"] }),
  });
  const cancel = useMutation({ mutationFn: () => api.del("/privacy/delete-request"), onSuccess: () => qc.invalidateQueries({ queryKey: ["privacy"] }) });

  return (
    <div className="mt-5">
      <Section title={t("ข้อมูลร้าน (PDPA)")} desc={t("ดาวน์โหลดข้อมูลทั้งหมดของร้าน หรือขอลบร้านและข้อมูลทั้งหมด")}>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" loading={exportData.isPending} onClick={() => exportData.mutate()}>
            {t("ดาวน์โหลดข้อมูลทั้งหมด (JSON)")}
          </Button>
          <a href={`${location.origin}/privacy`} target="_blank" rel="noreferrer" className="text-sm underline">
            {t("นโยบายความเป็นส่วนตัว")}
          </a>
        </div>
        {data?.deleteRequestedAt ? (
          <div className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm">
            <p>{t("ส่งคำขอลบร้านแล้วเมื่อ {0} — ผู้ให้บริการจะลบข้อมูลทั้งหมดและแจ้งกลับ", fmtDateTime(data.deleteRequestedAt))}</p>
            <Button type="button" size="sm" variant="secondary" className="mt-2" loading={cancel.isPending} onClick={() => cancel.mutate()}>
              {t("ยกเลิกคำขอ")}
            </Button>
          </div>
        ) : (
          <details className="text-sm">
            <summary className="cursor-pointer text-danger">{t("ขอลบร้านและข้อมูลทั้งหมด")}</summary>
            <div className="mt-3 space-y-2">
              <p className="text-muted">{t("ข้อมูลการขาย สต็อก สมาชิก พนักงาน และไฟล์ทั้งหมดจะถูกลบถาวร กู้คืนไม่ได้ — แนะนำให้ดาวน์โหลดข้อมูลเก็บไว้ก่อน")}</p>
              <Field label={t("พิมพ์ “{0}” เพื่อยืนยัน", TENANT_SLUG)}>
                <Input value={confirmSlug} onChange={(e) => setConfirmSlug(e.target.value)} autoComplete="off" />
              </Field>
              <ErrorText error={request.error} />
              <Button type="button" variant="danger" disabled={confirmSlug.trim() !== TENANT_SLUG} loading={request.isPending} onClick={() => request.mutate()}>
                {t("ส่งคำขอลบร้าน")}
              </Button>
            </div>
          </details>
        )}
        <ErrorText error={exportData.error ?? cancel.error} />
      </Section>
    </div>
  );
}

const LINE_EVENT_LABEL: Record<string, string> = {
  shift_close: t("ปิดกะ (สรุปยอดและเงินสด)"),
  low_stock: t("วัตถุดิบใกล้หมด"),
  void: t("ยกเลิกบิล"),
  qr_order: t("ออเดอร์ใหม่จาก QR"),
  daily_summary: t("สรุปยอดเมื่อวานทุกเช้า 6 โมง"),
};

/** LINE Messaging API: secrets are write-only; recipients arrive through the webhook. */
function LineSettings({ settings: initial }: { settings: Settings }) {
  const qc = useQueryClient();
  // live copy: recipients arrive through the webhook while this page is open
  const { data: live } = useSettings();
  const settings = live ?? initial;
  useEffect(() => {
    if (!settings.hasLineToken || settings.lineTargets.length) return;
    const it = setInterval(() => qc.invalidateQueries({ queryKey: ["settings"] }), 10_000);
    return () => clearInterval(it);
  }, [qc, settings.hasLineToken, settings.lineTargets.length]);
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
  const renew = useMutation({ mutationFn: () => api.post("/settings/line/code"), onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }) });
  const clear = useMutation({ mutationFn: () => api.put("/settings/line", { events, token: null, secret: null, targets: [] }), onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }) });

  return (
    <div className="mt-5">
      <Section title={t("แจ้งเตือนทาง LINE")} desc={t("ใช้ LINE Official Account ของร้าน (Messaging API)")}>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>{t("สร้าง Messaging API channel ที่ developers.line.biz แล้วคัดลอก Channel secret และ Channel access token มาใส่ด้านล่าง")}</li>
          <li>
            {t("ตั้ง Webhook URL เป็น")} <code className="break-all rounded bg-surface-2 px-1 text-fg">{settings.lineWebhookUrl}</code> {t("และเปิด Use webhook")}
          </li>
          <li>{t("พนักงานที่จะรับแจ้งเตือน: เพิ่มบอทเป็นเพื่อน (หรือเชิญเข้ากลุ่มไลน์ของร้าน) แล้วพิมพ์รหัสเชื่อมต่อด้านล่างส่งในแชท")}</li>
          <li>{t("ลูกค้าที่แชทกับบอทจะไม่ได้รับแจ้งเตือนของร้าน — ใช้บัญชีเดียวกันเป็นบัตรสมาชิกได้")}</li>
        </ol>
        {settings.lineLinkCode && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-surface-2 p-3">
            <span className="text-sm">{t("รหัสเชื่อมต่อแจ้งเตือน")}</span>
            <code className="rounded bg-surface px-2 py-1 text-lg font-bold tracking-wider">{settings.lineLinkCode}</code>
            <Button type="button" size="sm" variant="ghost" loading={renew.isPending} onClick={() => confirmThen(t("สร้างรหัสใหม่? รหัสเดิมจะใช้ไม่ได้ (ผู้รับเดิมยังได้รับแจ้งเตือนต่อ)"), () => renew.mutate())}>
              {t("สร้างรหัสใหม่")}
            </Button>
          </div>
        )}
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
        <LineWebhookStatus
          status={settings.lineWebhookStatus}
          recipients={settings.lineTargets.length}
          hint={settings.lineLinkCode ? t("พิมพ์ {0} ส่งหาบอทใน LINE (หรือในกลุ่มที่มีบอท) บอทจะตอบว่าเชื่อมต่อแล้ว", settings.lineLinkCode) : t("บันทึก Channel access token ก่อน")}
        />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ErrorText error={save.error ?? test.error ?? clear.error} />
          {test.data && <span className="text-sm text-ok">{t("ส่งแล้ว {0} ราย", test.data.sent)}</span>}
          {(settings.hasLineToken || settings.hasLineSecret) && (
            <Button type="button" variant="ghost" className="text-danger" onClick={() => confirmThen(t("ลบการเชื่อมต่อ LINE ทั้งหมด?"), () => clear.mutate(), { danger: true })}>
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
