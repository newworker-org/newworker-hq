// A changed or deleted file touches only its own passages (task B3).
//
// A file that changes is kept again: a new record with its own passages (and, later, its own meanings),
// beside the old record. Nothing of any other file is read or written. The old record is "stale" when a newer
// record of the same Brain has the same name and folder path and another SHA-256. A deleted file is a record
// whose passages are removed by name.
//
// Removing rows is the erase right (hq_maint, data.md "Erasing"): no service signs in with it. So the removal
// below runs in the transaction of a named job run by hand, which has stepped into that role. Here it is only
// the statement, and the tests run it as that role. It never touches a record that has facts: those are
// erased by the erase job of task C7, with the facts that stand on them. SQL takes parameters only.

import { inBrain, type Tx } from "./tx.js";

/** Records of files in the Brain that a newer record of the same name and path has replaced. */
export async function staleFileRecords(tx: Tx, brainId: string): Promise<string[]> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string }>(
      `select r.id::text from record r
        where r.brain_id = $1 and r.kind = 'file'
          and exists (select 1 from record n
                       where n.brain_id = r.brain_id and n.kind = 'file' and n.title = r.title
                         and n.path is not distinct from r.path and n.sha256 <> r.sha256
                         and n.fetched_at > r.fetched_at)
        order by r.fetched_at, r.id`,
      [brainId],
    );
    return rows.map((r) => r.id);
  });
}

export type RemovePassages = { removed: number; blockedByFacts: number };

/**
 * Deletes the passages of one record of the Brain, and only those. A record with a fact is left whole
 * (blockedByFacts says how many facts stand on it). Needs the erase right in the transaction it is given.
 */
export async function removeRecordPassages(
  tx: Tx,
  brainId: string,
  recordId: string,
): Promise<RemovePassages> {
  return inBrain(tx, brainId, async () => {
    const facts = await tx.query<{ n: number }>(
      `select count(*)::int as n from claim
        where brain_id = $1 and (record_id = $2
           or passage_id in (select id from passage where brain_id = $1 and record_id = $2))`,
      [brainId, recordId],
    );
    const blockedByFacts = facts[0]?.n ?? 0;
    if (blockedByFacts > 0) return { removed: 0, blockedByFacts };
    const gone = await tx.query<{ id: string }>(
      "delete from passage where brain_id = $1 and record_id = $2 returning id::text",
      [brainId, recordId],
    );
    return { removed: gone.length, blockedByFacts: 0 };
  });
}
