import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Navigate, useNavigate } from "react-router";
import { api } from "../../lib/api";
import { Button, Card, ErrorText, Field, Input } from "../../components/ui";
import { useAdminMe } from "./adminAuth";
import { LangSwitch } from "../../components/LangSwitch";
import { MadeBy } from "../../components/MadeBy";
import { t } from "../../lib/i18n";

export function PlatformLogin() {
  const { data: me } = useAdminMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const login = useMutation({
    mutationFn: () => api.post("/admin/auth/login", { email, password }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin-me"] });
      navigate("/platform", { replace: true });
    },
  });

  if (me) return <Navigate to="/platform" replace />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate();
  };

  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-1 flex items-center justify-between">
          <h1 className="text-xl font-semibold">POS Cloud</h1>
          <LangSwitch />
        </div>
        <p className="mb-6 text-sm text-muted">{t("ผู้ดูแลระบบแพลตฟอร์ม")}</p>
        <form onSubmit={submit} className="space-y-4">
          <Field label={t("ชื่อผู้ใช้หรืออีเมล")}>
            <Input required type="text" autoCapitalize="none" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label={t("รหัสผ่าน")}>
            <Input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <ErrorText error={login.error} />
          <Button type="submit" className="w-full" loading={login.isPending}>
            {t("เข้าสู่ระบบ")}
          </Button>
        </form>
        <MadeBy className="mt-6 text-center" />
      </Card>
    </div>
  );
}
