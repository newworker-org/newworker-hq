// The trace of a task (docs/contracts/api.md, C6, GET /api/tasks/:id; brief T3): the task, and the steps
// of the task and of every task below it (parent_id), at most 6 levels and 2,000 tasks, and the first
// 2,000 steps, oldest first. Tasks and steps are not knowledge tables: no Brain is named here (as in
// data/teams.ts). Never a step's message, error, model, tokens or call_id: only what the contract lists.

import type { Tx } from "./tx.js";

/** The bounds of a trace (brief T3, "Bounds"). A longer trace is cut there. */
export const TRACE_DEPTH = 6;
export const TRACE_TASKS = 2000;
export const TRACE_STEPS = 2000;

export type TraceTaskRow = {
  id: string;
  worker: string;
  kind: string;
  state: string;
  handover: string | null;
  brain_id: string | null;
  slug: string | null;
  name: string | null;
};

/** A step as read, numbered in the trace's order (`n`), with its own worker for the station. */
export type TraceStepRow = {
  n: number;
  worker: string;
  verb: string;
  state: string;
  target: string | null;
  ms: number | null;
  claims: number;
  cost_usd: string;
  at: Date;
  reason: string | null;
};

const TASK_SQL = `select t.id, t.worker, t.kind, t.state, t.handover, t.brain_id, b.slug, b.name
  from task t left join brain b on b.id = t.brain_id
 where t.id = $1`;

const TREE_SQL = `with recursive tree (id, depth) as (
    select $1::uuid, 0
    union all
    select c.id, tree.depth + 1 from task c join tree on c.parent_id = tree.id where tree.depth < $2
  )
  select t.id, t.worker, t.created_at from tree join task t on t.id = tree.id limit $3`;

const STEPS_SQL = `select s.task_id, s.n, s.worker, s.verb, s.state, s.target, s.ms, s.claims,
       s.cost_usd::text as cost_usd, s.at, s.reason
  from run_step s
 where s.task_id = any($1::uuid[])
 order by s.at, s.task_id, s.n
 limit $2`;

/** The task and its steps in the trace's order, or null when there is no such task. Three statements. */
export async function taskTrace(
  tx: Tx,
  id: string,
): Promise<{ task: TraceTaskRow; steps: TraceStepRow[] } | null> {
  const task = (await tx.query<TraceTaskRow>(TASK_SQL, [id]))[0];
  if (!task) return null;
  const tree = await tx.query<{ id: string; worker: string; created_at: Date }>(TREE_SQL, [
    id,
    TRACE_DEPTH,
    TRACE_TASKS,
  ]);
  const made = new Map(tree.map((t) => [t.id, t.created_at.getTime()]));
  const rows = await tx.query<{
    task_id: string;
    n: number;
    worker: string;
    verb: string;
    state: string;
    target: string | null;
    ms: number | null;
    claims: number;
    cost_usd: string;
    at: Date;
    reason: string | null;
  }>(STEPS_SQL, [[...made.keys()], TRACE_STEPS]);
  // The reading: by `at`, then the task's created_at, then the step's own n.
  rows.sort(
    (a, b) =>
      a.at.getTime() - b.at.getTime() ||
      (made.get(a.task_id) ?? 0) - (made.get(b.task_id) ?? 0) ||
      (a.task_id < b.task_id ? -1 : a.task_id > b.task_id ? 1 : 0) ||
      a.n - b.n,
  );
  return {
    task,
    steps: rows.map((r, i) => ({
      n: i + 1,
      worker: r.worker,
      verb: r.verb,
      state: r.state,
      target: r.target,
      ms: r.ms,
      claims: r.claims,
      cost_usd: r.cost_usd,
      at: r.at,
      reason: r.reason,
    })),
  };
}
