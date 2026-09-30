import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { fmtTime } from "../lib/format";
import { Button, ErrorText, Modal } from "./ui";
import { t } from "../lib/i18n";

type Staff = { id: string; name: string; role: string; inAt: number | null };
type Punch = { action: "in" | "out"; name: string; at: number; minutes: number };

/** POS header button: staff pick themselves, enter their PIN, and clock in or out. */
export function TimeClockButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className="shrink-0 rounded-lg p-2 hover:bg-surface-2" aria-label={t("ลงเวลาเข้า-ออกงาน")} title={t("ลงเวลาเข้า-ออกงาน")}>
        ⏱
      </button>
      {open && <TimeClockModal onClose={() => setOpen(false)} />}
    </>
  );
}

function TimeClockModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { data: staff } = useQuery({ queryKey: ["timeclock", "staff"], queryFn: () => api.get<{ staff: Staff[] }>("/timeclock/staff").then((r) => r.staff) });
  const [who, setWho] = useState<Staff | null>(null);
  const [pin, setPin] = useState("");
  const punch = useMutation({
    mutationFn: () => api.post<Punch>("/timeclock/punch", { userId: who!.id, pin }),
    onSuccess: () => {
      setPin("");
      qc.invalidateQueries({ queryKey: ["timeclock"] });
    },
    onError: () => setPin(""),
  });

  const hours = (m: number) => t("{0} ชม. {1} นาที", Math.floor(m / 60), m % 60);

  return (
    <Modal open onClose={onClose} title={t("ลงเวลาเข้า-ออกงาน")}>
      {punch.data ? (
        <div className="space-y-4 text-center">
          <div className="text-5xl">{punch.data.action === "in" ? "👋" : "🏠"}</div>
          <div className="text-xl font-semibold">
            {punch.data.action === "in" ? t("{0} เข้างาน {1}", punch.data.name, fmtTime(punch.data.at)) : t("{0} ออกงาน {1}", punch.data.name, fmtTime(punch.data.at))}
          </div>
          {punch.data.action === "out" && <p className="text-muted">{t("วันนี้ทำงาน {0}", hours(punch.data.minutes))}</p>}
          <Button className="w-full" onClick={onClose}>
            {t("เสร็จสิ้น")}
          </Button>
        </div>
      ) : !who ? (
        <div className="grid grid-cols-2 gap-2">
          {staff?.map((s) => (
            <button key={s.id} onClick={() => setWho(s)} className="rounded-xl border border-line p-4 text-left hover:border-brand">
              <div className="font-medium">{s.name}</div>
              <div className={s.inAt ? "text-xs text-ok" : "text-xs text-muted"}>{s.inAt ? t("เข้างานตั้งแต่ {0}", fmtTime(s.inAt)) : t("ยังไม่เข้างาน")}</div>
            </button>
          ))}
          {staff?.length === 0 && <p className="col-span-2 text-muted">{t("ยังไม่มีพนักงานที่ตั้ง PIN — ตั้งได้ที่เมนู “พนักงาน”")}</p>}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-center font-semibold">
            {who.name} · {who.inAt ? t("ออกงาน") : t("เข้างาน")}
          </p>
          <div className="flex justify-center gap-3" aria-label="PIN">
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i} className={`h-3 w-3 rounded-full ${i < pin.length ? "bg-brand" : "border border-line bg-surface-2"}`} />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
              <Button key={d} variant="secondary" size="lg" onClick={() => setPin((pin + d).slice(0, 6))}>
                {d}
              </Button>
            ))}
            <Button variant="ghost" size="lg" onClick={() => setPin(pin.slice(0, -1))}>
              ⌫
            </Button>
            <Button variant="secondary" size="lg" onClick={() => setPin((pin + "0").slice(0, 6))}>
              0
            </Button>
            <Button size="lg" disabled={pin.length < 4} loading={punch.isPending} onClick={() => punch.mutate()}>
              {t("ตกลง")}
            </Button>
          </div>
          <ErrorText error={punch.error} />
          <Button variant="ghost" className="w-full" onClick={() => (setWho(null), setPin(""))}>
            {t("← เลือกคนอื่น")}
          </Button>
        </div>
      )}
    </Modal>
  );
}
