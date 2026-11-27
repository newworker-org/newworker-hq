// Tasks and beats: what a worker at work writes besides its steps (docs/contracts/events.md,
// "Alive"). Neither table is sealed per Brain yet. A task names its Brain in brain_id.

import type { TaskKind, TaskTrigger } from "@hq/contracts";
import type { Tx } from "./tx.js";

/** Our own Brain's id: the one Brain of kind "own" that the seed makes. Null before the seed. */
export async function ownBrainId(tx: Tx): Promise<string | null> {
  const rows = await tx.query<{ id: string }>("select id from brain where kind = 'own'");
  return rows[0]?.id ?? null;
}

export type NewTask = {
  brainId: string | null;
  worker: string;
  kind: TaskKind;
  trigger: TaskTrigger;
  askedBy: string | null;
  budgetUsd: string;
  dryRun: boolean;
};

/**
 * A task that starts at once: it is written as running, with no lease. Answers its id.
 *
 * For the later worker loop: a task that is "running" with lease_until null was started here,
 * by a runner that holds it (pnpm model:try, for one). It has not lapsed. The loop must not take
 * it up as if its lease ran out; only a lease_until in the past means its runner is gone.
 */
export async function startTask(tx: Tx, task: NewTask): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, asked_by, budget_usd, dry_run, state)
     values ($1, $2, $3, $4, $5, $6::numeric, $7, 'running') returning id`,
    [task.brainId, task.worker, task.kind, task.trigger, task.askedBy, task.budgetUsd, task.dryRun],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("the task was not written");
  return id;
}

/** Ends a running task as done or failed. A task that already stopped keeps its state. */
export async function endTask(
  tx: Tx,
  taskId: string,
  state: "done" | "failed",
  handover: string | null,
): Promise<string | null> {
  const rows = await tx.query<{ state: string }>(
    `update task set state = case when state = 'running' then $2 else state end,
                     handover = coalesce($3, handover), lease_until = null
      where id = $1 returning state`,
    [taskId, state, handover],
  );
  return rows[0]?.state ?? null;
}

/** The beat of a worker at work: its state and what it works on, at the database's time. */
export async function writeBeat(
  tx: Tx,
  beat: {
    worker: string;
    taskId: string;
    state: "working" | "waiting" | "idle";
    target: string | null;
  },
): Promise<void> {
  await tx.query(
    `insert into worker_beat (worker, task_id, state, target, at) values ($1, $2, $3, $4, now())
     on conflict (worker, task_id) do update
       set state = excluded.state, target = excluded.target, at = excluded.at`,
    [beat.worker, beat.taskId, beat.state, beat.target],
  );
}

/** The worker stopped work on this task: its beat goes. One row per worker at work. */
export async function endBeat(tx: Tx, worker: string, taskId: string): Promise<void> {
  await tx.query("delete from worker_beat where worker = $1 and task_id = $2", [worker, taskId]);
}
