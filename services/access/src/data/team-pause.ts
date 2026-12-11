// Duraklat per team per Brain (A1.3, migration 0053; data.md, team_pause). One row a paused team in a Brain; the row
// goes when it resumes. Written here and nowhere else, through POST /api/brains/:slug/teams/:team/pause and /resume.
// The loop's take, the funding of follow-ups, the house check and the record service's take read it with
// `teamFree` (the database's team_held), as they read worker_switch: a task is held when a team is paused in its
// Brain whose first step is the worker of its job's first task. A step already running finishes; its follow-ups are made and wait.

import { writeAudit } from "./audit.js";
import type { Tx } from "./tx.js";

/**
 * The SQL that holds a task of a paused team, for the task row named `alias` (a fixed name in this code, never a
 * value): true when the task may be taken. The same test as the database's team_held (0053), which the record
 * service asks: a team paused in the task's Brain whose first step is the worker of the job's first task. Written out
 * here so the planner sees it; a Brain with nothing paused costs one empty read of team_pause's key.
 */
export function teamFree(alias: "t" | "task" | "q"): string {
  return `not exists (select 1 from team_pause p join task r on r.id = ${alias}.root_id
                       where p.brain_id = ${alias}.brain_id and p.first_worker = r.worker)`;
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
    `select p.team, p.reason, p.paused_by::text as by_id, pe.name as by_name,
            to_json(p.paused_at)#>>'{}' as at
       from team_pause p join person pe on pe.id = p.paused_by
      where p.brain_id = $1
      order by p.team`,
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
 * One audit line `team.pause` names the Brain and the team and keeps the reason (the Geçmiş line comes with G.1).
 */
export async function pauseTeam(
  tx: Tx,
  input: { brainId: string; team: string; firstWorker: string; reason: string; personId: string },
): Promise<TeamPauseRow> {
  const rows = await tx.query<{ at: string }>(
    `insert into team_pause (brain_id, team, first_worker, reason, paused_by) values ($1, $2, $3, $4, $5)
     on conflict (brain_id, team) do update
       set first_worker = excluded.first_worker, reason = excluded.reason, paused_by = excluded.paused_by, paused_at = now()
     returning to_json(paused_at)#>>'{}' as at`,
    [input.brainId, input.team, input.firstWorker, input.reason, input.personId],
  );
  await writeAudit(tx, input.personId, "team.pause", `brain:${input.brainId}`, {
    team: input.team,
    reason: input.reason,
  });
  const names = await tx.query<{ name: string }>("select name from person where id = $1", [
    input.personId,
  ]);
  return {
    team: input.team,
    reason: input.reason,
    by: { id: input.personId, name: names[0]?.name ?? "" },
    at: rows[0]?.at ?? new Date().toISOString(),
  };
}

/** Resumes a team in a Brain. One audit line `team.resume` when it was paused; false when it was not. */
export async function resumeTeam(
  tx: Tx,
  input: { brainId: string; team: string; personId: string },
): Promise<boolean> {
  const rows = await tx.query<{ team: string }>(
    "delete from team_pause where brain_id = $1 and team = $2 returning team",
    [input.brainId, input.team],
  );
  if (rows.length === 0) return false;
  await writeAudit(tx, input.personId, "team.resume", `brain:${input.brainId}`, {
    team: input.team,
  });
  return true;
}
