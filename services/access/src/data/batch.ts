// The batch door's rows (model_batch, 0048; contract list 4, CA4). Only the money wrapper (src/model/) calls these.
//
// One row for each request sent by batch, written before it is sent, so a runner that starts again finds it and
// never sends it twice. Its hold stays in task.held_usd, as for every call (Money rule 3); the row keeps how much it
// is and the sweep's mark (Hold), so its step can take it back when the batch ends. The row moves to its end and its
// step is written in one piece of work: a request is settled once. The row holds no Brain text.

import type { ModelBatchState } from "@hq/contracts";
import { type Hold, type NewStep, type WrittenStep, writeStep } from "./money.js";
import type { Tx } from "./tx.js";

export type BatchRow = {
  id: string;
  task_id: string;
  target: string;
  model: string;
  worker_version: number | null;
  hold_usd: string;
  swept_up_to: string;
  request_sha256: string;
  batch_key: string | null;
  provider_batch_id: string | null;
  state: ModelBatchState;
  told_at: Date | null;
  created_at: Date;
  sending_at: Date | null;
  sent_at: Date | null;
  ended_at: Date | null;
};

/** The states of a request still out. */
export const BATCH_OUT: readonly ModelBatchState[] = ["gathering", "sending", "open"];
/** The ends of a request. */
export type BatchEnd = Exclude<ModelBatchState, "gathering" | "sending" | "open">;

const COLUMNS = `id::text, task_id::text, target, model, worker_version, hold_usd::text, swept_up_to::text,
  request_sha256, batch_key::text, provider_batch_id, state, told_at, created_at, sending_at, sent_at, ended_at`;

/** The latest request of a task's target, if any: the guard against a second send. */
export async function latestOf(tx: Tx, taskId: string, target: string): Promise<BatchRow | null> {
  const rows = await tx.query<BatchRow>(
    `select ${COLUMNS} from model_batch where task_id = $1 and target = $2
      order by created_at desc, id desc limit 1`,
    [taskId, target],
  );
  return rows[0] ?? null;
}

/**
 * A request held and waiting to be sent. Written right after its hold, before it can leave. False when the task's
 * target has a request out already (the unique index model_batch_one_out): another runner sent it, and this one must
 * not.
 */
export async function addRequest(
  tx: Tx,
  row: {
    id: string;
    taskId: string;
    target: string;
    model: string;
    workerVersion: number | null;
    hold: Hold;
    requestSha256: string;
  },
): Promise<boolean> {
  const rows = await tx.query(
    `insert into model_batch (id, task_id, target, model, worker_version, hold_usd, swept_up_to, request_sha256)
     values ($1, $2, $3, $4, $5, $6::numeric, $7::bigint, $8)
     on conflict (task_id, target) where state in ('gathering', 'sending', 'open') do nothing
     returning id`,
    [
      row.id,
      row.taskId,
      row.target,
      row.model,
      row.workerVersion,
      row.hold.usd,
      row.hold.sweptUpTo,
      row.requestSha256,
    ],
  );
  return rows.length > 0;
}

/**
 * These requests go into one send, under its key. Only those still gathering move: a request settled meanwhile
 * (not_sent) stays out of it. Returns the ids that moved, in the order given.
 */
export async function markSending(tx: Tx, ids: string[], batchKey: string): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `update model_batch set state = 'sending', batch_key = $2, sending_at = now()
      where id = any($1::uuid[]) and state = 'gathering'
     returning id::text`,
    [ids, batchKey],
  );
  const moved = new Set(rows.map((r) => r.id));
  return ids.filter((id) => moved.has(id));
}

/** The provider has the send: its batch id, and the time it was sent. */
export async function markOpen(tx: Tx, batchKey: string, providerBatchId: string): Promise<number> {
  const rows = await tx.query(
    `update model_batch set state = 'open', provider_batch_id = $2, sent_at = now()
      where batch_key = $1 and state = 'sending' returning id`,
    [batchKey, providerBatchId],
  );
  return rows.length;
}

/**
 * The provider batches that are open and were not looked at in the last `everySeconds`. Each is marked looked at
 * now, so two runners at once do not both look (rows another piece of work has locked are skipped).
 */
export async function dueBatches(tx: Tx, everySeconds: number): Promise<string[]> {
  const rows = await tx.query<{ provider_batch_id: string }>(
    `with due as (
       select id from model_batch
        where state = 'open'
          and (checked_at is null or checked_at < now() - make_interval(secs => $1::double precision))
        for update skip locked)
     update model_batch m set checked_at = now() from due where m.id = due.id
     returning m.provider_batch_id`,
    [everySeconds],
  );
  return [...new Set(rows.map((r) => r.provider_batch_id))];
}

/** The requests of a provider batch that are still open. */
export async function openOf(tx: Tx, providerBatchId: string): Promise<BatchRow[]> {
  const rows = await tx.query<BatchRow>(
    `select ${COLUMNS} from model_batch where provider_batch_id = $1 and state = 'open' order by id`,
    [providerBatchId],
  );
  return rows;
}

