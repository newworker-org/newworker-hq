// Duraklat per team per Brain (A1.3, migration 0053; data.md, brain.team_pauses). One key a paused team on its Brain's
// row; the key goes when it resumes. On the brain row, so the same walls hold it as hold_level3 and life. Written here and nowhere else, through POST /api/brains/:slug/teams/:team/pause and /resume.
// The loop's take, the funding of follow-ups, the house check and the record service's take read it with
// `teamFree` (the database's team_held), as they read worker_switch: a task is held when a team is paused in its
// Brain whose first step is the worker of its job's first task. A step already running finishes; its follow-ups are made and wait.

import { writeAudit } from "./audit.js";
import { writeHistory } from "./history.js";
import type { Tx } from "./tx.js";

/**
 * The SQL that holds a task of a paused team, for the task row named `alias` (a fixed name in this code, never a
 * value): true when the task may be taken: no team is paused in the task's Brain whose first step is the worker of
 * the job's first task. It asks the database's team_paused (0053), the record service's team_held with the caller's rights.
 */
export function teamFree(alias: "t" | "task" | "q"): string {
  // One opaque call, not a join: the database's team_paused (0053), the record service's team_held read with our own
  // rights. Written as a join, the pause changed the take's cached (generic) plan into a scan and sort of every due
  // task; a call is a filter on the rows the take walks in order, and with nothing paused it ends at the Brain's row.
  return `not public.team_paused(${alias}.brain_id, ${alias}.root_id)`;
}

export type TeamPauseRow = {
  team: string;
  reason: string;
  by: { id: string; name: string };
  at: string;
};

/** The teams paused in one Brain, with the reason, who and when. */
export async function pausesOfBrain(tx: Tx, brainId: string): Promise<TeamPauseRow[]> {
  const rows = await tx.query<{
    team: string;
    reason: string;
    by_id: string;
    by_name: string;
    at: string;
  }>(
    `select e.key as team, e.value ->> 'reason' as reason, e.value ->> 'by' as by_id,
            coalesce(pe.name, '') as by_name, e.value ->> 'at' as at
       from brain b cross join lateral jsonb_each(b.team_pauses) e
       left join person pe on pe.id::text = e.value ->> 'by'
      where b.id = $1
      order by e.key`,
    [brainId],
  );
  return rows.map((r) => ({
    team: r.team,
    reason: r.reason,
    by: { id: r.by_id, name: r.by_name },
    at: r.at,
  }));
}

/**
 * Pauses a team in a Brain with one line of reason, or pauses it again (the reason, its first step and who are
 * refreshed).
 * One audit line `team.pause` names the Brain and the team and keeps the reason, and one Geçmiş line (0057).
 * Null when no row changed: nothing is paused and nothing is written.
 */
export async function pauseTeam(
  tx: Tx,
  input: { brainId: string; team: string; firstWorker: string; reason: string; personId: string },
): Promise<TeamPauseRow | null> {
  const rows = await tx.query<{ at: string }>(
    `update brain
        set team_pauses = team_pauses || jsonb_build_object($2::text, jsonb_build_object(
              'first', $3::text, 'reason', $4::text, 'by', $5::text, 'at', to_json(now())#>>'{}'))
      where id = $1
      returning team_pauses -> $2::text ->> 'at' as at`,
    [input.brainId, input.team, input.firstWorker, input.reason, input.personId],
  );
  // No row changed (the Brain is gone, or a wall keeps this session off it): nothing is paused, no audit line.
  const at = rows[0]?.at;
  if (at === undefined) return null;
  await writeAudit(tx, input.personId, "team.pause", `brain:${input.brainId}`, {
    team: input.team,
    reason: input.reason,
  });
  await writeHistory(tx, {
    brainId: input.brainId,
    kind: "switch",
    act: "team_pause",
    personId: input.personId,
    target: input.team,
    source: "brain",
    sourceId: input.brainId,
    detail: { team: input.team, reason: input.reason },
  });
  const names = await tx.query<{ name: string }>("select name from person where id = $1", [
    input.personId,
  ]);
  return {
    team: input.team,
    reason: input.reason,
    by: { id: input.personId, name: names[0]?.name ?? "" },
    at,
  };
}

/** Resumes a team in a Brain. One audit line `team.resume` and one Geçmiş line when it was paused; false when not. */
export async function resumeTeam(
  tx: Tx,
  input: { brainId: string; team: string; personId: string },
): Promise<boolean> {
  const rows = await tx.query<{ team: string }>(
    "update brain set team_pauses = team_pauses - $2::text where id = $1 and team_pauses ? $2::text returning id as team",
    [input.brainId, input.team],
  );
  if (rows.length === 0) return false;
  await writeAudit(tx, input.personId, "team.resume", `brain:${input.brainId}`, {
    team: input.team,
  });
  await writeHistory(tx, {
    brainId: input.brainId,
    kind: "switch",
    act: "team_resume",
    personId: input.personId,
    target: input.team,
    source: "brain",
    sourceId: input.brainId,
    detail: { team: input.team },
  });
  return true;
}
