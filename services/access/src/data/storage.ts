// What a Brain keeps (api.md, Phase 6, "Storage"). The count is the Brain-scope `tally_sum` row
// `storage:bytes`, which the database keeps as records land. Never a sum over `record.bytes`.

import type { Tx } from "./tx.js";

/** The bytes this Brain keeps. Call inside `inBrain`. */
export async function storageUsed(tx: Tx, brainId: string): Promise<number> {
  const rows = await tx.query<{ n: string }>(
    "select coalesce(sum(n), 0)::text as n from tally_sum where brain_id = $1 and batch_id is null and key = 'storage:bytes'",
    [brainId],
  );
  return Number(rows[0]?.n ?? "0");
}
