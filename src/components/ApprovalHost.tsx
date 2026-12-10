import { useEffect, useState } from "react";
import { api, setApprovalHandler } from "../lib/api";
import { t } from "../lib/i18n";
import { can, ROLE_LABELS, type Permission, type Role } from "../../shared/permissions";
import { Button } from "./ui";

type Ask = { perm: string; error?: string; resolve: (v: { id: string; pin: string } | null) => void };
type Staff = { id: string; name: string; role: Role };

const permLabel = (perm: string) => (perm === "order.void" ? t("ยกเลิกรายการ / คืนสินค้า") : perm === "order.discount" ? t("ให้ส่วนลด") : perm);

/**
 * When an action needs a right the signed-in staff member lacks (a cashier giving a refund),
 * a manager picks their name and enters their PIN here; the request is then sent again.
 */
export function ApprovalHost() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [pin, setPin] = useState("");

  useEffect(() => {
    setApprovalHandler(
      (perm, error) =>
        new Promise((resolve) => {
          setPin("");
          setAsk({ perm, error, resolve });
        }),
    );
    return () => setApprovalHandler(null);
  }, []);

  useEffect(() => {
    if (!ask || staff) return;
    api
      .get<{ staff: Staff[] }>("/auth/staff")
      .then((r) => setStaff(r.staff))
      .catch(() => setStaff([]));
  }, [ask, staff]);

  if (!ask) return null;
  const approvers = (staff ?? []).filter((s) => can(s.role, ask.perm as Permission));
  const chosen = approvers.find((s) => s.id === selected) ?? (approvers.length === 1 ? approvers[0] : null);
  const done = (v: { id: string; pin: string } | null) => {
    ask.resolve(v);
    setAsk(null);
    setPin("");
  };
  const press = (d: string) => setPin((p) => (p + d).slice(0, 6));

  return (
    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onMouseDown={() => done(null)}>
      <div
        role="dialog"
        aria-modal="true"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full space-y-4 rounded-t-2xl bg-surface p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-sm sm:rounded-2xl"
      >
        <div className="text-center">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-2xl" aria-hidden>
            🔐
          </div>
          <h2 className="text-lg font-semibold">{t("ต้องให้ผู้จัดการอนุมัติ")}</h2>
          <p className="text-sm text-muted">{permLabel(ask.perm)}</p>
        </div>
        {!chosen ? (
          <div className="grid gap-2">
            {staff === null && <p className="text-center text-muted">{t("กำลังโหลด…")}</p>}
            {staff && !approvers.length && <p className="text-center text-muted">{t("ยังไม่มีผู้จัดการที่ตั้ง PIN — ตั้งได้ที่เมนู “พนักงาน”")}</p>}
            {approvers.map((s) => (
              <button key={s.id} onClick={() => setSelected(s.id)} className="flex items-center gap-3 rounded-xl border-2 border-line p-3 text-left hover:border-brand">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-2 font-bold">{s.name.trim().charAt(0)}</span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{s.name}</span>
                  <span className="block text-sm text-muted">{t(ROLE_LABELS[s.role])}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <p className="text-center font-semibold">{t("ใส่ PIN ของ {0}", chosen.name)}</p>
            <div className="flex justify-center gap-3" aria-label="PIN">
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i} className={`h-3 w-3 rounded-full ${i < pin.length ? "bg-brand" : "border border-line bg-surface-2"}`} />
              ))}
            </div>
            {ask.error && <p className="text-center text-sm text-danger">{ask.error}</p>}
            <div className="grid grid-cols-3 gap-2">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <Button key={d} variant="secondary" size="lg" onClick={() => press(d)}>
                  {d}
                </Button>
              ))}
              <Button variant="ghost" size="lg" onClick={() => setPin((p) => p.slice(0, -1))}>
                ⌫
              </Button>
              <Button variant="secondary" size="lg" onClick={() => press("0")}>
                0
              </Button>
              <Button size="lg" disabled={pin.length < 4} onClick={() => done({ id: chosen.id, pin })}>
                {t("อนุมัติ")}
              </Button>
            </div>
            {approvers.length > 1 && (
              <Button variant="ghost" className="w-full" onClick={() => (setSelected(null), setPin(""))}>
                {t("← เลือกคนอื่น")}
              </Button>
            )}
          </>
        )}
        <Button variant="secondary" className="w-full" onClick={() => done(null)}>
          {t("ยกเลิก")}
        </Button>
      </div>
    </div>
  );
}
