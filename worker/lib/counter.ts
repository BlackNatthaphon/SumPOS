/** Atomically increments and returns a per-tenant counter. */
export async function nextCounter(d1: D1Database, tenantId: string, key: string): Promise<number> {
  const row = await d1
    .prepare(
      `INSERT INTO counters (tenant_id, key, value) VALUES (?1, ?2, 1)
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = value + 1
       RETURNING value`,
    )
    .bind(tenantId, key)
    .first<{ value: number }>();
  return row!.value;
}
