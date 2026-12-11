// A Brain's life (migration 0037; api.md C12 and "A Brain's life"): archive, unarchive, pause, resume.
// Archive: life becomes archived, the phase and state are kept, its queued and waiting tasks stop.
// A running task is left to end as it ends; the loop stops what it leaves.
// Pause: life becomes paused; the loop takes none of its tasks, which stay queued. Resume undoes it.
// The database refuses a move that is not allowed (trigger brain_life_move); these checks come first,
// so the answer is a plain word and not an error.

import { BRAIN_LIFE_MOVES, type BrainLife } from "@hq/contracts";
import { writeAudit } from "./audit.js";
import { writeHistory } from "./history.js";
import type { Tx } from "./tx.js";

/** The handover of a task the archive stopped. Fixed words, no Brain words. */
export const ARCHIVED_HANDOVER = "brain archived";

/** S2.3. A stopped task's log line, so the stop is a Geçmiş line of its own (0057's trigger on run_step). */
export const ARCHIVED_LINE = "Stopped: the Brain was archived.";

export type ArchiveResult = "not_found" | "own" | { stopped: number; brainId: string };

type LockedBrain = { id: string; kind: string; life: BrainLife };

async function lockBrain(tx: Tx, slug: string): Promise<LockedBrain | null> {
  const rows = await tx.query<LockedBrain>(
    "select id::text, kind, life from brain where slug = $1 for update",
    [slug],
  );
  return rows[0] ?? null;
}

/** One piece of work: lock the Brain, set it archived, stop its waiting work, one audit line. */
export async function archiveBrain(tx: Tx, slug: string, personId: string): Promise<ArchiveResult> {
  const brain = await lockBrain(tx, slug);
  if (!brain) return "not_found";
  if (brain.kind === "own") return "own";
  if (brain.life === "archived" || brain.life === "to_be_deleted")
    return { stopped: 0, brainId: brain.id };
  await tx.query("update brain set life = 'archived' where id = $1", [brain.id]);
  const stopped = await tx.query<{ n: number }>(
    `with s as (
       update task set state = 'stopped', handover = $2, lease_until = null, stop_reason = 'brain',
                       wait_reason = null, wait_since = null, wait_until = null, wait_item = null
       where brain_id = $1 and state in ('queued', 'waiting', 'person')
       returning id, brain_id, worker, (select o.wait_item from task o where o.id = task.id) as wait_item
     ),
     -- S2.3: the cards the stopped tasks waited on close, as a wait that ran out closes its card (endExpiredWaits):
     -- no step waits on them now, so an answer after an unarchive would put nothing back.
     c as (
       update queue_item q set state = 'dismissed', decision = 'archived', decided_at = now()
        where q.id in (select wait_item from s where wait_item is not null) and q.state = 'open'
       returning 1
     ),
     -- S2.3: one log line for each task stopped (a hand-over line), as the round of waits that ran out writes.
     l as (
       insert into run_step (task_id, n, brain_id, worker, kind, verb, state, error, at)
       select s.id, (select coalesce(max(r.n), 0) + 1 from run_step r where r.task_id = s.id), s.brain_id, s.worker,
              'note', 'brain_archived', 'skipped', $3, clock_timestamp()
         from s
       returning 1
     )
     select count(*)::int as n from s`,
    [brain.id, ARCHIVED_HANDOVER, ARCHIVED_LINE],
  );
  const n = stopped[0]?.n ?? 0;
  await writeAudit(tx, personId, "brain.archive", `brain:${brain.id}`, { stopped: n });
  await writeHistory(tx, {
    brainId: brain.id,
    kind: "switch",
    act: "archive",
    personId,
    source: "brain",
    sourceId: brain.id,
    detail: { from: brain.life, to: "archived", stopped: n },
  });
  return { stopped: n, brainId: brain.id };
}

/** The three plain moves besides the archive: pause, resume, unarchive. */
export type LifeMove = "pause" | "resume" | "unarchive";
const MOVE: Record<LifeMove, { from: BrainLife; to: BrainLife; action: string }> = {
  pause: { from: "active", to: "paused", action: "brain.pause" },
  resume: { from: "paused", to: "active", action: "brain.resume" },
  unarchive: { from: "archived", to: "active", action: "brain.unarchive" },
};

/**
 * "not_found"; "not_allowed" when the Brain's life is neither the move's start nor its end (for example
 * pause on an archived Brain); "own" for unarchive on our own Brain (it is never archived). A Brain already
 * where the move ends answers "same" and writes nothing. Otherwise the move and one audit line.
 * The tasks of a paused Brain stay as they are: queued ones wait, a running one ends as it ends.
 */
export async function moveLife(
  tx: Tx,
  slug: string,
  move: LifeMove,
  personId: string,
): Promise<"not_found" | "not_allowed" | "same" | "moved"> {
  const brain = await lockBrain(tx, slug);
  if (!brain) return "not_found";
  const { from, to, action } = MOVE[move];
  if (brain.life === to) return "same";
  if (brain.life !== from || !BRAIN_LIFE_MOVES[from].includes(to)) return "not_allowed";
  await tx.query("update brain set life = $2 where id = $1", [brain.id, to]);
  await writeAudit(tx, personId, action, `brain:${brain.id}`, { from, to });
  await writeHistory(tx, {
    brainId: brain.id,
    kind: "switch",
    act: move,
    personId,
    source: "brain",
    sourceId: brain.id,
    detail: { from, to },
  });
  return "moved";
}
