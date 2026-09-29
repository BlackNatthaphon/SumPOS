type Cell = string | number | null | undefined;

const escape = (v: Cell) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

/** Downloads rows as CSV. The BOM makes Excel open Thai text as UTF-8. */
export function downloadCsv(filename: string, header: string[], rows: Cell[][]) {
  const text = "﻿" + [header, ...rows].map((r) => r.map(escape).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Satang → plain baht number for spreadsheets (no currency symbol or grouping). */
export const csvBaht = (satang: number) => (satang / 100).toFixed(2);
