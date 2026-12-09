import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toSatang } from "../../shared/money";
import { api } from "../lib/api";
import { useOutbox } from "../lib/outbox";
import { baht, PAY_LABEL } from "../lib/format";
import type { Shift } from "../lib/types";
import { Button, ErrorText, Field, Input, Modal } from "./ui";
import { t } from "../lib/i18n";

export function OpenShiftModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [cash, setCash] = useState("");
  const m = useMutation({
    mutationFn: () => api.post("/shifts/open", { openingCash: toSatang(Number(cash || 0)) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shift"] });
      setCash("");
      onClose();
    },
  });
  return (
    <Modal open={open} onClose={onClose} title={t("เปิดกะ")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label={t("เงินทอนตั้งต้นในลิ้นชัก (บาท)")}>
          <Input type="number" inputMode="decimal" min={0} step="0.01" autoFocus value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0" />
        </Field>
        <ErrorText error={m.error} />
        <Button type="submit" className="w-full" loading={m.isPending}>
          {t("เปิดกะ")}
        </Button>
      </form>
    </Modal>
  );
}

export function CloseShiftModal({ shift, open, onClose }: { shift: Shift; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [cash, setCash] = useState("");
  const [note, setNote] = useState("");
  const outbox = useOutbox();
  const m = useMutation({
    mutationFn: () =>
      api.post<{ difference: number }>(`/shifts/${shift.id}/close`, { closingCash: toSatang(Number(cash || 0)), note: note || undefined }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["shift"] }),
  });
  const s = shift.summary;

  return (
    <Modal open={open} onClose={onClose} title={t("ปิดกะ")}>
      {m.data ? (
        <div className="space-y-4 text-center">
          <p className="text-lg">{t("ปิดกะเรียบร้อย")}</p>
          <p className={m.data.difference === 0 ? "text-ok" : "text-warn"}>
            {m.data.difference === 0 ? t("เงินสดตรงยอด") : t("เงินสด{0} {1}", m.data.difference > 0 ? t("เกิน") : t("ขาด"), baht(Math.abs(m.data.difference)))}
          </p>
          <Button className="w-full" onClick={onClose}>
            {t("ปิด")}
          </Button>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          {s && (
            <div className="space-y-1 rounded-lg bg-surface-2 p-3 text-sm">
              <Line l={t("เงินตั้งต้น")} r={baht(shift.openingCash)} />
              {s.byMethod.map((b) => (
                <Line key={b.method} l={t("{0} ({1} บิล)", PAY_LABEL[b.method as keyof typeof PAY_LABEL] ?? b.method, b.count)} r={baht(b.amount)} />
              ))}
              {s.drawerExpenses > 0 && <Line l={t("จ่ายค่าใช้จ่ายจากลิ้นชัก")} r={`-${baht(s.drawerExpenses)}`} />}
              {!!s.refunds?.cash && <Line l={t("คืนเงินสดให้ลูกค้า (คืนสินค้า)")} r={`-${baht(s.refunds.cash)}`} />}
              <Line l={t("เงินสดที่ควรมีในลิ้นชัก")} r={baht(s.expectedCash)} bold />
            </div>
          )}
          {outbox.entries.length > 0 && (
            <p className="rounded-lg bg-danger/10 p-3 text-sm text-danger">
              {t("มีบิลขายด่วน")}{" "}{outbox.entries.length}{" "}{t("บิลในเครื่องนี้ที่ยังไม่ได้ส่งขึ้นระบบ — ซิงก์ให้เสร็จก่อนปิดกะ ไม่เช่นนั้นยอดเงินสดจะไม่ตรง")}
            </p>
          )}
          <Field label={t("นับเงินสดได้จริง (บาท)")}>
            <Input type="number" inputMode="decimal" min={0} step="0.01" required value={cash} onChange={(e) => setCash(e.target.value)} />
          </Field>
          <Field label={t("หมายเหตุ")}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </Field>
          <ErrorText error={m.error} />
          <Button type="submit" className="w-full" loading={m.isPending} disabled={outbox.entries.length > 0}>
            {t("ยืนยันปิดกะ")}
          </Button>
        </form>
      )}
    </Modal>
  );
}

function Line({ l, r, bold }: { l: string; r: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "font-semibold" : ""}`}>
      <span>{l}</span>
      <span className="tabular-nums">{r}</span>
    </div>
  );
}
