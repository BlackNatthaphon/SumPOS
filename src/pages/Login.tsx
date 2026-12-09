import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { api } from "../lib/api";
import { FullPageSpinner, useMe, useTenant } from "../lib/auth";
import { Button, Card, ErrorText, Field, Input } from "../components/ui";
import { ShopLogo } from "../components/ShopLogo";
import { LANG, t } from "../lib/i18n";
import { GOOGLE_ERRORS, GoogleButton } from "../components/GoogleButton";
import { LangSwitch } from "../components/LangSwitch";
import { MadeBy } from "../components/MadeBy";

export function Login() {
  const { data: tenant } = useTenant();
  const { data: me, isFetchedAfterMount } = useMe({ fresh: true });
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = params.get("next")?.startsWith("/") ? params.get("next")! : "/home";
  const googleError = params.get("error");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const login = useMutation({
    mutationFn: () => api.post("/auth/login", { email, password }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["me"] });
      navigate(next, { replace: true });
    },
  });

  // only a signed-in user confirmed by the server skips the login form
  if (me && isFetchedAfterMount) return <Navigate to={next} replace />;
  // a remembered user is being checked with the server: don't flash the form meanwhile
  if (me) return <FullPageSpinner />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate();
  };

  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <Card className="relative w-full max-w-sm p-6">
        <LangSwitch className="absolute right-4 top-4" />
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <ShopLogo size={64} />
          <h1 className="text-xl font-semibold">{tenant?.shopName}</h1>
        </div>
        {tenant?.status === "suspended" && (
          <p className="mb-4 rounded-lg bg-danger/10 p-3 text-sm text-danger">{t("ร้านนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ให้บริการ")}</p>
        )}
        <form onSubmit={submit} className="space-y-4">
          <Field label={t("อีเมล")}>
            <Input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label={t("รหัสผ่าน")}>
            <Input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <ErrorText error={login.error ?? (googleError ? GOOGLE_ERRORS[googleError] ?? googleError : null)} />
          <Button type="submit" className="w-full" loading={login.isPending}>
            {t("เข้าสู่ระบบ")}
          </Button>
        </form>
        {tenant?.googleLogin && (
          <>
            <div className="my-4 flex items-center gap-3 text-xs text-muted">
              <span className="h-px flex-1 bg-line" />
              {t("หรือ")}
              <span className="h-px flex-1 bg-line" />
            </div>
            <GoogleButton
              label={t("เข้าสู่ระบบด้วย Google")}
              href={`/api/platform/google/start?${new URLSearchParams({ mode: "login", slug: tenant.slug, next, lang: LANG })}`}
            />
          </>
        )}
        <MadeBy className="mt-6 text-center" />
      </Card>
    </div>
  );
}
