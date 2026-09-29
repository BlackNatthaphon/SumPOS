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
    <div className="flex items-center gap-2">
      <div className="hidden text-right text-sm sm:block">
        <div className="font-medium leading-tight">{me.name}</div>
        <div className="text-xs text-muted">{t(ROLE_LABELS[me.role])}</div>
      </div>
      <LangSwitch className="hidden sm:inline-flex" />
      <Button variant="secondary" size="sm" onClick={() => setSwitching(true)}>
        {t("สลับผู้ใช้")}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => logout.mutate()}>
        {t("ออก")}
      </Button>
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
        <div className="grid grid-cols-2 gap-2">
          {staff.data?.map((s) => (
            <button key={s.id} onClick={() => setSelected(s.id)} className="rounded-xl border border-line p-4 text-left hover:border-brand">
              <div className="font-medium">{s.name}</div>
              <div className="text-xs text-muted">{t(ROLE_LABELS[s.role])}</div>
            </button>
          ))}
          {staff.data?.length === 0 && <p className="col-span-2 text-muted">{t("ยังไม่มีพนักงานที่ตั้ง PIN — ตั้งได้ที่เมนู “พนักงาน”")}</p>}
        </div>
      ) : (
        <div className="space-y-4">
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
