import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { api } from "../../lib/api";
import { Button, Card, ErrorText, Field, Input } from "../../components/ui";
import { LANG, t } from "../../lib/i18n";
import { LangSwitch } from "../../components/LangSwitch";
import { GOOGLE_ERRORS, GoogleButton } from "../../components/GoogleButton";
import { MadeBy } from "../../components/MadeBy";

const FEATURES = [
  [t("รับออเดอร์ไว"), t("เลือกโต๊ะ กลับบ้าน หรือ Delivery ส่งเข้าครัวในคลิกเดียว แยกบิล รวมโต๊ะได้")],
  [t("จอครัว / พิมพ์ใบสั่ง"), t("ครัวและบาร์เห็นออเดอร์ทันที หรือพิมพ์ใบสั่งออกเครื่องพิมพ์")],
  ["PromptPay QR", t("สร้าง QR ตามยอดอัตโนมัติ ไม่มีค่าธรรมเนียม")],
  [t("QR สั่งอาหารที่โต๊ะ"), t("ลูกค้าสแกนสั่งเอง ลดงานพนักงาน")],
  [t("โปรโมชัน & สะสมแต้ม"), t("Happy hour ซื้อ 1 แถม 1 คูปอง และสมาชิกด้วยเบอร์โทร")],
  [t("สรุปยอดทาง LINE ทุกเช้า"), t("ยอดขาย เมนูขายดี ปิดกะ ของใกล้หมด ส่งเข้า LINE")],
  [t("สต็อก & ต้นทุนจริง"), t("ตัดวัตถุดิบตามสูตร รู้กำไรขั้นต้นทุกวัน")],
  [t("เน็ตหลุดก็ขายต่อได้"), t("บันทึกบิลในเครื่อง แล้วซิงก์เองเมื่อเน็ตกลับมา")],
  [t("ใบกำกับภาษีเต็มรูป"), t("ออกให้ลูกค้าบริษัทได้ทันทีจากบิลที่ชำระแล้ว")],
  [t("ร้านของคุณ แบรนด์ของคุณ"), t("เปลี่ยนโลโก้ สีธีม ชื่อร้าน ได้เอง")],
];

const REF_KEY = "pos-ref";

/** ?ref=shop from an invite link, kept across the Google sign-in round trip. */
function rememberReferral(ref: string | null) {
  if (!ref) return;
  try {
    localStorage.setItem(REF_KEY, ref.toLowerCase().slice(0, 40));
  } catch {
    // storage unavailable: the referral is only kept for this page view
  }
}

function referralCode() {
  try {
    return localStorage.getItem(REF_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]/g, "");

export function Landing() {
  const [params] = useSearchParams();
  rememberReferral(params.get("ref"));
  const ticket = params.get("google");
  const error = params.get("error");

  return (
    <div className="min-h-full">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5">
        <div className="text-xl font-bold">POS Cloud</div>
        <LangSwitch />
      </header>
      <main className="mx-auto grid max-w-6xl gap-10 px-4 pb-16 pt-6 lg:grid-cols-2 lg:pt-16">
        <section>
          <h1 className="text-4xl font-bold leading-tight lg:text-5xl">{t("ระบบ POS สำหรับร้านอาหารและคาเฟ่")}</h1>
          <p className="mt-4 text-lg text-muted">{t("รับออเดอร์ ส่งครัว ตัดสต็อก ดูรายงาน ครบในที่เดียว ใช้ได้ทุกอุปกรณ์ผ่านเว็บ")}</p>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2">
            {FEATURES.map(([it, d]) => (
              <li key={it} className="rounded-xl border border-line bg-surface p-4">
                <div className="font-semibold">{it}</div>
                <div className="mt-1 text-sm text-muted">{d}</div>
              </li>
            ))}
          </ul>
        </section>

        <Card className="p-6 lg:p-8">
          <h2 className="text-xl font-semibold">{t("เปิดร้านใหม่ — ทดลองฟรี 14 วัน")}</h2>
          {error && <p className="mt-3 rounded-lg bg-danger/10 p-3 text-sm text-danger">{GOOGLE_ERRORS[error] ?? error}</p>}
          {ticket ? <GoogleSignup ticket={ticket} /> : <EmailSignup />}
          <p className="mt-4 text-center text-xs text-muted">
            {t("การสร้างร้านถือว่ายอมรับ")}{" "}
            <Link to="/privacy" className="underline">
              {t("นโยบายความเป็นส่วนตัว")}
            </Link>
          </p>
        </Card>
      </main>
      <footer className="border-t border-line py-6 text-center text-sm text-muted">
        <Link to="/privacy" className="underline">
          {t("นโยบายความเป็นส่วนตัว")}
        </Link>
        <MadeBy className="mt-2" />
      </footer>
    </div>
  );
}

function SlugField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label={t("ที่อยู่เว็บของร้าน")} hint={t("ร้านของคุณจะอยู่ที่ {0}/s/{1}", location.host, value || t("ชื่อร้าน"))}>
      <Input required value={value} onChange={(e) => onChange(slugify(e.target.value))} placeholder="my-cafe" pattern="[a-z0-9][a-z0-9\-]{1,30}[a-z0-9]" />
    </Field>
  );
}

