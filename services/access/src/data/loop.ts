// What the worker loop (src/work/run.ts) reads and writes about its tasks: taking one with a
// lease, keeping it, ending it, and the follow-up tasks it starts (docs/contracts/worker.md,
// "The loop", steps 1, 2 and 7). Tasks are not sealed per Brain yet: no Brain is named here.
//
// The lease's token is "attempts": each take adds one. Every write below names the attempt it
// took the task with, so a runner whose lease ran out and was taken over writes nothing more.

import { writeAudit } from "./audit.js";
import { LockWaitEnded, lockTimedOut, MONTH_LOCK, type MonthWindow, monthSpend } from "./money.js";
import { teamFree } from "./team-pause.js";
import { inBrain, type Tx } from "./tx.js";

/** A task whose lease ran out this many times is failed, not taken again (as the record runner does). */
export const MAX_TAKES = 3;

export type TakenTask = {
  id: string;
  brainId: string | null;
  worker: string;
  kind: string;
  input: Record<string, unknown>;
  dryRun: boolean;
  attempts: number;
  parentId: string | null;
  card: { n: number; card: unknown };
};

/**
 * The next due task of one of "workers", with a short lease. Null when none is due.
 *
 * Due: queued with wake_at passed, or running with a lease that ran out. A running task with no
 * lease is held by a runner that started it itself (startTask, pnpm model:try): never taken.
 * Step 2 is in the same statement: a task whose worker is switched off, or has no current card,
 * is not taken and stays exactly as it was (call: "put back" without first taking it, so a
 * paused worker's task never moves). Rows another runner is taking are passed over.
 * With "waitWhenHeld" (the loop), a task of a Brain that holds level 3 back, whose worker's card names a job other
 * than "meaning" (never held back, events.md "Hold back level 3"), is not taken either: it waits, as it is, until the
 * switch goes off.
 */
export async function takeTask(
  tx: Tx,
  input: { workers: string[]; leaseSeconds: number; only?: string; waitWhenHeld?: boolean },
): Promise<TakenTask | null> {
  // A run that dies every time (out of memory, a host's time limit) is not taken again for good.
  await tx.query(
    `update task set state = 'failed', lease_until = null,
                     handover = 'Taken ' || attempts || ' times and its runner stopped each time; not taken again.'
      where worker = any($1::text[]) and state = 'running' and lease_until < now()
        and attempts >= $2`,
    [input.workers, MAX_TAKES],
  );
  const rows = await tx.query<{
    id: string;
    brain_id: string | null;
    worker: string;
    kind: string;
    input: Record<string, unknown>;
    dry_run: boolean;
    attempts: number;
    parent_id: string | null;
    card_n: number;
    card: unknown;
  }>(
    `with next as (
       select t.id from task t
        where t.worker = any($1::text[])
          and ($3::uuid is null or t.id = $3::uuid)
          and ((t.state = 'queued' and t.wake_at <= now())
            or (t.state = 'running' and t.lease_until < now()))
          and exists (select 1 from worker_card w where w.worker = t.worker and w.status = 'current')
          and not exists (select 1 from worker_switch s where s.worker = t.worker and s.paused)
          and ${teamFree("t")}
          and not exists (select 1 from brain b where b.id = t.brain_id and b.life <> 'active')
          and not ($4::boolean and exists (
                select 1 from brain b where b.id = t.brain_id and b.hold_level3
                   and exists (select 1 from worker_card w where w.worker = t.worker and w.status = 'current'
                                  and w.card ->> 'job' is not null and w.card ->> 'job' <> 'meaning')))
        order by t.wake_at, t.created_at
        limit 1
        for update of t skip locked)
     update task t set state = 'running', attempts = t.attempts + 1,
                       lease_until = now() + make_interval(secs => $2)
       from next where t.id = next.id
     returning t.id::text, t.brain_id::text, t.worker, t.kind, t.input, t.dry_run, t.attempts,
               t.parent_id::text,
               (select w.n from worker_card w where w.worker = t.worker and w.status = 'current') as card_n,
               (select w.card from worker_card w where w.worker = t.worker and w.status = 'current') as card`,
    [input.workers, input.leaseSeconds, input.only ?? null, input.waitWhenHeld === true],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    brainId: r.brain_id,
    worker: r.worker,
    kind: r.kind,
    input: r.input,
    dryRun: r.dry_run,
    attempts: r.attempts,
    parentId: r.parent_id,
    card: { n: r.card_n, card: r.card },
  };
}

