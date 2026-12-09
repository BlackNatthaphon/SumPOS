import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useMe } from "../lib/auth";
import { APP_BASE } from "../lib/tenant";
import { clearCache } from "../lib/cache";
import { LangSwitch } from "./LangSwitch";
import { ROLE_LABELS, type Role } from "../../shared/permissions";
import { Button, ErrorText, Modal } from "./ui";
import { t } from "../lib/i18n";

export function UserMenu() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [switching, setSwitching] = useState(false);
  const [menu, setMenu] = useState(false);

  const logout = useMutation({
    mutationFn: () => api.post("/auth/logout"),
    // leave even if the request failed (e.g. offline or an expired session)
    onSettled: () => {
      clearCache(qc);
      // a platform admin viewing the shop goes back to the console
      location.assign(me?.impersonating ? "/platform/tenants" : `${APP_BASE}/login`);
    },
  });

  if (!me) return null;
  return (
    <div className="flex shrink-0 items-center gap-2">
      {/* phone: one button with the person's initial; everything else is in its menu */}
      <button
        onClick={() => setMenu(true)}
        className="flex h-10 w-10 items-center justify-center rounded-full bg-brand text-lg font-bold text-brand-fg sm:hidden"
        aria-label={t("บัญชีผู้ใช้")}
      >
        {me.name.trim().charAt(0) || "👤"}
      </button>
      {/* wrapped: a Button's own inline-flex would beat a `hidden` class on it */}
      <div className="hidden items-center gap-2 sm:flex">
        <div className="text-right text-sm">
          <div className="whitespace-nowrap font-medium leading-tight">{me.name}</div>
          <div className="whitespace-nowrap text-xs text-muted">{t(ROLE_LABELS[me.role])}</div>
        </div>
        <span className="hidden md:block">
          <LangSwitch />
        </span>
        <Button variant="secondary" size="sm" className="whitespace-nowrap" onClick={() => setSwitching(true)}>
          👥 {t("สลับผู้ใช้")}
        </Button>
        <Button variant="ghost" size="sm" className="whitespace-nowrap" onClick={() => logout.mutate()}>
          {t("ออก")}
        </Button>
      </div>
      <Modal open={menu} onClose={() => setMenu(false)} title={me.name}>
        <div className="space-y-3">
          <p className="text-muted">{t(ROLE_LABELS[me.role])}</p>
          <Button size="lg" className="w-full" onClick={() => (setMenu(false), setSwitching(true))}>
            👥 {t("สลับผู้ใช้ (ใส่ PIN)")}
          </Button>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line p-3">
            <span>{t("ภาษา")}</span>
            <LangSwitch />
          </div>
          <Button variant="secondary" size="lg" className="w-full" onClick={() => logout.mutate()}>
            {t("ออกจากระบบ")}
          </Button>
        </div>
      </Modal>
      <SwitchUserModal open={switching} onClose={() => setSwitching(false)} />
    </div>
  );
}

function SwitchUserModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const staff = useQuery({
    queryKey: ["staff"],
    queryFn: () => api.get<{ staff: { id: string; name: string; role: Role }[] }>("/auth/staff").then((r) => r.staff),
    enabled: open,
  });
  const doSwitch = useMutation({
    mutationFn: () => api.post("/auth/switch", { userId: selected, pin }),
    onSuccess: () => {
      // otherwise the reload restores the previous user from the persisted cache
      clearCache(qc);
      location.reload();
    },
    onError: () => setPin(""),
  });

  const press = (d: string) => {
    const next = (pin + d).slice(0, 6);
    setPin(next);
  };

  const close = () => {
    setSelected(null);
    setPin("");
    onClose();
  };

  return (
    <Modal open={open} onClose={close} title={t("สลับผู้ใช้ด้วย PIN")}>
      {!selected ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {staff.data?.map((s) => (
            <button key={s.id} onClick={() => setSelected(s.id)} className="flex items-center gap-3 rounded-xl border-2 border-line p-3 text-left hover:border-brand">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-lg font-bold">{s.name.trim().charAt(0)}</span>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{s.name}</span>
                <span className="block text-sm text-muted">{t(ROLE_LABELS[s.role])}</span>
              </span>
            </button>
          ))}
          {staff.data?.length === 0 && <p className="text-muted sm:col-span-2">{t("ยังไม่มีพนักงานที่ตั้ง PIN — ตั้งได้ที่เมนู “พนักงาน”")}</p>}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-center font-semibold">
            {t("ใส่ PIN ของ {0}", staff.data?.find((s) => s.id === selected)?.name ?? "")}
          </p>
          <div className="flex justify-center gap-3" aria-label="PIN">
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i} className={`h-3 w-3 rounded-full ${i < pin.length ? "bg-brand" : "bg-surface-2 border border-line"}`} />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
              <Button key={d} variant="secondary" size="lg" onClick={() => press(d)}>
                {d}
              </Button>
            ))}
            <Button variant="ghost" size="lg" onClick={() => setPin(pin.slice(0, -1))}>
              ⌫
            </Button>
            <Button variant="secondary" size="lg" onClick={() => press("0")}>
              0
            </Button>
            <Button size="lg" disabled={pin.length < 4} loading={doSwitch.isPending} onClick={() => doSwitch.mutate()}>
              {t("ตกลง")}
            </Button>
          </div>
          <ErrorText error={doSwitch.error} />
          <Button variant="ghost" className="w-full" onClick={() => (setSelected(null), setPin(""))}>
            {t("← เลือกคนอื่น")}
          </Button>
        </div>
      )}
    </Modal>
  );
}
