// Follow-up tasks from the record service get their money here (task A2; data.md, "Where its
// money comes from"; worker.md, step 7 of the loop).
//
// The record service starts a follow-up task when it has read a file: waiting, by an event,
// after one of its own tasks, with budget 0. Here the worker loop gives such a task the budget on
// its worker's current card and sets it "queued". Only then does the loop's first step take it.
// A task with budget 0 can still run, but it can call no model: the money wrapper refuses it. So
// a card with no job (code only, no model) has its task set "queued" here with budget 0, the same
// rule as the loop's own follow-ups (startFollowUps in loop.ts).
//
// Which tasks. Only one the record service wrote (made_by "hq_ingest", which the database writes,
// never a login; migration 0006), of exactly the shape the database lets it write (migration 0004,
// policy task_ingest_follow_up), and no other task that waits:
//   - waiting, trigger "event", a parent, and no money at all: budget, spent and held are 0
//   - kind "intake", input {"record_id": "<text>"} and nothing else, asked by nobody, not a dry
//     run, never taken (attempts 0, no lease), no handover, no dedupe
//   - its parent is a task of "parser" or "fetcher" in the same Brain, and it is not one of theirs
//   - its worker has a current card whose starts_on names "record.parsed"
// A task of this shape that the access service wrote itself (made_by "hq_app") is never given
// money here. Tasks from before 0006 have made_by "unknown" and are never given money here either:
// they stay waiting, and data.md gives the query that lists them at deploy.
//
// When it stays waiting, and costs nothing: its worker is paused or has no current card; or its
// card names a job and has no budget above 0 in plain decimals, or the month has no cap, or no
// room for it. Nothing is written then, and the next round asks again. A card with no job is
// queued with budget 0 whatever its budget says: it adds nothing to the month and needs no room.
//
// The month's room. A budget given here is not money spent or held, so the wrapper's caps do
// not count it. This counts it, so the loop does not start more follow-up work than the month
// can pay: a task is given its budget only when the month's money as the caps count it (steps of
// the month plus every hold), plus what follow-up tasks given money before may still spend
// (budget minus spent minus held, for those still queued or running), plus this budget, stays
// within the month's cap. All of it under the month's lock (MONTH_LOCK), with a wait that ends,
// so two loops at once give out no more than the month holds.
//
// Once. The task's row is changed only while it is still waiting with budget 0, so a round that
// is run again, or whose answer to COMMIT was lost, gives no money twice. Each task given money
// writes one audit line, in the same piece of work.

import { writeAudit } from "./audit.js";
import { LockWaitEnded, lockTimedOut, MONTH_LOCK, type MonthWindow, monthSpend } from "./money.js";
import { teamFree } from "./team-pause.js";
import type { Tx } from "./tx.js";

/** The audit line of a follow-up task given its card's budget. */
export const FUNDED = "task.funded";

/** At most this many follow-up tasks get their money in one round. The next round takes more. */
export const FOLLOW_UPS_PER_ROUND = 20;

export type Funded = { task: string; worker: string; cardN: number; budgetUsd: string };

export type FundRound =
  | { kind: "done"; funded: Funded[]; waiting: { task: string; why: "month" }[] }
  | { kind: "busy" };

/**
 * Gives waiting follow-up tasks of the record service their card's budget and sets them "queued",
 * inside the month's cap; a card with no job, budget 0 (see the top of this file). "busy" when
 * the month's lock was not had within lockWaitMs: then nothing changed.
 */
