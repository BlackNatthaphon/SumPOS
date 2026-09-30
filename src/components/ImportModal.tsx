import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../lib/api";
import { downloadCsv, parseTable } from "../lib/csv";
import { Button, ErrorText, Modal } from "./ui";
import { t } from "../lib/i18n";

export interface ImportColumn {
  key: string;
  /** header in the template (Thai); English headers matching `key` are accepted too */
  label: string;
  required?: boolean;
  example: string;
}

/**
 * Spreadsheet import: download a template, fill it in Excel/Google Sheets, then upload the
 * CSV or paste the cells. Rows are checked here first so mistakes show before sending.
 */
export function ImportModal<Row>({
  title,
  columns,
  toRow,
  endpoint,
  templateName,
  onClose,
  onDone,
  initialText = "",
}: {
  /** pre-filled rows (e.g. read from a menu photo by AI), in the template's column order */
  initialText?: string;
  title: string;
  columns: ImportColumn[];
  /** a record keyed by column key → the API row, or an error message */
  toRow: (r: Record<string, string>) => Row | string;
  endpoint: string;
  templateName: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [text, setText] = useState(initialText);
  const table = text.trim() ? parseTable(text) : [];

  // find each column by its Thai label or English key; no header row → template order
  const header = table[0]?.map((h) => h.toLowerCase().replace(/\s*\*$/, "")) ?? [];
  const hasHeader = columns.some((c) => header.includes(c.label.toLowerCase()) || header.includes(c.key.toLowerCase()));
  const index = columns.map((c, i) => (hasHeader ? header.findIndex((h) => h === c.label.toLowerCase() || h === c.key.toLowerCase()) : i));
  const body = hasHeader ? table.slice(1) : table;
  const parsed = body.map((cells, n) => {
    const rec = Object.fromEntries(columns.map((c, i) => [c.key, index[i] >= 0 ? (cells[index[i]] ?? "") : ""]));
    const missing = columns.find((c) => c.required && !rec[c.key]);
    const row = missing ? t("ไม่มี “{0}”", missing.label) : toRow(rec);
    return { line: n + (hasHeader ? 2 : 1), rec, row };
  });
  const errors = parsed.filter((p) => typeof p.row === "string");
  const rows = parsed.filter((p) => typeof p.row !== "string").map((p) => p.row as Row);

  const m = useMutation({
    mutationFn: () => api.post<{ created: number; updated: number }>(endpoint, { rows }),
    onSuccess: onDone,
  });

  const template = () =>
    downloadCsv(
      templateName,
      columns.map((c) => c.label + (c.required ? " *" : "")),
      [columns.map((c) => c.example)],
    );

  const readFile = async (file: File) => setText(await file.text());

  return (
    <Modal open onClose={onClose} title={title} wide>
      {m.data ? (
        <div className="space-y-4 text-center">
          <p className="text-lg">{t("นำเข้าแล้ว: เพิ่มใหม่ {0} · อัปเดต {1}", m.data.created, m.data.updated)}</p>
          <Button onClick={onClose}>{t("เสร็จสิ้น")}</Button>
        </div>
      ) : (
        <div className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
            <li>
              {t("ดาวน์โหลดแบบฟอร์ม แล้วกรอกใน Excel หรือ Google Sheets")}{" "}
              <button type="button" onClick={template} className="font-medium text-brand underline">
                {t("ดาวน์โหลดแบบฟอร์ม (.csv)")}
              </button>
            </li>
            <li>{t("บันทึกเป็น CSV แล้วเลือกไฟล์ — หรือคัดลอกช่องจาก Excel มาวางด้านล่างได้เลย")}</li>
            <li>{t("รายการที่ชื่อ (หรือรหัส) ตรงกับของเดิมจะถูกอัปเดต ที่เหลือเพิ่มใหม่")}</li>
          </ol>
          <input
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void readFile(f);
            }}
            className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-surface-2 file:px-3 file:py-2"
          />
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            placeholder={columns.map((c) => c.label).join("\t")}
            className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs"
            aria-label={t("วางข้อมูลจาก Excel")}
          />
          {parsed.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm">
                {t("พร้อมนำเข้า {0} รายการ", rows.length)}
                {errors.length > 0 && <span className="text-danger"> · {t("มีปัญหา {0} แถว", errors.length)}</span>}
              </p>
              {errors.length > 0 && (
                <ul className="max-h-32 overflow-auto rounded-lg bg-danger/10 p-2 text-sm text-danger">
                  {errors.slice(0, 20).map((e) => (
                    <li key={e.line}>{t("แถว {0}: {1}", e.line, e.row as string)}</li>
                  ))}
                </ul>
              )}
              <div className="max-h-48 overflow-auto rounded-lg border border-line">
                <table className="w-full text-sm">
                  <thead className="bg-surface-2 text-left">
                    <tr>
                      {columns.map((c) => (
                        <th key={c.key} className="px-2 py-1 font-medium">
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.slice(0, 8).map((p) => (
                      <tr key={p.line} className={typeof p.row === "string" ? "text-danger" : ""}>
                        {columns.map((c) => (
                          <td key={c.key} className="border-t border-line px-2 py-1">
                            {p.rec[c.key]}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <ErrorText error={m.error} />
          <Button className="w-full" loading={m.isPending} disabled={!rows.length || errors.length > 0} onClick={() => m.mutate()}>
            {t("นำเข้า {0} รายการ", rows.length)}
          </Button>
        </div>
      )}
    </Modal>
  );
}

/** "1,250.50" / "฿45" → satang, or null when it is not a number. */
export function parseBaht(s: string) {
  const n = Number(s.replace(/[฿,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

export function parseNumber(s: string) {
  const n = Number(s.replace(/[,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}
