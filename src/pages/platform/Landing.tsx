import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Button, Card, ErrorText, Field, Input } from "../../components/ui";
import { LANG, t } from "../../lib/i18n";
import { LangSwitch } from "../../components/LangSwitch";

const FEATURES = [
  [t("รับออเดอร์ไว"), t("เลือกโต๊ะ กลับบ้าน หรือ Delivery ส่งเข้าครัวในคลิกเดียว")],
  [t("จอครัวเรียลไทม์"), t("ครัวและบาร์เห็นออเดอร์ทันที อัปเดตสถานะได้")],
  ["PromptPay QR", t("สร้าง QR ตามยอดอัตโนมัติ ไม่มีค่าธรรมเนียม")],
  [t("ร้านของคุณ แบรนด์ของคุณ"), t("เปลี่ยนโลโก้ สีธีม ชื่อร้าน ได้เอง")],
];

export function Landing() {
  const [form, setForm] = useState({ shopName: "", slug: "", name: "", email: "", password: "" });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const host = location.host;

  const signup = useMutation({
    mutationFn: () => api.post<{ redirect: string }>("/platform/signup", { ...form, language: LANG }),
    onSuccess: (r) => location.assign(r.redirect),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    signup.mutate();
  };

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
          <ul className="mt-8 grid gap-4 sm:grid-cols-2">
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
          <form onSubmit={submit} className="mt-5 space-y-4">
            <Field label={t("ชื่อร้าน")}>
              <Input required value={form.shopName} onChange={set("shopName")} placeholder={t("เช่น ครัวคุณแม่")} />
            </Field>
            <Field label={t("ที่อยู่เว็บของร้าน")} hint={t("ร้านของคุณจะอยู่ที่ {0}/s/{1}", host, form.slug || t("ชื่อร้าน"))}>
              <Input
                required
                value={form.slug}
                onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") }))}
                placeholder="my-cafe"
                pattern="[a-z0-9][a-z0-9\-]{1,30}[a-z0-9]"
              />
            </Field>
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
        </Card>
      </main>
    </div>
  );
}