/** Sets the lease to "seconds" from now. False when the task is no longer this runner's. */
export async function keepLease(
  tx: Tx,
  task: { id: string; attempts: number },
  seconds: number,
): Promise<boolean> {
  const rows = await tx.query(
    `update task set lease_until = now() + make_interval(secs => $3)
      where id = $1 and attempts = $2 and state = 'running' returning id`,
    [task.id, task.attempts, seconds],
  );
  return rows.length === 1;
}

/**
 * The same, and the task's row is held (for share) until the piece of work ends, so it cannot be
 * taken over while that work writes.
 */
export async function holdTask(tx: Tx, task: { id: string; attempts: number }): Promise<boolean> {
  const rows = await tx.query(
    "select 1 from task where id = $1 and attempts = $2 and state = 'running' for share",
    [task.id, task.attempts],
  );
  return rows.length === 1;
}

/** Whether the task is still running and this runner's. Nothing is written. */
export async function stillOurs(tx: Tx, task: { id: string; attempts: number }): Promise<boolean> {
  const rows = await tx.query(
    "select 1 from task where id = $1 and attempts = $2 and state = 'running'",
    [task.id, task.attempts],
  );
  return rows.length === 1;
}

/**
 * Ends a run: its state and handover, and no lease. A task the money wrapper already stopped (a
 * cap) is ended too, and stays stopped. False when the task is no longer this runner's.
 */
export async function endRun(
  tx: Tx,
  task: { id: string; attempts: number },
  state: "done" | "failed" | "stopped",
  handover: string,
): Promise<boolean> {
  const rows = await tx.query(
    `update task set state = case when state = 'stopped' then 'stopped' else $3 end,
                     handover = $4, lease_until = null
      where id = $1 and attempts = $2 and state in ('running', 'stopped') returning id`,
    [task.id, task.attempts, state, handover.slice(0, 1000)],
  );
  if (rows.length !== 1) return false;
  // Brief R4 item 6: wake on the event. A task of a Brain that ended (not one that only sleeps again through
  // endLater) wakes that Brain's waiting round root and close now; they check, and sleep again if not settled.
  // wait_seconds and settle_check_seconds stay as the fallback.
  await tx.query(
    `update task set wake_at = now()
      where id in (select t.id from task t
                    where t.brain_id = (select brain_id from task where id = $1)
                      and t.id <> $1 and t.state = 'queued' and t.wake_at > now()
                      and ((t.worker = 'research-plan' and t.parent_id is null) or t.worker = 'research-close')
                    order by t.wake_at limit 5)`,
    [task.id],
  );
  return true;
}

/**
 * A1.1. Ends a run that the money wrapper stopped at a cap (StopRun "budget"). A step it put to wait for a person (a
 * cap a number lifts; data/money.ts, refuse) keeps waiting, with the handover and its take given back when it was the
 * only one, as waitForPerson does: "person". With `stop` (a worker that holds other work for its result, a handler
 * with a giveUp), the wait becomes a stop with the reason cap: "stopped", and the run ends as any stop. "other": the
 * wrapper stopped it already, so the run ends as any stop. "lost": a person answered at once and the step went back in
 * line, or another runner holds it: this run writes nothing more.
 */
