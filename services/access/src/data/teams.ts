// The two team reads (docs/contracts/api.md, "Teams and their window (C6)"). Tasks and steps are
// not knowledge tables: no Brain is named here, and the Brain of a task comes from its own row.
//
// A task belongs to a team when its worker is one of the team's steps. A worker that is a step of
// more than one team (checker is in three, reader and matcher in two) counts in each: its task shows in
// every one of those teams' windows.
//
// Where a task stands, for the counts and the filter ("bucket"):
//   stopped              state 'stopped' (a cap the money wrapper refused, or an archived Brain)
//   waiting_for_person   a task in state 'person' (0040), or one not stopped and not failed with an open queue_item
//   working              state 'queued', 'running' or 'waiting', with no open item. State 'waiting' is NOT a
//                        person: it is a record-service follow-up waiting for the loop to give it budget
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
    when t.state = 'person' or (t.state <> 'failed' and exists (
      select 1 from queue_item q where q.task_id = t.id and q.state = 'open')) then 'waiting_for_person'
    when t.state in ('queued', 'running', 'waiting') then 'working'
  end`;

/**
 * The counts, in one statement. Only tasks that are open are read: queued, running, waiting or stopped, and
 * any task with an open item (the planner finds those once, from the open items). Done and failed tasks
 * without an item are never touched. The open-item test is made once for each row read (`o.held`) and used by
 * the bucket and by both sums, so a task is in at most one of running, queued and waiting_for_person.
 * A task whose lease ran out (state 'running', lease_until past) is in neither running nor queued: it stays in
 * `working` (docs/contracts/api.md). A worker that holds it is `running`; a free queued or waiting task is `queued`.
 */
export const TEAM_COUNTS_SQL = `select t.worker,
       case
         when t.state = 'stopped' then 'stopped'
         when t.state = 'person' or (t.state <> 'failed' and o.held) then 'waiting_for_person'
         when t.state in ('queued', 'running', 'waiting') then 'working'
       end as bucket,
       count(*)::int as n,
       (count(*) filter (where t.state = 'running' and t.lease_until > now() and not o.held))::int as running,
       (count(*) filter (where t.state in ('queued', 'waiting')
          and (t.lease_until is null or t.lease_until <= now()) and not o.held))::int as queued
  from task t
  left join lateral (select exists (select 1 from queue_item q
                                     where q.task_id = t.id and q.state = 'open') as held) o on true
 where t.worker = any($1::text[])
   and (t.state in ('queued', 'running', 'waiting', 'stopped', 'person')
        or t.id in (select q.task_id from queue_item q where q.state = 'open' and q.task_id is not null))
 group by 1, 2`;

export type TeamCounts = {
  working: number;
  waiting_for_person: number;
  stopped: number;
  /** State 'running' with a lease that has not run out: a runner holds it. */
  running: number;
  /** State 'queued' or 'waiting', not held, no open item. */
  queued: number;
};

/** For each team (by its workers), the counts. A team with no task has zeros. */
export async function teamCounts(tx: Tx, teams: { key: string; workers: string[] }[]) {
  const rows = await tx.query<{
    worker: string;
    bucket: TeamBucket | null;
    n: number;
    running: number;
    queued: number;
  }>(TEAM_COUNTS_SQL, [[...new Set(teams.flatMap((t) => t.workers))]]);
  const counts = new Map<string, TeamCounts>();
  for (const team of teams) {
    const c: TeamCounts = { working: 0, waiting_for_person: 0, stopped: 0, running: 0, queued: 0 };
    for (const r of rows) {
      if (!team.workers.includes(r.worker)) continue;
      if (r.bucket !== null) c[r.bucket] += r.n;
      c.running += r.running;
      c.queued += r.queued;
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

const TASK_SQL = `select t.id, t.worker, t.kind, t.state, b.slug as brain_slug, b.name as brain_name,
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
        and ($6::timestamptz is null or date_trunc('milliseconds', t.created_at) = $6)
      order by t.created_at desc, t.id desc
      limit $5`;

const ms = (d: Date) => d.getTime();

/**
 * Cuts a page at a millisecond. `rows` is read with one row more than the limit, to know whether there is
 * more. Tasks made in one transaction share created_at, and "before" says only whole milliseconds, so a page
 * must never end inside such a group: the next page (older than the last kept row's moment) would miss the
 * rest of it. When the extra row shares the last row's millisecond, the trailing rows of that millisecond are
 * dropped (the next page has them) and `next` is the last kept row's moment. `whole` is set when all the
 * rows of the page share one millisecond: the caller must then read that whole group instead.
 */
export function cutPage(
  rows: TeamTaskRow[],
  limit: number,
): { rows: TeamTaskRow[]; next: Date | null; whole: Date | null } {
  const extra = rows[limit];
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  if (!extra || !last) return { rows: page, next: null, whole: null };
  if (ms(extra.started_at) !== ms(last.started_at)) {
    return { rows: page, next: last.started_at, whole: null };
  }
  const kept = page.filter((r) => ms(r.started_at) > ms(last.started_at));
  const keptLast = kept.at(-1);
  if (!keptLast) return { rows: page, next: null, whole: last.started_at };
  return { rows: kept, next: keptLast.started_at, whole: null };
}

/**
 * A team's tasks, newest first (by when the task was made: started_at), older than "before".
 * ended_at is the last step's moment for a task that is done, failed or stopped, else null.
 * "before" is compared in whole milliseconds, which is all the moment of a page says. A page is never cut
 * inside a group of tasks made in the same millisecond (see cutPage); a group bigger than the page is
 * returned whole, and so may be longer than the limit.
 */
export async function teamTasks(
  tx: Tx,
  workers: string[],
  page: { before: Date | null; limit: number; state: string | null },
): Promise<{ rows: TeamTaskRow[]; next: Date | null }> {
  const isBucket = (TEAM_BUCKETS as readonly string[]).includes(page.state ?? "");
  const read = (limit: number | null, exact: Date | null) =>
    tx.query<TeamTaskRow>(TASK_SQL, [workers, page.before, page.state, isBucket, limit, exact]);
  const cut = cutPage(await read(page.limit + 1, null), page.limit);
  if (cut.whole === null) return { rows: cut.rows, next: cut.next };
  return { rows: await read(null, cut.whole), next: cut.whole };
}

/** The page the call answers: rows as TaskLine, and "next" when there is more. Money only when `money`. */
export function taskLines(rows: TeamTaskRow[], next: Date | null, money: boolean) {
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
    next: next?.toISOString() ?? null,
  };
}
