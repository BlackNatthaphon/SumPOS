import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toSatang } from "../../../shared/money";
import { EXPENSE_CATEGORIES } from "../../../shared/schemas";
import { bkkIsoDate } from "../../../shared/time";
import { api } from "../../lib/api";
import { baht } from "../../lib/format";
import { csvBaht, downloadCsv } from "../../lib/csv";
import { Badge, Button, Empty, ErrorText, Field, Input, Modal, PageHeader } from "../../components/ui";
import { DateRange, PRESETS, type Range } from "../../components/DateRange";

interface Expense {
  id: string;
  category: string;
  amount: number;
  date: number;
  note: string | null;
  paidFromDrawer: boolean;
  userName: string | null;
}

const dayFmt = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeZone: "Asia/Bangkok" });

export function ExpensesPage() {
  const [range, setRange] = useState<Range>(PRESETS.find((p) => p.key === "mtd")!.range());
  const [edit, setEdit] = useState<Expense | "new" | null>(null);
  const { data } = useQuery({
    queryKey: ["expenses", range],
    queryFn: () => api.get<{ expenses: Expense[] }>(`/expenses?${new URLSearchParams({ from: range.from, to: range.to })}`).then((r) => r.expenses),
    placeholderData: (p) => p,
  });
  const total = data?.reduce((s, e) => s + e.amount, 0) ?? 0;

  return (
    <>
      <PageHeader title="ค่าใช้จ่าย" actions={<Button onClick={() => setEdit("new")}>บันทึกค่าใช้จ่าย</Button>} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <DateRange value={range} onChange={setRange} />
        <div className="flex items-center gap-3">
          <span className="font-semibold">รวม {baht(total)}</span>
          {!!data?.length && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                downloadCsv(
                  `expenses_${range.from}_${range.to}.csv`,
                  ["วันที่", "หมวด", "จำนวนเงิน", "จ่ายจากลิ้นชัก", "หมายเหตุ", "บันทึกโดย"],
                  data.map((e) => [bkkIsoDate(e.date), e.category, csvBaht(e.amount), e.paidFromDrawer ? "ใช่" : "", e.note, e.userName]),
                )
              }
            >
              ส่งออก CSV
            </Button>
          )}
        </div>
      </div>
      {!data?.length ? (
        <Empty>ยังไม่มีค่าใช้จ่ายในช่วงนี้ — บันทึกค่าเช่า ค่าแรง ค่าน้ำไฟ เพื่อดูกำไรสุทธิในหน้ารายงาน</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {data.map((e) => (
            <li key={e.id}>
              <button onClick={() => setEdit(e)} className="flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-surface-2">
                <span className="min-w-0">
                  <span className="font-medium">{e.category}</span> {e.paidFromDrawer && <Badge>จากลิ้นชัก</Badge>}
                  <span className="block truncate text-sm text-muted">
                    {dayFmt.format(e.date)}
                    {e.note && ` · ${e.note}`}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">{baht(e.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {edit && <ExpenseForm expense={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function ExpenseForm({ expense, onClose }: { expense: Expense | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    category: expense?.category ?? EXPENSE_CATEGORIES[0],
    amount: expense ? String(expense.amount / 100) : "",
    date: expense ? bkkIsoDate(expense.date) : bkkIsoDate(Date.now()),
    note: expense?.note ?? "",
    paidFromDrawer: expense?.paidFromDrawer ?? false,
  });
  const done = () => {
    qc.invalidateQueries({ queryKey: ["expenses"] });
    qc.invalidateQueries({ queryKey: ["reports"] });
    qc.invalidateQueries({ queryKey: ["shift"] });
    onClose();
  };
  const save = useMutation({
    mutationFn: () => {
      const body = { category: f.category.trim(), amount: toSatang(Number(f.amount || 0)), date: f.date, note: f.note.trim() || null, paidFromDrawer: f.paidFromDrawer };
      return expense ? api.put(`/expenses/${expense.id}`, body) : api.post("/expenses", body);
    },
    onSuccess: done,
  });
  const del = useMutation({ mutationFn: () => api.del(`/expenses/${expense!.id}`), onSuccess: done });

  return (
    <Modal open onClose={onClose} title={expense ? "แก้ไขค่าใช้จ่าย" : "บันทึกค่าใช้จ่าย"}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <datalist id="expense-categories">
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <Field label="หมวด">
          <Input required list="expense-categories" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="จำนวนเงิน (บาท)">
            <Input required type="number" min={0.01} step="0.01" autoFocus value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          </Field>
          <Field label="วันที่">
            <Input required type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
        </div>
        <Field label="หมายเหตุ">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} />
        </Field>
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-brand" checked={f.paidFromDrawer} onChange={(e) => setF({ ...f, paidFromDrawer: e.target.checked })} />
          <span>
            จ่ายด้วยเงินสดจากลิ้นชัก
            <span className="block text-xs text-muted">หักออกจากยอดเงินสดที่ควรมีของกะที่เปิดอยู่</span>
          </span>
        </label>
        <ErrorText error={save.error ?? del.error} />
        <div className="flex gap-2">
          {expense && (
            <Button type="button" variant="ghost" className="text-danger" onClick={() => confirm("ลบรายการนี้?") && del.mutate()}>
              ลบ
            </Button>
          )}
          <Button type="submit" className="flex-1" loading={save.isPending}>
            บันทึก
          </Button>
        </div>
      </form>
    </Modal>
  );
}