export async function endCapRun(
  tx: Tx,
  task: { id: string; attempts: number },
  handover: string,
  stop: boolean,
): Promise<"person" | "stopped" | "other" | "lost"> {
  const rows = await tx.query<{ state: "person" | "stopped" }>(
    `update task set handover = $3,
                     attempts = case when $4 or attempts <> 1 then attempts else 0 end,
                     state = case when $4 then 'stopped' else state end,
                     stop_reason = case when $4 then 'cap' end,
                     wait_reason = case when $4 then null else wait_reason end,
                     wait_since = case when $4 then null else wait_since end,
                     wait_until = case when $4 then null else wait_until end,
                     wait_item = case when $4 then null else wait_item end
      where id = $1 and attempts = $2 and state = 'person' and wait_reason = 'cap'
      returning state`,
    [task.id, task.attempts, handover.slice(0, 1000), stop],
  );
  if (rows[0]) return rows[0].state;
  const now = await tx.query<{ state: string; attempts: number }>(
    "select state, attempts from task where id = $1",
    [task.id],
  );
  const row = now[0];
  return row && row.state === "stopped" && row.attempts === task.attempts ? "other" : "lost";
}

/**
 * Ends a run that comes back later (HandlerResult.later): queued again, waking in "seconds", no
 * lease, with its handover. The take is given back when it was the only one, so a task that waits
 * many times is never failed by MAX_TAKES for waiting: attempts goes from 1 to 0. A cycle with
 * one take had only one runner, so no old runner can match the reset count. A cycle with a
 * lapsed lease (attempts above 1) keeps its count, so MAX_TAKES still catches a run that keeps
 * dying. Guarded like endRun: same id, same attempts, still running. A task the wrapper stopped
 * is not queued again: false, and the caller ends it with endRun.
 */
export async function endLater(
  tx: Tx,
  task: { id: string; attempts: number },
  seconds: number,
  handover: string,
  /**
   * Task R2 (review 4): "one" gives back this run's own take at any count (attempts - 1): a run that waits for the
   * model did not die, so a task that waits many times after a lease lapsed once is never failed by MAX_TAKES for
   * its waits, and the lapsed take still counts. A lapsed runner holds a lower count, which the next take never
   * matches. "only" (the default): given back only when it was the only one.
   */
  giveBack: "only" | "one" = "only",
): Promise<boolean> {
  const rows = await tx.query(
    `update task set state = 'queued', wake_at = now() + make_interval(secs => $3),
                     lease_until = null, handover = $4,
                     attempts = case when $5 = 'one' then greatest(attempts - 1, 0)
                                     when attempts = 1 then 0 else attempts end
      where id = $1 and attempts = $2 and state = 'running' returning id`,
    [task.id, task.attempts, seconds, handover.slice(0, 1000), giveBack],
  );
  return rows.length === 1;
}

/** The steps a task has already, oldest first: a run taken again sees what was done. */
export async function stepsOfTask(tx: Tx, taskId: string) {
  return tx.query<{
    n: number;
    kind: string;
    verb: string;
    target: string | null;
    state: string;
    cost_usd: string;
    /** What a handler wrote there: keys, ids and counts only (events.md). Null for most steps. */
    message: unknown;
    at: Date;
  }>(
    "select n, kind, verb, target, state, cost_usd::text, message, at from run_step where task_id = $1 order by n",
    [taskId],
  );
}

export type StartedFollowUp = { task: string; worker: string; budgetUsd: string };
export type FollowUpRound = {
  started: StartedFollowUp[];
  notStarted: { worker: string; why: "month" | "no_budget" | "there_already" | "chain" }[];
};

