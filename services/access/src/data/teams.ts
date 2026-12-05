// The two team reads (docs/contracts/api.md, "Teams and their window (C6)"). Tasks and steps are
// not knowledge tables: no Brain is named here, and the Brain of a task comes from its own row.
//
// A task belongs to a team when its worker is one of the team's steps. A worker that is a step of
// two teams (reader, checker and matcher are) counts in both: its task shows in each team's window.
//
// Where a task stands, for the counts and the filter ("bucket"):
//   stopped              state 'stopped' (a cap the money wrapper refused, or an archived Brain)
//   waiting_for_person   state 'waiting', or a task not stopped and not failed with an open Bekleyen item
//   working              state 'queued' or 'running', with no open item
//   (done and failed tasks are in none of the three, unless an item is still open on a done one)
// money: `cost_usd` is the sum of the task's steps, or null when the asker may not see money.

import { TASK_STATES } from "@hq/contracts";
import type { Tx } from "./tx.js";

export const TEAM_BUCKETS = ["working", "waiting_for_person", "stopped"] as const;
export type TeamBucket = (typeof TEAM_BUCKETS)[number];
/** A "state" filter: a task state as stored, or one of the three counts' names. */
export const TASK_FILTERS: readonly string[] = [...TASK_STATES, ...TEAM_BUCKETS];

const BUCKET = `case
    when t.state = 'stopped' then 'stopped'
    when t.state = 'waiting' then 'waiting_for_person'
    when t.state <> 'failed' and exists (
      select 1 from queue_item q where q.task_id = t.id and q.state = 'open') then 'waiting_for_person'
    when t.state in ('queued', 'running') then 'working'
  end`;

export type TeamCounts = { working: number; waiting_for_person: number; stopped: number };

/** For each team (by its workers), the counts. A team with no task has zeros. */
export async function teamCounts(tx: Tx, teams: { key: string; workers: string[] }[]) {
  const rows = await tx.query<{ worker: string; bucket: TeamBucket | null; n: number }>(
    `select t.worker, ${BUCKET} as bucket, count(*)::int as n
       from task t where t.worker = any($1::text[]) group by 1, 2`,
    [[...new Set(teams.flatMap((t) => t.workers))]],
  );
  const counts = new Map<string, TeamCounts>();
  for (const team of teams) {
    const c: TeamCounts = { working: 0, waiting_for_person: 0, stopped: 0 };
    for (const r of rows) {
      if (r.bucket !== null && team.workers.includes(r.worker)) c[r.bucket] += r.n;
    }
    counts.set(team.key, c);
  }
  return counts;
}

export type TeamTaskRow = {
  id: string;
  worker: string;
  kind: string;
  state: string;
  brain_slug: string | null;
  brain_name: string | null;
  started_at: Date;
  ended_at: Date | null;
  cost_usd: string;
};

/**
 * A team's tasks, newest first (by when the task was made: started_at), older than "before".
 * ended_at is the last step's moment for a task that is done, failed or stopped, else null.
 * "before" is compared in whole milliseconds, which is all the moment of a page says.
 */
export async function teamTasks(
  tx: Tx,
  workers: string[],
  page: { before: Date | null; limit: number; state: string | null },
): Promise<TeamTaskRow[]> {
  const isBucket = (TEAM_BUCKETS as readonly string[]).includes(page.state ?? "");
  return tx.query<TeamTaskRow>(
    `select t.id, t.worker, t.kind, t.state, b.slug as brain_slug, b.name as brain_name,
            t.created_at as started_at,
            case when t.state in ('done', 'failed', 'stopped')
                 then coalesce(s.last_at, t.created_at) end as ended_at,
            coalesce(s.cost, 0)::text as cost_usd
       from task t
       left join brain b on b.id = t.brain_id
       left join lateral (select max(r.at) as last_at, sum(r.cost_usd) as cost
                            from run_step r where r.task_id = t.id) s on true
      where t.worker = any($1::text[])
        and ($2::timestamptz is null or date_trunc('milliseconds', t.created_at) < $2)
        and ($3::text is null or ($4::boolean = false and t.state = $3) or ($4::boolean and ${BUCKET} = $3))
      order by t.created_at desc, t.id desc
      limit $5`,
    [workers, page.before, page.state, isBucket, page.limit],
  );
}

/** The page the call answers: rows as TaskLine, and "next" when the page is full. Money only when `money`. */
export function taskLines(rows: TeamTaskRow[], limit: number, money: boolean) {
  const last = rows.at(-1);
  return {
    tasks: rows.map((r) => ({
      id: r.id,
      worker: r.worker,
      kind: r.kind,
      state: r.state,
      brain: r.brain_slug === null ? null : { slug: r.brain_slug, name: r.brain_name },
      started_at: r.started_at.toISOString(),
      ended_at: r.ended_at?.toISOString() ?? null,
      cost_usd: money ? Number(r.cost_usd) : null,
    })),
    next: rows.length === limit && last ? last.started_at.toISOString() : null,
  };
}
