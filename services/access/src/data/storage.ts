// What a Brain keeps (api.md, Phase 6, "Storage"). The count is the Brain-scope `tally_sum` row
// `storage:bytes`, which the database keeps as records land. Never a sum over `record.bytes`.

import { inBrain, type Tx } from "./tx.js";

/** The bytes this Brain keeps. Call inside `inBrain`. */
export async function storageUsed(tx: Tx, brainId: string): Promise<number> {
  const rows = await tx.query<{ n: string }>(
    "select coalesce(sum(n), 0)::text as n from tally_sum where brain_id = $1 and batch_id is null and key = 'storage:bytes'",
    [brainId],
  );
  return Number(rows[0]?.n ?? "0");
}

/**
 * Takes this Brain's storage lock for the rest of the transaction, then says whether `bytes` more fit
 * under `allowance`. Two keeps at the same moment queue on the lock, so the second one reads the
 * tally the first one added to. Call it in the same transaction that adds the record.
 */
export async function roomFor(
  tx: Tx,
  brainId: string,
  bytes: number,
  allowance: number,
): Promise<boolean> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`storage:${brainId}`]);
  return (await inBrain(tx, brainId, () => storageUsed(tx, brainId))) + bytes <= allowance;
}