/**
 * Follow-up tasks for an event the run raised (step 7): one for each other worker whose current
 * card names the event in starts_on and is not switched off. Each starts "queued" with its
 * card's budget, given here, under the month's lock and inside the month's room as A2 counts it
 * (src/data/follow-ups.ts). So it is never in the record service's shape (waiting, budget 0),
 * and A2's step never gives it money again. No room: it is not started, and the answer says so.
 * At most one per parent and worker (the database's index task_one_follow_up).
 *
 * A card that names no job calls no model (worker.md: the Matcher's row; src/work/card.ts). It
 * starts "queued" with budget 0, whatever its budget.usd says: it is given no money, so the
 * month's room is not asked (call). Its run cannot spend: tools.ask refuses a card with no job,
 * and the money wrapper refuses any call of a task with budget 0. A card that names a job and
 * has no budget above 0 is not started ("no_budget").
 */
/** The ids a follow-up's input may hold, each with the fixed statement that finds it in the Brain. */
const INPUT_IDS: Record<string, string> = {
  record_id: "select 1 from record where brain_id = $1 and id = $2::uuid",
  thing_id: "select 1 from thing where brain_id = $1 and id = $2::uuid",
  claim_id: "select 1 from claim where brain_id = $1 and id = $2::uuid",
};

