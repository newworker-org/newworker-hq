// Archive a Brain (api.md C12): its state becomes archived, its phase is kept, its queued and
// waiting tasks stop. A running task is left to end as it ends; the loop stops what it leaves.

import { writeAudit } from "./audit.js";
import type { Tx } from "./tx.js";

/** The handover of a task the archive stopped. Fixed words, no Brain words. */
export const ARCHIVED_HANDOVER = "brain archived";

export type ArchiveResult = "not_found" | "own" | { stopped: number };

/** One piece of work: lock the Brain, set it archived, stop its waiting work, one audit line. */
export async function archiveBrain(tx: Tx, slug: string, personId: string): Promise<ArchiveResult> {
  const rows = await tx.query<{ id: string; kind: string; state: string }>(
    "select id::text, kind, state from brain where slug = $1 for update",
    [slug],
  );
  const brain = rows[0];
  if (!brain) return "not_found";
  if (brain.kind === "own") return "own";
  if (brain.state === "archived") return { stopped: 0 };
  await tx.query("update brain set state = 'archived' where id = $1", [brain.id]);
  const stopped = await tx.query<{ n: number }>(
    `with s as (
       update task set state = 'stopped', handover = $2, lease_until = null
       where brain_id = $1 and state in ('queued', 'waiting')
       returning 1
     )
     select count(*)::int as n from s`,
    [brain.id, ARCHIVED_HANDOVER],
  );
  const n = stopped[0]?.n ?? 0;
  await writeAudit(tx, personId, "brain.archive", `brain:${brain.id}`, { stopped: n });
  return { stopped: n };
}
