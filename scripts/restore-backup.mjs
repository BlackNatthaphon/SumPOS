#!/usr/bin/env node
// Turns a daily backup (backups/YYYY-MM-DD.jsonl.gz from R2) into SQL for `wrangler d1 execute`.
//
//   node scripts/restore-backup.mjs 2026-09-29.jsonl.gz > restore.sql
//   node scripts/restore-backup.mjs 2026-09-29.jsonl.gz --tenant <tenantId> > shop.sql   # one shop only
//   pnpm exec wrangler d1 execute sum-pos-db --remote --file restore.sql
//
// Full restore deletes each table's rows before inserting (run on an empty or broken DB).
// A single-shop restore deletes and re-inserts only that shop's rows.
import { createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";

const [file, ...rest] = process.argv.slice(2);
if (!file) {
  console.error("usage: node scripts/restore-backup.mjs <backup.jsonl.gz> [--tenant <id>]");
  process.exit(1);
}
const tenantIdx = rest.indexOf("--tenant");
const tenant = tenantIdx >= 0 ? rest[tenantIdx + 1] : null;

const lit = (v) => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "boolean") return v ? "1" : "0";
  return `'${String(v).replaceAll("'", "''")}'`;
};

const seen = new Set();
const out = process.stdout;
out.write("PRAGMA defer_foreign_keys = true;\n");

const lines = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
for await (const line of lines) {
  if (!line.trim()) continue;
  const { t: table, r: row } = JSON.parse(line);
  const scoped = tenant !== null;
  if (scoped) {
    const owner = table === "tenants" ? row.id : row.tenant_id;
    if (owner !== tenant) continue;
  }
  if (!seen.has(table)) {
    seen.add(table);
    if (!scoped) out.write(`DELETE FROM "${table}";\n`);
    else if (table === "tenants") out.write(`DELETE FROM "tenants" WHERE id = ${lit(tenant)};\n`);
    else out.write(`DELETE FROM "${table}" WHERE tenant_id = ${lit(tenant)};\n`);
  }
  const cols = Object.keys(row);
  out.write(`INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${cols.map((c) => lit(row[c])).join(", ")});\n`);
}