export async function startFollowUps(
  tx: Tx,
  input: {
    parent: { id: string; brainId: string | null; worker: string; kind: string };
    event: string;
    taskInput: Record<string, string>;
    month: MonthWindow;
    lockWaitMs: number;
    /**
     * A3.1: the team runner names the one worker to start (its team file's next step), in place of the cards whose
     * starts_on names the event; the event is then only the audit's word. A worker already in the chain may start
     * again: the runner has counted the file's loop limit.
     */
    worker?: string;
    /**
     * A3.3: when the runner's next step is the grader, the work it grades: a task of the same Brain, its worker and
     * the card version that did it. Written into the task's input as task_id, worker and card_n (data/grades.ts).
     */
    graded?: { taskId: string; worker: string; cardN: number };
  },
): Promise<FollowUpRound | { kind: "bad_input"; why: string }> {
  // Ids only, and each one in the parent's Brain: the next task must be able to read it.
  const brainId = input.parent.brainId;
  for (const [key, id] of Object.entries(input.taskInput)) {
    const sql = INPUT_IDS[key];
    if (!sql) return { kind: "bad_input", why: `"${key}" is not an id a follow-up may hold` };
    if (!brainId) return { kind: "bad_input", why: "the task has no Brain" };
    const found = await inBrain(tx, brainId, () => tx.query(sql, [brainId, id]));
    if (found.length === 0) return { kind: "bad_input", why: `${key} is not in the task's Brain` };
  }
  const graded = input.graded;
  if (graded) {
    if (!brainId) return { kind: "bad_input", why: "the task has no Brain" };
    const found = await tx.query(
      "select 1 from task where brain_id = $1 and id = $2::uuid and worker = $3",
      [brainId, graded.taskId, graded.worker],
    );
    if (found.length === 0 || !Number.isInteger(graded.cardN) || graded.cardN < 1) {
      return { kind: "bad_input", why: "the graded task is not in the task's Brain" };
    }
  }
  const taskInput: Record<string, string | number> = {
    ...input.taskInput,
    ...(graded ? { task_id: graded.taskId, worker: graded.worker, card_n: graded.cardN } : {}),
  };
  await tx.query("select set_config('lock_timeout', $1, true)", [`${input.lockWaitMs}ms`]);
  try {
    await tx.query("select pg_advisory_xact_lock($1)", [MONTH_LOCK]);
  } catch (cause) {
    if (lockTimedOut(cause)) throw new LockWaitEnded("month", { cause });
    throw cause;
  }
  // A job a person ended ("İşi bitir", migration 0040) starts nothing more: its running step finishes the step it was
  // on, and no follow-up reopens the job. The share lock waits for an end that is being written, or keeps it out.
  const parent = await tx.query<{ ended: boolean }>(
    "select stop_reason is not distinct from 'ended' as ended from task where id = $1 for share",
    [input.parent.id],
  );
  if (parent[0]?.ended) return { started: [], notStarted: [] };
  // A worker already in the chain of tasks that led here is not started again: no loop A, B, A.
  const cards = await tx.query<{
    worker: string;
    usd: string | null;
    no_model: boolean;
    chain: boolean;
  }>(
    `with recursive chain (id, worker, parent_id) as (
       select id, worker, parent_id from task where id = $3
       union
       select t.id, t.worker, t.parent_id from task t join chain c on t.id = c.parent_id)
     select w.worker, w.card -> 'budget' ->> 'usd' as usd, not (w.card ? 'job') as no_model,
            exists (select 1 from chain c where c.worker = w.worker) as chain
       from worker_card w
      where w.status = 'current'
        and (($4::text is null and w.worker <> $1
              and jsonb_typeof(w.card -> 'starts_on') = 'array' and (w.card -> 'starts_on') ? $2)
             or w.worker = $4::text)
        and not exists (select 1 from worker_switch s where s.worker = w.worker and s.paused)
      order by w.worker`,
    [input.parent.worker, input.event, input.parent.id, input.worker ?? null],
  );
  const round: FollowUpRound = { started: [], notStarted: [] };
  for (const c of cards) {
    if (c.chain && input.worker === undefined) {
      round.notStarted.push({ worker: c.worker, why: "chain" });
      continue;
    }
    // No job: no model, so no money. Otherwise the card's budget, in plain decimals above 0.
    let usd = "0";
    if (!c.no_model) {
      if (c.usd === null || !/^\d+(\.\d+)?$/.test(c.usd) || /^[0.]+$/.test(c.usd)) {
        round.notStarted.push({ worker: c.worker, why: "no_budget" });
        continue;
      }
      usd = c.usd;
      const { month, monthCapUsd } = await monthSpend(tx, input.month);
      if (monthCapUsd === null) {
        round.notStarted.push({ worker: c.worker, why: "month" });
        continue;
      }
      const room = await tx.query<{ fits: boolean }>(
        `select $1::numeric
                + (select coalesce(sum(greatest(f.budget_usd - f.spent_usd - f.held_usd, 0)), 0)
                     from task f
                    where f.trigger = 'event' and f.parent_id is not null
                      and f.state in ('queued', 'running'))
                + $2::numeric <= $3::numeric as fits`,
        [month, usd, monthCapUsd],
      );
      if (!room[0]?.fits) {
        round.notStarted.push({ worker: c.worker, why: "month" });
        continue;
      }
    }
    const rows = await tx.query<{ id: string }>(
      `insert into task (brain_id, worker, kind, trigger, input, parent_id, state, budget_usd)
       values ($1, $2, $3, 'event', $4::jsonb, $5, 'queued', $6::numeric)
       on conflict (parent_id, worker) where trigger = 'event' and parent_id is not null do nothing
       returning id::text`,
      [
        input.parent.brainId,
        c.worker,
        input.parent.kind,
        JSON.stringify(taskInput),
        input.parent.id,
        usd,
      ],
    );
    const id = rows[0]?.id;
    if (!id) {
      round.notStarted.push({ worker: c.worker, why: "there_already" });
      continue;
    }
    await writeAudit(tx, null, "task.follow_up", `task:${id}`, {
      parent: input.parent.id,
      event: input.event,
      worker: c.worker,
      budget_usd: usd,
    });
    round.started.push({ task: id, worker: c.worker, budgetUsd: usd });
  }
  return round;
}

/**
 * The oldest due task of these workers (the ones that call a model) in each Brain, or none: the tasks a "waiting"
 * note is written on, one for each Brain (src/work/loop.ts, waitNotes). Reads only; nothing is taken. Served by task_due.
 */
export async function dueModelTask(
  tx: Tx,
  workers: string[],
): Promise<{ id: string; worker: string; brainId: string }[]> {
  if (workers.length === 0) return [];
  return tx.query<{ id: string; worker: string; brainId: string }>(
    `select distinct on (brain_id) id::text, worker, brain_id::text as "brainId" from task
      where state = 'queued' and wake_at <= now() and worker = any($1::text[])
      order by brain_id, wake_at, id`,
    [workers],
  );
}

