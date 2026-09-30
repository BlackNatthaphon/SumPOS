import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";
import { downloadCsv } from "../../lib/csv";
import { Button, Card, Empty, ErrorText, Field, Input, Modal, PageHeader } from "../../components/ui";
import { DateRange, PRESETS, type Range } from "../../components/DateRange";
import { t } from "../../lib/i18n";

type Entry = { id: string; userId: string; name: string; inAt: number; outAt: number | null; branch: string | null };
type Summary = { userId: string; name: string; minutes: number; shifts: number; missingOut: number };

const hours = (m: number) => (m / 60).toFixed(1);

/** Clock-in records and hours per person, for pay. */
export function TimeClockPage() {
  const [range, setRange] = useState<Range>(PRESETS.find((p) => p.key === "mtd")!.range());
  const qs = new URLSearchParams({ from: range.from, to: range.to });
  const { data } = useQuery({ queryKey: ["timeclock", range], queryFn: () => api.get<{ entries: Entry[]; summary: Summary[] }>(`/timeclock?${qs}`) });
  const [edit, setEdit] = useState<Entry | null>(null);

  const exportCsv = () =>
    data &&
    downloadCsv(
      `timeclock_${range.from}_${range.to}.csv`,
      [t("พนักงาน"), t("สาขา"), t("เข้างาน"), t("ออกงาน"), t("ชั่วโมง")],
      data.entries.map((e) => [e.name, e.branch, fmtDateTime(e.inAt), e.outAt ? fmtDateTime(e.outAt) : "", e.outAt ? hours(Math.round((e.outAt - e.inAt) / 60000)) : ""]),
    );

  return (
    <>
      <PageHeader
        title={t("ลงเวลาพนักงาน")}
        actions={
          <Button variant="secondary" onClick={exportCsv} disabled={!data?.entries.length}>
            {t("ส่งออก CSV")}
          </Button>
        }
      />
      <p className="mb-4 text-sm text-muted">{t("พนักงานกด ⏱ บนหน้าขายหรือจอครัว แล้วใส่ PIN ของตัวเองเพื่อเข้า/ออกงาน")}</p>
      <div className="mb-4">
        <DateRange value={range} onChange={setRange} />
      </div>
      {!data?.summary.length ? (
        <Empty>{t("ยังไม่มีการลงเวลาในช่วงนี้")}</Empty>
      ) : (
        <>
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.summary.map((s) => (
              <Card key={s.userId}>
                <div className="font-semibold">{s.name}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{t("{0} ชม.", hours(s.minutes))}</div>
                <div className="text-sm text-muted">
                  {t("{0} กะ", s.shifts)}
                  {s.missingOut > 0 && <span className="text-danger"> · {t("ลืมออกงาน {0} ครั้ง", s.missingOut)}</span>}
                </div>
              </Card>
            ))}
          </div>
          <div className="overflow-x-auto rounded-xl border border-line bg-surface">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-left text-muted">
                <tr>
                  <th className="p-3">{t("พนักงาน")}</th>
                  <th className="p-3">{t("เข้างาน")}</th>
                  <th className="p-3">{t("ออกงาน")}</th>
                  <th className="p-3 text-right">{t("ชั่วโมง")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.entries.map((e) => (
                  <tr key={e.id} onClick={() => setEdit(e)} className="cursor-pointer hover:bg-surface-2">
                    <td className="p-3">{e.name}</td>
                    <td className="p-3">{fmtDateTime(e.inAt)}</td>
                    <td className="p-3">{e.outAt ? fmtDateTime(e.outAt) : <span className="text-warn">{t("ยังไม่ออก")}</span>}</td>
                    <td className="p-3 text-right tabular-nums">{e.outAt ? hours(Math.round((e.outAt - e.inAt) / 60000)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {edit && <EditPunch entry={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

/** datetime-local value in Bangkok time ↔ epoch ms */
const toLocal = (ts: number) => new Date(ts + 7 * 3600e3).toISOString().slice(0, 16);
const fromLocal = (v: string) => Date.parse(`${v}:00+07:00`);

function EditPunch({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const qc = useQueryClient();
  const [inAt, setIn] = useState(toLocal(entry.inAt));
  const [outAt, setOut] = useState(entry.outAt ? toLocal(entry.outAt) : "");
  const m = useMutation({
    mutationFn: () => api.put(`/timeclock/${entry.id}`, { inAt: fromLocal(inAt), outAt: outAt ? fromLocal(outAt) : null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["timeclock"] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={t("แก้เวลา · {0}", entry.name)}>
      <div className="space-y-4">
        <Field label={t("เข้างาน")}>
          <Input type="datetime-local" value={inAt} onChange={(e) => setIn(e.target.value)} />
        </Field>
        <Field label={t("ออกงาน")}>
          <Input type="datetime-local" value={outAt} onChange={(e) => setOut(e.target.value)} />
        </Field>
        <ErrorText error={m.error} />
        <Button className="w-full" loading={m.isPending} onClick={() => m.mutate()}>
          {t("บันทึก")}
        </Button>
      </div>
    </Modal>
  );
}