export async function fundFollowUps(
  tx: Tx,
  input: { month: MonthWindow; lockWaitMs: number; limit?: number },
): Promise<FundRound> {
  if (!Number.isInteger(input.lockWaitMs) || input.lockWaitMs < 1) {
    throw new Error("the wait for the month's lock must be a whole number of milliseconds above 0");
  }
  await tx.query("select set_config('lock_timeout', $1, true)", [`${input.lockWaitMs}ms`]);
  try {
    await tx.query("select pg_advisory_xact_lock($1)", [MONTH_LOCK]);
  } catch (cause) {
    if (lockTimedOut(cause)) throw new LockWaitEnded("month", { cause });
    throw cause;
  }

  // Rows another round has locked are skipped, never waited for: that round is on them.
  const candidates = await tx.query<{
    id: string;
    worker: string;
    card_n: number;
    usd: string | null;
    no_job: boolean;
  }>(
    `select t.id::text as id, t.worker, w.n as card_n, w.card -> 'budget' ->> 'usd' as usd,
            not (w.card ? 'job') as no_job
       from task t
       join worker_card w on w.worker = t.worker and w.status = 'current'
       join task p on p.id = t.parent_id
      where t.state = 'waiting' and t.trigger = 'event' and t.parent_id is not null
        and t.made_by = 'hq_ingest'
        and t.budget_usd = 0 and t.spent_usd = 0 and t.held_usd = 0
        and t.kind = 'intake' and t.asked_by is null and not t.dry_run
        and t.attempts = 0 and t.lease_until is null and t.handover is null and t.dedupe is null
        and t.brain_id is not null and t.worker not in ('parser', 'fetcher')
        and jsonb_typeof(t.input) = 'object' and (t.input - 'record_id') = '{}'::jsonb
        and jsonb_typeof(t.input -> 'record_id') = 'string'
        and p.worker in ('parser', 'fetcher') and p.brain_id = t.brain_id
        and jsonb_typeof(w.card -> 'starts_on') = 'array'
        and (w.card -> 'starts_on') ? 'record.parsed'
        and (not (w.card ? 'job') or jsonb_typeof(w.card -> 'budget' -> 'usd') in ('number', 'string'))
        and not exists (select 1 from worker_switch s where s.worker = t.worker and s.paused)
        and ${teamFree("t")}
      order by t.created_at, t.id
      limit $1
      for update of t skip locked`,
    [input.limit ?? FOLLOW_UPS_PER_ROUND],
  );

  const funded: Funded[] = [];
  const waiting: { task: string; why: "month" }[] = [];
  const queued = async (c: (typeof candidates)[number], usd: string) => {
    await writeAudit(tx, null, FUNDED, `task:${c.id}`, {
      worker: c.worker,
      card_n: c.card_n,
      budget_usd: usd,
    });
    funded.push({ task: c.id, worker: c.worker, cardN: c.card_n, budgetUsd: usd });
  };
  let noCap = false;
  for (const c of candidates) {
    // No job: no model, so no money. Queued with budget 0, and the month's room is not asked.
    if (c.no_job) {
      const rows = await tx.query<{ id: string }>(
        `update task set state = 'queued', wake_at = now()
          where id = $1 and state = 'waiting' and budget_usd = 0
         returning id::text as id`,
        [c.id],
      );
      if (rows.length > 0) await queued(c, "0");
      continue;
    }
    // A budget in plain decimals above 0, or none: a broken card is never "no cap".
    if (c.usd === null || !/^\d+(\.\d+)?$/.test(c.usd) || /^[0.]+$/.test(c.usd)) continue;
    if (noCap) continue;
    const { month, monthCapUsd } = await monthSpend(tx, input.month);
    if (monthCapUsd === null) {
      noCap = true; // no cap for the month: nothing that needs money is given it
      continue;
    }
    const rows = await tx.query<{ id: string }>(
      `update task set budget_usd = $2::numeric, state = 'queued', wake_at = now()
        where id = $1 and state = 'waiting' and budget_usd = 0
          and $3::numeric
              + (select coalesce(sum(greatest(f.budget_usd - f.spent_usd - f.held_usd, 0)), 0)
                   from task f
                  where f.trigger = 'event' and f.parent_id is not null
                    and f.state in ('queued', 'running'))
              + $2::numeric <= $4::numeric
       returning id::text as id`,
      [c.id, c.usd, month, monthCapUsd],
    );
    if (rows.length === 0) {
      waiting.push({ task: c.id, why: "month" });
      continue;
    }
    await queued(c, c.usd);
  }
  return { kind: "done", funded, waiting };
}