/**
 * The oldest due task in each Brain that holds level 3 back (brain.hold_level3), of these workers, whose current card
 * calls a model that is held back: the task a "waiting" note is written on (src/work/loop.ts, waitNotes). Reads only.
 */
export async function dueHeldTask(
  tx: Tx,
  workers: string[],
): Promise<{ id: string; worker: string; brainId: string }[]> {
  if (workers.length === 0) return [];
  return tx.query<{ id: string; worker: string; brainId: string }>(
    `select t.id::text, t.worker, t.brain_id::text as "brainId"
       from brain b
       cross join lateral (
         select t.id, t.worker, t.brain_id from task t
          where t.brain_id = b.id and t.state = 'queued' and t.wake_at <= now()
            and t.worker = any($1::text[])
            and exists (select 1 from worker_card w where w.worker = t.worker and w.status = 'current'
                           and w.card ->> 'job' is not null and w.card ->> 'job' <> 'meaning')
          order by t.wake_at, t.id
          limit 1) t
      where b.hold_level3`,
    [workers],
  );
}

/**
 * A3.1: the workers of the chain of tasks that led to this one, the job's first task first and this one last: the
 * team runner finds the team by the first, and counts a step's runs for its loop limit.
 */
export async function chainOfTask(tx: Tx, taskId: string): Promise<string[]> {
  const rows = await tx.query<{ worker: string }>(
    `with recursive chain (id, worker, parent_id, depth) as (
       select id, worker, parent_id, 0 from task where id = $1::uuid
       union all
       select t.id, t.worker, t.parent_id, c.depth + 1 from task t join chain c on t.id = c.parent_id
        where c.depth < 200)
     select worker from chain order by depth desc`,
    [taskId],
  );
  return rows.map((r) => r.worker);
}

/**
 * A3.3: the nearest task of a worker in the chain that led to a task (itself included), and the card version that
 * ran it: its newest step's, else the worker's current card. Null: the worker is not in the chain.
 */
export async function workInChain(
  tx: Tx,
  taskId: string,
  worker: string,
): Promise<{ taskId: string; cardN: number } | null> {
  const rows = await tx.query<{ id: string; card_n: number | null }>(
    `with recursive chain (id, worker, parent_id, depth) as (
       select id, worker, parent_id, 0 from task where id = $1::uuid
       union all
       select t.id, t.worker, t.parent_id, c.depth + 1 from task t join chain c on t.id = c.parent_id
        where c.depth < 200)
     select c.id::text,
            coalesce((select s.worker_version from run_step s where s.task_id = c.id and s.worker_version is not null
                       order by s.n desc limit 1),
                     (select w.n from worker_card w where w.worker = c.worker and w.status = 'current')) as card_n
       from chain c where c.worker = $2 order by c.depth limit 1`,
    [taskId, worker],
  );
  const r = rows[0];
  return r && r.card_n !== null ? { taskId: r.id, cardN: r.card_n } : null;
}

/** A3.3: the first task of a task's job (task.root_id, 0059), or null when there is no such task. */
export async function taskRoot(tx: Tx, taskId: string): Promise<string | null> {
  const rows = await tx.query<{ root_id: string | null }>(
    "select root_id::text from task where id = $1::uuid",
    [taskId],
  );
  return rows[0]?.root_id ?? null;
}

/** The worker and Brain of one task, or null when there is no such task. */
export async function taskWorker(
  tx: Tx,
  id: string,
): Promise<{ worker: string; brainId: string } | null> {
  const rows = await tx.query<{ worker: string; brainId: string }>(
    'select worker, brain_id::text as "brainId" from task where id = $1::uuid',
    [id],
  );
  return rows[0] ?? null;
}
