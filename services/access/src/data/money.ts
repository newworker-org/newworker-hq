// What the money wrapper (src/model/) reads and writes. Routes, prices, budgets, tasks, steps
// and Queue items are not knowledge tables: no Brain is named for them. Tasks, steps and Queue
// items are not sealed per Brain yet (data.md, "What the seal stops"). So the Brain a step
// belongs to is always taken from its task's row here, never from what the caller says.

import type { PriceRow } from "../model/price.js";
import type { Tx } from "./tx.js";

export type TaskForMoney = {
  id: string;
  brain_id: string | null;
  worker: string;
  state: string;
  budget_usd: string;
};

/** Everything the wrapper needs to decide before a call, read in one piece of work. */
export type MoneyPlan = {
  task: TaskForMoney | null;
  model: string | null;
  price: PriceRow | null;
  monthCapUsd: string | null;
  spent: { task: string; worker: string; month: string };
};

const PRICE_COLUMNS = `model, to_char(valid_from, 'YYYY-MM-DD') as valid_from,
  usd_in::text, usd_out::text, usd_cache_read::text, usd_cache_write::text,
  usd_cache_write_1h::text, long_from_tokens, usd_in_long::text, usd_out_long::text,
  usd_cache_read_long::text, usd_cache_write_long::text, usd_cache_write_1h_long::text`;

/** The price row of a model that is valid on this day: the latest valid_from on or before it. */
export async function priceOn(tx: Tx, model: string, day: string): Promise<PriceRow | null> {
  const rows = await tx.query<PriceRow>(
    `select ${PRICE_COLUMNS} from model_price
      where model = $1 and valid_from <= $2::date
      order by valid_from desc limit 1`,
    [model, day],
  );
  return rows[0] ?? null;
}

/** Dollars spent by all steps written in [from, to), as exact text. */
export async function spentBetween(tx: Tx, from: Date, to: Date): Promise<string> {
  const rows = await tx.query<{ usd: string }>(
    "select coalesce(sum(cost_usd), 0)::text as usd from run_step where at >= $1 and at < $2",
    [from, to],
  );
  return rows[0]?.usd ?? "0";
}

export async function moneyPlan(
  tx: Tx,
  input: { taskId: string; worker: string; job: string; day: string; month: [Date, Date] },
): Promise<MoneyPlan> {
  const tasks = await tx.query<TaskForMoney>(
    "select id, brain_id, worker, state, budget_usd::text from task where id = $1",
    [input.taskId],
  );
  const routes = await tx.query<{ model: string }>("select model from model_route where job = $1", [
    input.job,
  ]);
  const model = routes[0]?.model ?? null;
  const price = model === null ? null : await priceOn(tx, model, input.day);
  const caps = await tx.query<{ usd: string }>(
    "select usd::text from budget where scope = 'month'",
  );
  const spent = await tx.query<{ task: string; worker: string }>(
    `select coalesce(sum(cost_usd), 0)::text as task,
            coalesce(sum(cost_usd) filter (where worker = $2), 0)::text as worker
       from run_step where task_id = $1`,
    [input.taskId, input.worker],
  );
  return {
    task: tasks[0] ?? null,
    model,
    price,
    monthCapUsd: caps[0]?.usd ?? null,
    spent: {
      task: spent[0]?.task ?? "0",
      worker: spent[0]?.worker ?? "0",
      month: await spentBetween(tx, input.month[0], input.month[1]),
    },
  };
}

/** One step, as the wrapper writes it. The Brain comes from the task row. */
export type NewStep = {
  taskId: string;
  worker: string;
  workerVersion: number | null;
  kind: "model" | "note";
  verb: string;
  target: string | null;
  state: "ok" | "failed" | "skipped";
  model: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  tokensCacheRead: number | null;
  tokensCacheWrite: number | null;
  costUsd: string;
  ms: number | null;
  error: string | null;
  message: unknown;
  at: Date;
};

export type WrittenStep = { n: number; seq: number; brain_id: string | null };

/**
 * Writes one step and adds its cost to the task's spent_usd. The task row is locked first, so
 * two steps of one task get the next numbers one after the other.
 */
export async function writeStep(tx: Tx, step: NewStep): Promise<WrittenStep> {
  const tasks = await tx.query<{ brain_id: string | null }>(
    "select brain_id from task where id = $1 for update",
    [step.taskId],
  );
  const task = tasks[0];
  if (!task) throw new Error(`there is no task ${step.taskId}`);
  const rows = await tx.query<{ n: number; seq: string; brain_id: string | null }>(
    `insert into run_step (task_id, n, brain_id, worker, worker_version, kind, verb, target, state,
                           model, tokens_in, tokens_out, tokens_cache_read, tokens_cache_write,
                           cost_usd, ms, error, message, at)
     values ($1, (select coalesce(max(n), 0) + 1 from run_step where task_id = $1), $2, $3, $4,
             $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::numeric, $15, $16, $17::jsonb, $18)
     returning n, seq::text, brain_id`,
    [
      step.taskId,
      task.brain_id,
      step.worker,
      step.workerVersion,
      step.kind,
      step.verb,
      step.target,
      step.state,
      step.model,
      step.tokensIn,
      step.tokensOut,
      step.tokensCacheRead,
      step.tokensCacheWrite,
      step.costUsd,
      step.ms,
      step.error,
      step.message === null || step.message === undefined ? null : JSON.stringify(step.message),
      step.at,
    ],
  );
  const row = rows[0];
  if (!row) throw new Error("the step was not written");
  await tx.query("update task set spent_usd = spent_usd + $2::numeric where id = $1", [
    step.taskId,
    step.costUsd,
  ]);
  return { n: row.n, seq: Number(row.seq), brain_id: row.brain_id };
}

/** A call that a rule refused: the task stops, and a "spend" item waits in the Queue. */
export type Refusal = {
  step: NewStep;
  title: string;
  payload: Record<string, string | number | boolean | null>;
};

export async function refuse(
  tx: Tx,
  refusal: Refusal,
): Promise<WrittenStep & { queueItem: string }> {
  const written = await writeStep(tx, refusal.step);
  // A task that already ended keeps its state. One that is still at work stops here.
  await tx.query(
    `update task set state = 'stopped', lease_until = null
      where id = $1 and state in ('queued', 'running', 'waiting')`,
    [refusal.step.taskId],
  );
  const items = await tx.query<{ id: string }>(
    `insert into queue_item (brain_id, kind, title, payload, task_id, worker)
     values ($1, 'spend', $2, $3::jsonb, $4, $5) returning id`,
    [
      written.brain_id,
      refusal.title,
      JSON.stringify(refusal.payload),
      refusal.step.taskId,
      refusal.step.worker,
    ],
  );
  const id = items[0]?.id;
  if (!id) throw new Error("the Queue item was not written");
  return { ...written, queueItem: id };
}