function EmailSignup() {
  const [form, setForm] = useState({ shopName: "", slug: "", name: "", email: "", password: "" });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const { data: google } = useQuery({ queryKey: ["google-config"], queryFn: () => api.get<{ enabled: boolean }>("/platform/google/config") });

  const signup = useMutation({
    mutationFn: () => api.post<{ redirect: string }>("/platform/signup", { ...form, language: LANG, ref: referralCode() }),
    onSuccess: (r) => location.assign(r.redirect),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    signup.mutate();
  };

  return (
    <>
      {google?.enabled && (
        <>
          <div className="mt-5">
            <GoogleButton label={t("สมัครด้วย Google")} href={`/api/platform/google/start?mode=signup&lang=${LANG}`} />
          </div>
          <div className="my-4 flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-line" />
            {t("หรือสมัครด้วยอีเมล")}
            <span className="h-px flex-1 bg-line" />
          </div>
        </>
      )}
      <form onSubmit={submit} className="mt-5 space-y-4">
        <Field label={t("ชื่อร้าน")}>
          <Input required value={form.shopName} onChange={set("shopName")} placeholder={t("เช่น ครัวคุณแม่")} />
        </Field>
        <SlugField value={form.slug} onChange={(slug) => setForm((f) => ({ ...f, slug }))} />
        <Field label={t("ชื่อของคุณ")}>
          <Input required value={form.name} onChange={set("name")} />
        </Field>
        <Field label={t("อีเมล")}>
          <Input required type="email" autoComplete="email" value={form.email} onChange={set("email")} />
        </Field>
        <Field label={t("รหัสผ่าน")} hint={t("อย่างน้อย 8 ตัวอักษร")}>
          <Input required type="password" autoComplete="new-password" minLength={8} value={form.password} onChange={set("password")} />
        </Field>
        <ErrorText error={signup.error} />
        <Button type="submit" size="lg" className="w-full" loading={signup.isPending}>
          {t("สร้างร้าน")}
        </Button>
      </form>
    </>
  );
}

/** After Google: the account is known, so only the shop name and web address are asked. */
function GoogleSignup({ ticket }: { ticket: string }) {
  const [shopName, setShopName] = useState("");
  const [slug, setSlug] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["google-profile", ticket],
    queryFn: () =>
      api.get<{ profile: { email: string; name: string } | null; shops: { slug: string; name: string }[] }>(`/platform/google/profile?ticket=${encodeURIComponent(ticket)}`),
  });
  const signup = useMutation({
    mutationFn: () => api.post<{ redirect: string }>("/platform/google/signup", { ticket, shopName, slug, language: LANG, ref: referralCode() }),
    onSuccess: (r) => location.assign(r.redirect),
  });

  if (isLoading) return <p className="mt-5 text-muted">{t("กำลังโหลด…")}</p>;
  if (!data?.profile) {
    return (
      <div className="mt-5 space-y-3">
        <p className="text-danger">{t("หมดเวลายืนยันตัวตน กรุณากดเข้าสู่ระบบด้วย Google อีกครั้ง")}</p>
        <GoogleButton label={t("สมัครด้วย Google")} href={`/api/platform/google/start?mode=signup&lang=${LANG}`} />
      </div>
    );
  }
  return (
    <div className="mt-5 space-y-4">
      <div className="rounded-lg bg-surface-2 p-3 text-sm">
        {t("สมัครในชื่อ")} <span className="font-semibold">{data.profile.name}</span> ({data.profile.email})
      </div>
      {data.shops.length > 0 && (
        <div className="rounded-lg border border-line p-3 text-sm">
          <p className="mb-2 text-muted">{t("อีเมลนี้มีร้านอยู่แล้ว — เข้าร้านเดิมได้เลย:")}</p>
          <ul className="space-y-1">
            {data.shops.map((s) => (
              <li key={s.slug}>
                <a className="font-medium text-brand underline" href={`/api/platform/google/start?mode=login&slug=${s.slug}&lang=${LANG}`}>
                  {s.name} <span className="text-muted">/s/{s.slug}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          signup.mutate();
        }}
      >
        <Field label={t("ชื่อร้าน")}>
          <Input required autoFocus value={shopName} onChange={(e) => setShopName(e.target.value)} placeholder={t("เช่น ครัวคุณแม่")} />
        </Field>
        <SlugField value={slug} onChange={setSlug} />
        <ErrorText error={signup.error} />
        <Button type="submit" size="lg" className="w-full" loading={signup.isPending}>
          {t("สร้างร้าน")}
        </Button>
      </form>
    </div>
  );
}
