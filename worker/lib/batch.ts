import type { BatchItem } from "drizzle-orm/batch";
import type { DB } from "../env";

/** db.batch for a dynamically built list; D1 runs it as one transaction. No-op when empty. */
export async function runBatch(db: DB, stmts: BatchItem<"sqlite">[]) {
  if (!stmts.length) return [];
  return db.batch(stmts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
}
