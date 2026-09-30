// Everything a shop owns, for PDPA data export and permanent deletion.
import { eq, getTableName, is } from "drizzle-orm";
import { SQLiteTable, type SQLiteColumn } from "drizzle-orm/sqlite-core";
import * as schema from "../../db/schema";
import type { DB, Env } from "../env";
import { runBatch } from "./batch";

type TenantTable = SQLiteTable & { tenantId: SQLiteColumn };

/** Every table with a tenant_id column (tenant settings, orders, stock, audit…). */
export const TENANT_TABLES = (Object.values(schema) as unknown[]).filter((v): v is TenantTable => is(v, SQLiteTable) && "tenantId" in v);

// never exported: credentials and live sessions
const SECRET_FIELDS = new Set(["passwordHash", "pinHash", "lineToken", "lineSecret", "qrToken", "slipokApiKey"]);
const EXPORT_SKIP = new Set(["sessions"]);

export async function exportTenantData(db: DB, tenantId: string) {
  const tenant = await db.query.tenants.findFirst({ where: eq(schema.tenants.id, tenantId) });
  const data: Record<string, unknown[]> = { tenants: tenant ? [tenant] : [] };
  for (const table of TENANT_TABLES) {
    const name = getTableName(table);
    if (EXPORT_SKIP.has(name)) continue;
    const rows = (await db.select().from(table).where(eq(table.tenantId, tenantId))) as Record<string, unknown>[];
    data[name] = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !SECRET_FIELDS.has(k))));
  }
  return data;
}

/** Deletes the shop, every row it owns and its uploaded files. Irreversible. */
export async function purgeTenant(db: DB, env: Env, tenantId: string) {
  const counts: Record<string, number> = {};
  const statements = TENANT_TABLES.map((table) => db.delete(table).where(eq(table.tenantId, tenantId)).returning({ n: table.tenantId }));
  const results = (await runBatch(db, [...statements, db.delete(schema.tenants).where(eq(schema.tenants.id, tenantId))])) as unknown[][];
  TENANT_TABLES.forEach((table, i) => (counts[getTableName(table)] = results[i]?.length ?? 0));

  let files = 0;
  // logos/menu images and renewal payment slips
  for (const prefix of [`t/${tenantId}/`, `slips/${tenantId}/`]) {
    let cursor: string | undefined;
    do {
      const page = await env.FILES.list({ prefix, cursor });
      if (page.objects.length) await env.FILES.delete(page.objects.map((o) => o.key));
      files += page.objects.length;
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  return { counts, files };
}