/**
 * Requests that cannot be out any more. Gathering for longer than `staleSeconds` and not in `mine` (the requests this
 * process still has in memory or on their way): one gathering in a process that stopped never left. Sending for
 * longer than `staleSeconds` since its send began, and not in `mine`: the send's answer was lost, and the request may
 * have reached the provider.
 */
export async function staleRequests(
  tx: Tx,
  staleSeconds: number,
  mine: string[],
): Promise<BatchRow[]> {
  return tx.query<BatchRow>(
    `select ${COLUMNS} from model_batch
      where not (id = any($2::uuid[]))
        and ((state = 'gathering' and created_at < now() - make_interval(secs => $1::double precision))
          or (state = 'sending' and sending_at < now() - make_interval(secs => $1::double precision)))
      order by created_at, id`,
    [staleSeconds, mine],
  );
}

/** Whether the task has a request out at the batch door, or one that ended and was not told yet. */
export async function anyFor(tx: Tx, taskId: string): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from model_batch
      where task_id = $1 and (state in ('gathering', 'sending', 'open') or told_at is null) limit 1`,
    [taskId],
  );
  return rows.length > 0;
}

/** What may change while a request is out: whether its task still runs, for which take, and its Brain's level-3 switch. */
export async function gateOf(
  tx: Tx,
  taskId: string,
): Promise<{ state: string; attempts: number; hold_level3: boolean } | null> {
  const rows = await tx.query<{ state: string; attempts: number; hold_level3: boolean }>(
    `select t.state, t.attempts, coalesce(b.hold_level3, false) as hold_level3
       from task t left join brain b on b.id = t.brain_id where t.id = $1`,
    [taskId],
  );
  return rows[0] ?? null;
}

/** The ids of the Brains with these slugs (the batch door's list, config/search.yaml batch_brains). */
export async function brainIdsOf(tx: Tx, slugs: readonly string[]): Promise<string[]> {
  if (slugs.length === 0) return [];
  const rows = await tx.query<{ id: string }>(
    "select id::text from brain where slug = any($1::text[]) order by slug",
    [slugs],
  );
  return rows.map((r) => r.id);
}

/** What a request's step says when it ends. The Brain, the worker and the call id come from the row and its task. */
export type BatchStep = Pick<
  NewStep,
  | "state"
  | "model"
  | "tokensIn"
  | "tokensOut"
  | "tokensCacheRead"
  | "tokensCacheWrite"
  | "tokensCacheWrite1h"
  | "costUsd"
  | "ms"
  | "error"
  | "at"
  | "monthZone"
>;

/**
 * A request ends: its row moves to `end` and its step is written with its call id, taking its hold back, in one
 * piece of work. Only a request still out moves, so a request is settled once; null when it was settled already.
 * A step whose costUsd is "hold" costs the row's hold: a request that may have been billed (Money rule 4).
 */
export async function settle(
  tx: Tx,
  id: string,
  end: BatchEnd,
  step: BatchStep,
): Promise<WrittenStep | null> {
  const rows = await tx.query<BatchRow & { worker: string }>(
    `update model_batch m set state = $2, ended_at = now()
       from task t
      where m.id = $1 and t.id = m.task_id and m.state in ('gathering', 'sending', 'open')
     returning m.id::text, m.task_id::text, m.target, m.worker_version, m.hold_usd::text,
               m.swept_up_to::text, t.worker`,
    [id, end],
  );
  const row = rows[0];
  if (!row) return null;
  return writeStep(
    tx,
    {
      ...step,
      costUsd: step.costUsd === "hold" ? row.hold_usd : step.costUsd,
      taskId: row.task_id,
      worker: row.worker,
      workerVersion: row.worker_version,
      kind: "model",
      verb: "asked",
      target: row.target,
      message: null,
      callId: row.id,
    },
    { usd: row.hold_usd, sweptUpTo: row.swept_up_to },
  );
}

/** A failed end was told to the task that asked: its next ask sends the request again. False when told already. */
export async function markTold(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx.query(
    `update model_batch set told_at = now()
      where id = $1 and told_at is null and state not in ('gathering', 'sending', 'open') returning id`,
    [id],
  );
  return rows.length > 0;
}

/** The step a request's end wrote, by its call id. */
export async function stepOfRequest(
  tx: Tx,
  row: Pick<BatchRow, "id" | "task_id">,
): Promise<{ step: WrittenStep; costUsd: string } | null> {
  const rows = await tx.query<{ n: number; seq: string; brain_id: string | null; cost: string }>(
    "select n, seq::text, brain_id, cost_usd::text as cost from run_step where task_id = $1 and call_id = $2::uuid",
    [row.task_id, row.id],
  );
  const got = rows[0];
  return got
    ? { step: { n: got.n, seq: Number(got.seq), brain_id: got.brain_id }, costUsd: got.cost }
    : null;
}
