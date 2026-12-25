// What the money wrapper (src/model/) reads and writes. Routes, prices, budgets, tasks, steps
// and Queue items are not knowledge tables: no Brain is named for them. Tasks, steps and Queue
// items are not sealed per Brain yet (data.md, "What the seal stops"). So the Brain a step
// belongs to is always taken from its task's row here, never from what the caller says.
//
// Money that is held (data.md, "Money in a task"). A call holds its worst case in task.held_usd
// from just before it is sent until its step is written. Then the hold goes and the step's real
// cost goes into task.spent_usd (reserve and writeStep below). So spent_usd is money spent, the
// cost of the steps written, and nothing else. The caps are checked against spent plus held,
// under locks, so calls sent at the same time cannot all pass a cap that only one of them fits
// under.

import { ALLOWANCE_LEVELS, RAISABLE_CAPS, type ReasonCode } from "@hq/contracts";
import { brainMonthOf } from "../model/brain-month.js";
import type { PriceRow } from "../model/price.js";
import { writeAudit } from "./audit.js";
import { type RoundRoot, roundOf, roundSpend } from "./rounds.js";
import { type OpenRun, openRun, RUN_FULL, RUN_WARNED } from "./runs.js";
import { inBrain, memberBrainOf, type Tx } from "./tx.js";
import { NEVER_WAITS_AT_CAP, waitDaysOf } from "./wait-days.js";

export type TaskForMoney = {
  id: string;
  brain_id: string | null;
  worker: string;
  state: string;
  budget_usd: string;
};

/** Money spent or held, as exact decimal text. */
export type Spend = {
  /** The task's money: spent (spent_usd, or the sum of its steps if that were ever more) plus held. */
  task: string;
  /**
   * The month's money: every step written in the month, plus what calls on their way hold now,
   * plus the holds kept in the month for billed calls with no step (markUnrecorded).
   */
  month: string;
  /** The month's cap (budget row "month"). Null when there is no such row. */
  monthCapUsd: string | null;
  /**
   * The most this whole copy of HQ may ever spend (budget row "total"), and what it has spent and holds, over every
   * month (totalSpend). Null when there is no such row: then nothing but the other caps holds.
   */
  total: TotalSpend | null;
  /** The run that is open now, with its money (./runs.ts). Null when none is. */
  run: OpenRun | null;
  /**
   * The research round the task belongs to (./rounds.ts): its root task, its cap and the money
   * every task of the round has spent or holds. Null for a task in no round.
   */
  round: { taskId: string; capUsd: string; spentUsd: string } | null;
  /**
   * The task's Brain's month (page 3, S3-12): its open package's work allowance, the lifts a
   * founder gave for this month, Ask's reserve, and what every task of the Brain spent in the
   * Brain's calendar month plus what they hold now. Null when the task has no Brain, its Brain
   * has no open package (a prospect's Brain runs on the house numbers), or no month was given.
   */
  brain: BrainSpend | null;
  /**
   * S2.1. The task's team in its Brain's month: the package's per-team allowance (per_team_usd) and what every job of
   * the team in this Brain spent in the Brain's month plus what it holds now. A job is the team's when its first task's
   * worker is the team's first step (the rule of the team pause, 0053). Null when the task has no team, no Brain month
   * was read, or its package sets no per-team allowance.
   */
  team: TeamSpend | null;
  /**
   * S2.1. What is left of Ask's reserve in every Brain this month, summed: each Brain's reserve (the package in force
   * today) less what its Ask spent and holds in the Brain's month, never below 0. Work other than Ask stops at the
   * house month less this, so every Brain's Ask still answers when the house month is nearly gone. For an Ask call it
   * is every other Brain's: one Brain's Ask never spends another Brain's reserve. "0" with no Brain month read, or in
   * a customer's session.
   */
  houseReserveUsd: string;
  /**
   * A run of a customer's team (./customer/run-money.ts): what the customer's product may spend in this month of the
   * customer, and what its runs spent and hold. Left out for HQ's own work.
   */
  product?: { capUsd: string; spentUsd: string };
};

/** The total of a whole copy of HQ (Spend.total). Exact decimal text. */
export type TotalSpend = { capUsd: string; spentUsd: string };

/** A Brain's month as its package counts it. Exact decimal text. */
export type BrainSpend = {
  monthUsd: string;
  liftUsd: string;
  askReserveUsd: string;
  spentUsd: string;
  /** The package's allowance for one team in one month; null when it sets none. */
  perTeamUsd: string | null;
};

/** A team's month in one Brain (Spend.team). Exact decimal text. */
export type TeamSpend = {
  /** The team's first step (the worker of its jobs' first task). */
  first: string;
  /** The team's key in config/teams.yaml. */
  key: string;
  capUsd: string;
  spentUsd: string;
};

/**
 * S2.1. What the caps need besides the task: which teams there are, by their first step (worker -> team key), and
 * whether the call is Ask's (Ask stops at the whole house month, so the house reserves are not read for it).
 */
export type CapInput = {
  teamFirsts?: Readonly<Record<string, string>>;
  ask?: boolean;
};

/** The worker that answers Ask (src/work/ask-runner.ts). Its calls may use the Brain's Ask reserve. One name for the
 * wrapper (model/index.ts takes it from here) and for the house reserve. */
export const ASK_WORKER = "answerer";

/**
 * A Brain's calendar month (ruling P42): [from, to) in the month's time zone, its first day as
 * YYYY-MM-01 (how package_lift names the month it lifts), and today's date there (which package
 * is in force).
 */
export type BrainMonth = { from: Date; to: Date; firstDay: string; today: string };

/** Everything the wrapper needs to decide before a call, read in one piece of work. */
export type MoneyPlan = {
  task: TaskForMoney | null;
  model: string | null;
  price: PriceRow | null;
  spend: Spend;
  /** The task's Brain holds level 3 text back (brain.hold_level3), read with the task. False for a task with no Brain. */
  holdLevel3: boolean;
};

/**
 * The month as the caps see it: its steps are those written in [from, to). Holds of calls on
 * their way have no window: what every task holds now counts, however long ago the task was
 * made. A task may wait for a long time (state "waiting", wake_at), and a hold is money on its
 * way now. A hold kept for a billed call with no step (markUnrecorded) is money spent in the
 * month its step was lost: it counts in that month only, by the time of its audit line, and by
 * the amount that line keeps ("kept_usd"), so other calls of the task on their way still count.
 * Its run counts it for good (events.md, "A hold with no step").
 */
export type MonthWindow = { from: Date; to: Date };

const PRICE_COLUMNS = `model, to_char(valid_from, 'YYYY-MM-DD') as valid_from,
  usd_in::text, usd_out::text, usd_cache_read::text, usd_cache_write::text,
  usd_cache_write_1h::text, long_from_tokens, usd_in_long::text, usd_out_long::text,
  usd_cache_read_long::text, usd_cache_write_long::text, usd_cache_write_1h_long::text,
  batch_percent::text`;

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
    `select ((select coalesce(sum(cost_usd), 0) from run_step where at >= $1 and at < $2)
           + (select coalesce(sum(cost_usd), 0) from spend_kept where at >= $1 and at < $2))::text as usd`,
    [from, to],
  );
  return rows[0]?.usd ?? "0";
}

/**
 * Contract list 7, line 3. Dollars spent today: the steps written (with spend_kept) since today's 00:00 in
 * Europe/Istanbul, up to `now`, the day GET /api/live/today counts its lines in. Exact text, as spentBetween gives it.
 */
export async function spentToday(tx: Tx, now: Date): Promise<string> {
  const rows = await tx.query<{ start: Date }>(
    `select (($1::timestamptz at time zone 'Europe/Istanbul')::date::timestamp
              at time zone 'Europe/Istanbul') as start`,
    [now],
  );
  const start = rows[0]?.start;
  if (!start) throw new Error("the day was not worked out");
  // The end is just past now, so a step written at this moment counts.
  return spentBetween(tx, start, new Date(now.getTime() + 1));
}

/**
 * The month's money as the top bar shows it (api.md, GET /api/month): the cost of the steps
 * written in the month's window (with spend_kept, 0041), and the month's cap. Only steps' cost: never what tasks
 * hold or have put in task.spent_usd (events.md, "Money", rule 7). Exact decimal text.
 */
export async function monthMoney(
  tx: Tx,
  month: MonthWindow,
): Promise<{ spentUsd: string; capUsd: string | null }> {
  // spentBetween, not a copy of its SQL: the model tests hold it to the caps' own count.
  const spentUsd = await spentBetween(tx, month.from, month.to);
  const rows = await tx.query<{ cap: string | null }>(
    "select usd::text as cap from budget where scope = 'month'",
  );
  return { spentUsd, capUsd: rows[0]?.cap ?? null };
}

/**
 * The month's money as the caps count it (MonthWindow), as one SQL expression. The arguments
 * are the numbers of the statement's parameters that hold the window's start and end and the
 * action UNRECORDED. Only parameter numbers go into the text, never a value.
 */
function monthMoneySql(from: number, to: number, unrecorded: number): string {
  // spend_kept: the cost of steps an erase took away (0041), and of every step of a customer's run (0101). Its month
  // keeps it. spend_held: what calls on their way in customers' runs hold.
  return `((select coalesce(sum(cost_usd), 0) from run_step where at >= $${from} and at < $${to})
        + (select coalesce(sum(cost_usd), 0) from spend_kept where at >= $${from} and at < $${to})
        + (select coalesce(sum(usd), 0) from spend_held)
        + (select coalesce(sum(greatest(t.held_usd - coalesce(
                    (select sum(coalesce(a.detail->>'kept_usd', a.detail->>'held_usd')::numeric)
                       from audit a
                      where a.action = $${unrecorded} and a.object = 'task:' || t.id::text
                        and not (a.at >= $${from} and a.at < $${to})), 0), 0)), 0)
             from task t where t.held_usd > 0))`;
}

/** What the month has spent and holds now, as the caps count it, and the month's cap. */
export async function monthSpend(
  tx: Tx,
  month: MonthWindow,
): Promise<{ month: string; monthCapUsd: string | null }> {
  const rows = await tx.query<{ month: string; cap: string | null }>(
    `select ${monthMoneySql(1, 2, 3)}::text as month,
            (select usd::text from budget where scope = 'month') as cap`,
    [month.from, month.to, UNRECORDED],
  );
  return { month: rows[0]?.month ?? "0", monthCapUsd: rows[0]?.cap ?? null };
}

/**
 * The budget row "total" and what counts against it: every step ever written, the cost of steps an erase took away
 * and of every step of a customer's run (spend_kept, 0041 and 0101), what every task and every customer's run holds now,
 * and the holds kept for a billed call with no step (markUnrecorded) whose task is gone. No month and no erase gives any of it back. Null when there is no such row.
 */
export async function totalSpend(tx: Tx): Promise<TotalSpend | null> {
  const caps = await tx.query<{ cap: string }>(
    "select usd::text as cap from budget where scope = 'total'",
  );
  const capUsd = caps[0]?.cap;
  if (capUsd === undefined) return null;
  const rows = await tx.query<{ spent: string }>(
    `select ((select coalesce(sum(cost_usd), 0) from run_step)
           + (select coalesce(sum(cost_usd), 0) from spend_kept)
           + (select coalesce(sum(held_usd), 0) from task)
           + (select coalesce(sum(usd), 0) from spend_held)
           + (select coalesce(sum(coalesce(a.detail->>'kept_usd', a.detail->>'held_usd')::numeric), 0)
                from audit a
               where a.action = $1
                 and not exists (select 1 from task t where 'task:' || t.id::text = a.object)))::text as spent`,
    [UNRECORDED],
  );
  const spentUsd = rows[0]?.spent;
  if (spentUsd === undefined) throw new Error("the total was not worked out");
  return { capUsd, spentUsd };
}

/** What the task and the month have spent and hold now. */
export async function spendOf(
  tx: Tx,
  taskId: string,
  month: MonthWindow,
  /** The task's round when the caller knows it (null: none). Left out: it is looked up. */
  known?: RoundRoot | null,
  brainMonth?: BrainMonth,
  caps: CapInput = {},
): Promise<Spend> {
  const rows = await tx.query<{ task: string; month: string; cap: string | null }>(
    `select
       (select greatest(t.spent_usd,
                        (select coalesce(sum(s.cost_usd), 0) from run_step s where s.task_id = t.id))
               + t.held_usd
          from task t where t.id = $1)::text as task,
       ${monthMoneySql(2, 3, 4)}::text as month,
       (select usd::text from budget where scope = 'month') as cap`,
    [taskId, month.from, month.to, UNRECORDED],
  );
  const row = rows[0];
  const root = known === undefined ? await roundOf(tx, taskId) : known;
  // The house reserves first: reading them names other Brains, one at a time, for this transaction. brainSpend then
  // names the task's own Brain, as the rest of the call's work expects.
  const houseReserveUsd =
    brainMonth === undefined || row?.cap == null
      ? "0"
      : await houseReserve(tx, brainMonth, caps.ask === true ? taskId : null);
  const brain = brainMonth === undefined ? null : await brainSpend(tx, taskId, brainMonth);
  return {
    task: row?.task ?? "0",
    month: row?.month ?? "0",
    monthCapUsd: row?.cap ?? null,
    total: await totalSpend(tx),
    run: await openRun(tx),
    round:
      root === null
        ? null
        : { taskId: root.id, capUsd: root.capUsd, spentUsd: await roundSpend(tx, root.id) },
    brain,
    team:
      brain === null || brain.perTeamUsd === null || brainMonth === undefined
        ? null
        : await teamSpend(tx, taskId, brain.perTeamUsd, brainMonth, caps.teamFirsts ?? {}),
    houseReserveUsd,
  };
}

/**
 * S2.1. The task's team and its month in the task's Brain (TeamSpend), or null when the job's first task is no team's
 * first step. `task` and `run_step` are not sealed: no Brain is named. Holds count as the house month counts them.
 */
async function teamSpend(
  tx: Tx,
  taskId: string,
  capUsd: string,
  month: BrainMonth,
  teamFirsts: Readonly<Record<string, string>>,
): Promise<TeamSpend | null> {
  const firsts = Object.keys(teamFirsts);
  if (firsts.length === 0) return null;
  const rows = await tx.query<{ first: string; spent: string }>(
    `with me as (select t.brain_id, r.worker as first from task t join task r on r.id = t.root_id
                  where t.id = $1 and t.brain_id is not null and r.worker = any($2::text[])),
          jobs as (select j.id from task j, me where j.brain_id = me.brain_id and j.worker = me.first and j.id = j.root_id)
     select me.first,
            ((select coalesce(sum(s.cost_usd), 0) from run_step s join task t on t.id = s.task_id
               where t.root_id in (select id from jobs) and s.brain_id = me.brain_id and s.at >= $3 and s.at < $4)
             + (select coalesce(sum(greatest(t.held_usd - coalesce(
                         (select sum(coalesce(a.detail->>'kept_usd', a.detail->>'held_usd')::numeric)
                            from audit a
                           where a.action = $5 and a.object = 'task:' || t.id::text
                             and not (a.at >= $3 and a.at < $4)), 0), 0)), 0)
                  from task t where t.root_id in (select id from jobs) and t.held_usd > 0))::text as spent
       from me`,
    [taskId, firsts, month.from, month.to, UNRECORDED],
  );
  const row = rows[0];
  if (!row) return null;
  return { first: row.first, key: teamFirsts[row.first] ?? row.first, capUsd, spentUsd: row.spent };
}

/**
 * S2.1. What is left of every Brain's Ask reserve this month, summed (Spend.houseReserveUsd): one call of
 * house_reserve (0061), which runs with this transaction's own rights and names each Brain in turn through the seal.
 * A customer's session may not call it (the database refuses it): there no reserve is read, and the call counts the
 * whole house month.
 */
export async function houseReserve(
  tx: Tx,
  month: BrainMonth,
  askTask: string | null,
): Promise<string> {
  if (memberBrainOf(tx) !== null) return "0";
  // An Ask call leaves its own Brain out: its own reserve is its to spend.
  const rows = await tx.query<{ usd: string }>(
    `select house_reserve($1, $2, $3::date, $4,
                          (select t.brain_id from task t where t.id = $5::uuid), $6)::text as usd`,
    [month.from, month.to, month.today, ASK_WORKER, askTask, UNRECORDED],
  );
  return rows[0]?.usd ?? "0";
}

/**
 * The task's Brain's month (BrainSpend), or null. `package` and `package_lift` are sealed, so the
 * Brain is named for the rest of this transaction only (set_config(..., true)), and only the
 * task's own Brain. `task` and `run_step` are not sealed: the house month above reads them all.
 */
export async function brainSpend(
  tx: Tx,
  taskId: string,
  month: BrainMonth,
): Promise<BrainSpend | null> {
  // One statement: the task's Brain, named for this transaction only. A task with no Brain names none.
  // A customer's work names only the Brain of its session (0052, tx.ts): a task of another Brain names none here.
  const of = await tx.query<{ brain_id: string }>(
    `select t.brain_id::text as brain_id, set_config('hq.brain', t.brain_id::text, true)
       from task t where t.id = $1 and t.brain_id is not null and ($2::uuid is null or t.brain_id = $2::uuid)`,
    [taskId, memberBrainOf(tx)],
  );
  const brainId = of[0]?.brain_id ?? null;
  if (brainId === null) return null;
  return brainMonthSpend(tx, brainId, month);
}

/**
 * One Brain's month (BrainSpend) under the package in force today, or null when it has none: what the money wrapper
 * weighs a call against (brainSpend) and what GET package shows (contract list 7, line 13). `package` and
 * `package_lift` are sealed: call it with the Brain already named in this transaction.
 */
export async function brainMonthSpend(
  tx: Tx,
  brainId: string,
  month: BrainMonth,
): Promise<BrainSpend | null> {
  const rows = await tx.query<{
    month: string;
    lift: string;
    reserve: string;
    spent: string;
    per_team: string | null;
  }>(
    `select p.month_usd::text as month, p.ask_reserve_usd::text as reserve,
            p.per_team_usd::text as per_team,
            (select coalesce(sum(l.amount_usd), 0) from package_lift l
              where l.brain_id = p.brain_id and l.month = $2::date)::text as lift,
            ((select coalesce(sum(s.cost_usd), 0) from run_step s
               where s.brain_id = p.brain_id and s.at >= $3 and s.at < $4)
             -- Holds as the house month counts them (monthMoneySql): a hold kept for a billed call
             -- with no step counts only in the month of its audit line.
             + (select coalesce(sum(greatest(t.held_usd - coalesce(
                         (select sum(coalesce(a.detail->>'kept_usd', a.detail->>'held_usd')::numeric)
                            from audit a
                           where a.action = $6 and a.object = 'task:' || t.id::text
                             and not (a.at >= $3 and a.at < $4)), 0), 0)), 0)
                  from task t where t.brain_id = p.brain_id and t.held_usd > 0))::text as spent
       from package p
      -- The package in force today: a new package that starts later this month leaves the old one
      -- open until then (setPackage closes it on the new start).
      where p.brain_id = $1 and p.starts_on <= $5::date and (p.ends_on is null or p.ends_on > $5::date)
      order by p.starts_on desc
      limit 1`,
    [brainId, month.firstDay, month.from, month.to, month.today, UNRECORDED],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    monthUsd: row.month,
    liftUsd: row.lift,
    askReserveUsd: row.reserve,
    spentUsd: row.spent,
    perTeamUsd: row.per_team,
  };
}

/**
 * C2.4: what is left of one Brain's Ask reserve this month: the Ask reserve of its package in force today, less what its
 * Ask (ASK_WORKER) spent in the Brain's month and holds now, as house_reserve (0061) counts one Brain, and the budget of Ask tasks not started yet. Never below 0.
 * Null when the Brain has no package in force: then it has no reserve. A customer's question waits for nothing else:
 * the reserve is its cap (POST ask). `package` is sealed: call it with the Brain named in this transaction. Read on our
 * side, never in a customer's session (its house tables read empty there).
 */
export async function askReserveLeft(
  tx: Tx,
  brainId: string,
  month: BrainMonth,
): Promise<string | null> {
  const rows = await tx.query<{ left: string }>(
    `select greatest(0, p.ask_reserve_usd
             - (select coalesce(sum(s.cost_usd), 0) from run_step s
                 where s.brain_id = p.brain_id and s.worker = $2 and s.at >= $3 and s.at < $4)
             - (select coalesce(sum(greatest(t.held_usd - coalesce(
                         (select sum(coalesce(a.detail->>'kept_usd', a.detail->>'held_usd')::numeric)
                            from audit a
                           where a.action = $6 and a.object = 'task:' || t.id::text
                             and not (a.at >= $3 and a.at < $4)), 0), 0)), 0)
                  from task t where t.brain_id = p.brain_id and t.worker = $2 and t.held_usd > 0)
             -- An Ask not started holds nothing yet: its budget counts, so asks sent at once cannot pass the reserve.
             - (select coalesce(sum(t.budget_usd), 0) from task t
                 where t.brain_id = p.brain_id and t.worker = $2 and t.held_usd = 0
                   and t.state in ('queued', 'running', 'waiting')))::text as left
       from package p
      where p.brain_id = $1 and p.starts_on <= $5::date and (p.ends_on is null or p.ends_on > $5::date)
      order by p.starts_on desc
      limit 1`,
    [brainId, ASK_WORKER, month.from, month.to, month.today, UNRECORDED],
  );
  return rows[0]?.left ?? null;
}

export async function moneyPlan(
  tx: Tx,
  input: {
    taskId: string;
    job: string;
    day: string;
    month: MonthWindow;
    round?: RoundRoot | null;
    brainMonth?: BrainMonth;
    caps?: CapInput;
  },
): Promise<MoneyPlan> {
  // First the holds whose runner is gone, so that no cap counts them against this call.
  await releaseDeadHolds(tx);
  const tasks = await tx.query<TaskForMoney & { hold_level3: boolean }>(
    `select t.id, t.brain_id, t.worker, t.state, t.budget_usd::text,
            coalesce(b.hold_level3, false) as hold_level3
       from task t left join brain b on b.id = t.brain_id where t.id = $1`,
    [input.taskId],
  );
  const routes = await tx.query<{ model: string }>("select model from model_route where job = $1", [
    input.job,
  ]);
  const model = routes[0]?.model ?? null;
  const price = model === null ? null : await priceOn(tx, model, input.day);
  const { hold_level3: holdLevel3, ...task } = tasks[0] ?? { hold_level3: false };
  return {
    task: tasks[0] ? (task as TaskForMoney) : null,
    model,
    price,
    spend: await spendOf(tx, input.taskId, input.month, input.round, input.brainMonth, input.caps),
    holdLevel3,
  };
}

/**
 * The one lock for the month's money. Every reservation takes it for its own short piece of
 * work: a transaction-level advisory lock, which ends with the transaction and which Hyperdrive
 * passes through. So two calls in two tasks never both read the month before the other's hold
 * is in. The number only has to be the same everywhere and used for nothing else.
 */
export const MONTH_LOCK = 4_242_001;

/** Whether an error is PostgreSQL's "lock_not_available": a lock was not had within lock_timeout. */
export function lockTimedOut(cause: unknown): boolean {
  return (cause as { code?: unknown } | null)?.code === "55P03";
}

/** The two locks a reservation waits for: the month's money, then the task's row. */
export type BusyLock = "month" | "task";

/** A wait in reserve() that ran out, with the lock it was for. Still "lock_not_available". */
export class LockWaitEnded extends Error {
  readonly code = "55P03";
  constructor(
    readonly lock: BusyLock,
    options: { cause: unknown },
  ) {
    super(`the wait for the ${lock === "month" ? "month's lock" : "task's row"} ran out`, options);
  }
}

/** Which lock a wait that ran out was for. One that does not say was the month's. */
export function busyLock(cause: unknown): BusyLock {
  return cause instanceof LockWaitEnded ? cause.lock : "month";
}

async function waitFor<T>(lock: BusyLock, take: () => Promise<T>): Promise<T> {
  try {
    return await take();
  } catch (cause) {
    if (lockTimedOut(cause)) throw new LockWaitEnded(lock, { cause });
    throw cause;
  }
}

/**
 * What a reservation sees, under its locks. "holdLevel3": the task's Brain holds level 3 text back,
 * read again here, the last piece of work before the request leaves (false for a task with no Brain).
 */
export type ReserveView = Spend & { state: string; budgetUsd: string; holdLevel3: boolean };

/**
 * A call's hold, as its step takes it back: what it held, and the last release by the sweep
 * that came before it ("sweptUpTo", the id of that audit line, "0" for none). A release with a
 * later id took this hold away already (writeStep). "id": its row, for a call in a customer's run (spend_held).
 */
export type Hold = { usd: string; sweptUpTo: string; id?: string };

/** The id of the sweep's last release of this task's holds, "0" for none. */
async function lastRelease(tx: Tx, taskId: string): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    "select coalesce(max(id), 0)::text as id from audit where action = $1 and object = $2",
    [HOLD_RELEASED, `task:${taskId}`],
  );
  return rows[0]?.id ?? "0";
}

/**
 * What "decide" answers: the call may go (null), may go and the open run says it passed 80
 * percent of its cap (a warning), is refused, or finds its task not running.
 */
export type Decision = null | Warning | Refusal | "not_running" | "held_back";

/** The open run's one line at 80 percent: a step of the call's task, and an audit line. */
export type Warning = {
  warn: { step: NewStep; run: string; detail: Record<string, string> };
};

export type Reserved =
  | { kind: "held"; sweptUpTo: string; warned: string | null; id?: string }
  | { kind: "busy"; lock: BusyLock }
  | { kind: "not_running"; state: string }
  // The Brain's switch was turned on after the call's plan was read: nothing is held or written.
  | { kind: "held_back" }
  | { kind: "refused"; written: WrittenStep & { queueItem: string } };

/**
 * Takes the month's lock, then runs "row", which takes the row of the task (or of a customer's run) the call is for.
 *
 * Any account can take the lock's number, and a piece of work that holds it can hang. So the wait has an end, for this
 * transaction only: past it PostgreSQL stops the statement with "lock_not_available", the transaction rolls back, and
 * the call is not made (lockTimedOut). lock_timeout counts for each lock, so the wait for the row gets only what is left
 * of lockWaitMs: both waits together end within it. The error says which lock it was (busyLock).
 */
export async function underMonthLock<T>(
  tx: Tx,
  lockWaitMs: number,
  row: () => Promise<T>,
): Promise<T> {
  if (!Number.isInteger(lockWaitMs) || lockWaitMs < 1) {
    throw new Error("the wait for the month's lock must be a whole number of milliseconds above 0");
  }
  const started = performance.now();
  await tx.query("select set_config('lock_timeout', $1, true)", [`${lockWaitMs}ms`]);
  await waitFor("month", () => tx.query("select pg_advisory_xact_lock($1)", [MONTH_LOCK]));
  const left = Math.max(1, Math.ceil(lockWaitMs - (performance.now() - started)));
  await tx.query("select set_config('lock_timeout', $1, true)", [`${left}ms`]);
  return waitFor("task", row);
}

/**
 * Takes the month's lock, then the task's row, and asks "decide" whether the call may go.
 * Yes (null): the worst case is added to held_usd, where it is held until the step is
 * written. A refusal is written in the same piece of work: the step, the task stopped, the
 * Queue item. A task that is not running holds nothing and writes nothing. A warning is yes,
 * and its step and audit line are written with the hold: under the month's lock, so it is
 * written once per run (./runs.ts).
 *
 * Lock order: the month's lock first, then the task row. Every other path takes only the task
 * row, so two paths never wait on each other in a circle.
 */
export async function reserve(
  tx: Tx,
  input: {
    taskId: string;
    month: MonthWindow;
    worstUsd: string;
    lockWaitMs: number;
    round?: RoundRoot | null;
    brainMonth?: BrainMonth;
    caps?: CapInput;
  },
  decide: (view: ReserveView) => Decision,
): Promise<Reserved> {
  const rows = await underMonthLock(tx, input.lockWaitMs, () =>
    tx.query<{ state: string; budget_usd: string; hold_level3: boolean }>(
      `select t.state, t.budget_usd::text, coalesce(b.hold_level3, false) as hold_level3
         from task t left join brain b on b.id = t.brain_id
        where t.id = $1 for update of t`,
      [input.taskId],
    ),
  );
  const row = rows[0];
  if (!row) throw new Error(`there is no task ${input.taskId}`);
  const view = {
    ...(await spendOf(tx, input.taskId, input.month, input.round, input.brainMonth, input.caps)),
    state: row.state,
    budgetUsd: row.budget_usd,
    holdLevel3: row.hold_level3,
  };
  const decision = decide(view);
  if (decision === "not_running") return { kind: "not_running", state: row.state };
  if (decision === "held_back") return { kind: "held_back" };
  if (decision !== null && !("warn" in decision)) {
    return { kind: "refused", written: await refuse(tx, decision) };
  }
  await tx.query("update task set held_usd = held_usd + $2::numeric where id = $1", [
    input.taskId,
    input.worstUsd,
  ]);
  let warned: string | null = null;
  if (decision !== null) {
    const { step, run, detail } = decision.warn;
    await writeStep(tx, step);
    await writeAudit(tx, null, RUN_WARNED, `run:${run}`, detail);
    warned = step.error;
  }
  // Read under the task's row lock: a sweep that released this task's holds before this one was
  // added has its audit line in already, and any later sweep writes one with a higher id.
  return { kind: "held", sweptUpTo: await lastRelease(tx, input.taskId), warned };
}

/** Whether the sweep released this task's holds after this hold was added. */
async function sweptSince(tx: Tx, taskId: string, hold: Hold): Promise<boolean> {
  return BigInt(await lastRelease(tx, taskId)) > BigInt(hold.sweptUpTo);
}

/**
 * A billed reply whose step could not be written. The task is failed, so no runner takes it up
 * again as if nothing had happened, and the handover says what was billed. Its hold stays in
 * held_usd, so the caps still count the call at its worst case. If the sweep released that hold
 * while the call was on its way, it is put back.
 *
 * A step whose COMMIT went through and whose answer was lost was written after all. So when
 * the call's step is there (by its call id, under the task's row lock), nothing is changed and
 * that step is returned: the call was counted once, by its step.
 */
export async function markUnrecorded(
  tx: Tx,
  taskId: string,
  handover: string,
  hold?: Hold,
  callId?: string,
): Promise<WrittenStep | null> {
  await tx.query("select 1 from task where id = $1 for update", [taskId]);
  if (callId !== undefined) {
    const there = await stepOfCall(tx, taskId, callId);
    if (there) return there;
  }
  const back = hold !== undefined && (await sweptSince(tx, taskId, hold)) ? hold.usd : "0";
  const rows = await tx.query<{ held: string }>(
    `update task set state = 'failed', lease_until = null, handover = $2,
                     held_usd = trim_scale(held_usd + $3::numeric)
      where id = $1
     returning held_usd::text as held`,
    [taskId, handover, back],
  );
  const held = rows[0]?.held ?? null;
  // The sweep below reads this line and leaves the hold alone. "kept_usd" is this call's own
  // hold (the whole of held_usd when no call is named): the month counts it in this month only
  // (spendOf), and the rest of held_usd as calls on their way.
  await writeAudit(tx, null, UNRECORDED, `task:${taskId}`, {
    held_usd: held,
    kept_usd: hold?.usd ?? held,
  });
  return null;
}

/** The step of a model call, by its call id, if it was written. */
async function stepOfCall(tx: Tx, taskId: string, callId: string): Promise<WrittenStep | null> {
  const rows = await tx.query<{ n: number; seq: string; brain_id: string | null }>(
    "select n, seq::text, brain_id from run_step where task_id = $1 and call_id = $2::uuid",
    [taskId, callId],
  );
  const row = rows[0];
  return row ? { n: row.n, seq: Number(row.seq), brain_id: row.brain_id } : null;
}

/** The audit line of a billed call with no step. Its task's hold is kept on purpose. */
export const UNRECORDED = "task.unrecorded";
/** The audit line of a hold the sweep released. */
export const HOLD_RELEASED = "task.hold_released";
/** No beat for this long means the runner is stuck (events.md, "Alive"). */
export const STUCK_AFTER = "60 seconds";
/**
 * A task that is no longer running may still have a call on its way: a refusal in the same
 * task can stop it while another call waits for its answer. A call takes at most 10 minutes
 * (CALL_TIMEOUT_MS in src/model/anthropic.ts). After this long with no beat and no step, it
 * has none.
 */
export const QUIET_AFTER = "15 minutes";

/**
 * A request out at the batch door keeps its hold this long from when it was sent (or made, if not yet sent): the
 * provider ends every batch within 24 hours (events.md, "Alive"; CA4). Until then the sweep leaves its task's holds
 * alone, whatever its runner does. Its step, written when the batch ends, takes its hold back.
 */
export const BATCH_HOLD_LASTS = "24 hours";

export type ReleasedHold = { task: string; held: string; state: string };

/**
 * The sweep: releases the holds whose runner is gone, so a runner that died mid-call does not
 * block the caps for good. Each release writes an audit line. A runner is gone when its task has
 * no beat in the last STUCK_AFTER and one of these holds:
 *   - the task is running and its lease ran out
 *   - the task is running and had a beat, which stopped (pnpm model:try, killed mid-call)
 *   - the task is not running, was made more than QUIET_AFTER ago, and has had no step since
 * Never released: the hold of a billed call whose step could not be written (markUnrecorded):
 * events.md says it stays counted. Nor, for BATCH_HOLD_LASTS, the holds of a task with a request out at the batch
 * door (model_batch, 0048): its runner may be gone, but the provider still has the request. Nor a running task with no lease and no beat: that is a
 * runner that holds its task and does not beat, with a call on its way.
 *
 * It runs at the start of every call, in moneyPlan, before the first cap check reads the holds.
 * It needs no month's lock: it only takes away holds that no call is on its way for, so a call
 * that reads the month at the same moment sees too much, never too little. Rows another piece
 * of work has locked are skipped, never waited for, so it never waits in a circle with
 * reserve(): that work is writing a step or a hold of its own.
 */
export async function releaseDeadHolds(tx: Tx): Promise<ReleasedHold[]> {
  const rows = await tx.query<ReleasedHold>(
    `with dead as (
       select t.id, t.held_usd, t.state
         from task t
        where t.held_usd > 0
          and not exists (select 1 from audit a where a.action = $1 and a.object = 'task:' || t.id::text)
          and not exists (select 1 from model_batch m
                           where m.task_id = t.id and m.state in ('gathering', 'sending', 'open')
                             and coalesce(m.sent_at, m.created_at) > now() - $4::interval)
          and not exists (select 1 from worker_beat b
                           where b.task_id = t.id and b.at > now() - $2::interval)
          and (   (t.state = 'running' and t.lease_until < now())
               or (t.state = 'running' and exists (select 1 from worker_beat b where b.task_id = t.id))
               or (t.state <> 'running'
                   and t.created_at < now() - $3::interval
                   and not exists (select 1 from run_step s
                                    where s.task_id = t.id and s.at > now() - $3::interval)))
        for update of t skip locked)
     update task t set held_usd = 0 from dead where t.id = dead.id
     returning t.id::text as task, dead.held_usd::text as held, dead.state`,
    [UNRECORDED, STUCK_AFTER, QUIET_AFTER, BATCH_HOLD_LASTS],
  );
  for (const row of rows) {
    await writeAudit(tx, null, HOLD_RELEASED, `task:${row.task}`, {
      held_usd: row.held,
      state: row.state,
    });
  }
  return rows;
}

/** One step, as the wrapper writes it. The Brain comes from the task row. */
export type NewStep = {
  taskId: string;
  /**
   * 0060 (contract list 7, line 14): the zone of a Brain's month (config/packages.yaml, month_time_zone). Given, a step
   * with a cost checks whether its Brain's spend in the month of the step's own time (`at`) passed 80% or 100% of its
   * allowance (markAllowance). Not a column.
   */
  monthZone?: string;
  worker: string;
  workerVersion: number | null;
  kind: "model" | "tool" | "action" | "note";
  verb: string;
  target: string | null;
  state: "ok" | "failed" | "skipped";
  model: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  tokensCacheRead: number | null;
  /** Cache writes that last 5 minutes. */
  tokensCacheWrite: number | null;
  /** Cache writes that last 1 hour, and those the provider did not split by time. */
  tokensCacheWrite1h: number | null;
  costUsd: string;
  ms: number | null;
  error: string | null;
  message: unknown;
  at: Date;
  /**
   * The id of the model call this step belongs to, made once per call by the wrapper. A task
   * has at most one step per call id: writing it again writes nothing (writeStep). Left out for
   * a step that is not a model call.
   */
  callId?: string | null;
  /** How many claims this step wrote. 0 when left out. */
  claims?: number;
  /** A REASON_CODES code, for a step that waits or stops (run_step.reason). Null when left out. */
  reason?: ReasonCode | null;
};

export type WrittenStep = { n: number; seq: number; brain_id: string | null };

/**
 * Writes one step, adds its cost to the task's spent_usd, and takes away from held_usd what its
 * call held (the worst case that reserve() added; nothing when no hold is given). A hold the
 * sweep released after it was added (releaseDeadHolds) is gone already: then nothing is taken
 * away, so the step does not take another call's hold. A hold never goes below 0. The task row
 * is locked first, so two steps of one task get the next numbers one after the other.
 *
 * A step with a call id is written once (data.md, "Money in a task"). When that call's step is
 * there already, because a COMMIT went through and its answer was lost, this writes nothing,
 * changes neither spent_usd nor held_usd, and returns the step that is there.
 */
export async function writeStep(tx: Tx, step: NewStep, hold?: Hold): Promise<WrittenStep> {
  const tasks = await tx.query<{ brain_id: string | null }>(
    "select brain_id from task where id = $1 for update",
    [step.taskId],
  );
  const task = tasks[0];
  if (!task) throw new Error(`there is no task ${step.taskId}`);
  const release = hold === undefined || (await sweptSince(tx, step.taskId, hold)) ? "0" : hold.usd;
  const rows = await tx.query<{ n: number; seq: string; brain_id: string | null }>(
    `insert into run_step (task_id, n, brain_id, worker, worker_version, kind, verb, target, state,
                           model, tokens_in, tokens_out, tokens_cache_read, tokens_cache_write,
                           tokens_cache_write_1h, cost_usd, ms, error, message, at, call_id, claims, reason)
     values ($1, (select coalesce(max(n), 0) + 1 from run_step where task_id = $1), $2, $3, $4,
             $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::numeric, $16, $17, $18::jsonb, $19,
             $20::uuid, $21, $22)
     on conflict (task_id, call_id) where call_id is not null do nothing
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
      step.tokensCacheWrite1h,
      step.costUsd,
      step.ms,
      step.error,
      step.message === null || step.message === undefined ? null : JSON.stringify(step.message),
      step.at,
      step.callId ?? null,
      step.claims ?? 0,
      step.reason ?? null,
    ],
  );
  const row = rows[0];
  if (!row) {
    // Skipped only on a conflict, and only a step with a call id can have one.
    const there = step.callId ? await stepOfCall(tx, step.taskId, step.callId) : null;
    if (!there) throw new Error("the step was not written");
    return there;
  }
  await tx.query(
    // trim_scale: no trailing zeros ("0.0007", not "0.000700"), and a hold taken back reads "0".
    `update task set spent_usd = trim_scale(spent_usd + $2::numeric),
                     held_usd = trim_scale(greatest(held_usd - $3::numeric, 0))
      where id = $1`,
    [step.taskId, step.costUsd, release],
  );
  if (step.monthZone !== undefined && row.brain_id !== null && Number(step.costUsd) > 0) {
    // A notice must never undo a billed step: a failure here rolls back to the savepoint and the step still commits.
    await tx.query("savepoint allowance_mark");
    try {
      await markAllowance(tx, row.brain_id, brainMonthOf(step.at, step.monthZone));
      await tx.query("release savepoint allowance_mark");
    } catch (cause) {
      await tx.query("rollback to savepoint allowance_mark");
      console.error(`the allowance notice was not written: ${String(cause)}`);
    }
  }
  return { n: row.n, seq: Number(row.seq), brain_id: row.brain_id };
}

/** 0060: the title of an allowance item, by level. Plain Turkish, no dollars. */
const ALLOWANCE_TITLE: Record<(typeof ALLOWANCE_LEVELS)[number], string> = {
  80: "Bu ayın payının %80'i harcandı",
  100: "Bu ayın payının tamamı harcandı",
};

/**
 * 0060 (contract list 7, line 14). After a step's cost is written: when the Brain's spend this month (brainMonthSpend)
 * reaches 80% or 100% of its allowance (the package in force plus this month's lifts), one Bekleyen item of kind
 * `allowance` for each level reached, once per level a month: the unique index `queue_allowance_once` keeps a second
 * one out, also when two steps land at once. A Brain with no package, or an allowance of 0, gets none. It writes the
 * item only; the caps stay as they are.
 */
export async function markAllowance(tx: Tx, brainId: string, month: BrainMonth): Promise<void> {
  await inBrain(tx, brainId, async () => {
    const spend = await brainMonthSpend(tx, brainId, month);
    if (spend === null) return;
    // Compared in the database's exact decimals: in floating point, 4.52 of 5.65 reads as 79.99...%.
    const reached = await tx.query<{ level: number }>(
      `select l.level from unnest($1::int[]) as l(level)
        where $3::numeric > 0 and $2::numeric * 100 >= l.level * $3::numeric order by l.level`,
      [
        ALLOWANCE_LEVELS,
        spend.spentUsd,
        (Number(spend.monthUsd) + Number(spend.liftUsd)).toString(),
      ],
    );
    for (const { level } of reached as { level: (typeof ALLOWANCE_LEVELS)[number] }[]) {
      await tx.query(
        `insert into queue_item (brain_id, kind, title, payload)
         values ($1, 'allowance', $2, jsonb_build_object('level', $3::int, 'month', $4::text))
         on conflict ((payload->>'month'), (payload->>'level'), brain_id) where kind = 'allowance' do nothing`,
        [brainId, ALLOWANCE_TITLE[level], level, month.firstDay],
      );
    }
  });
}

/**
 * A call that a rule refused: the task stops, and a "spend" item waits in the Queue. "runFull":
 * the open run's cap refused it, and the run is full from now on (./runs.ts, "run.full").
 */
export type Refusal = {
  step: NewStep;
  title: string;
  payload: Record<string, string | number | boolean | null>;
  runFull?: { run: string; capUsd: string };
};

/**
 * S2.1. The caps at which a step waits for a person (A1.1's wait, reason cap) instead of stopping: the two a person
 * raises from the card (RAISABLE_CAPS: the step's own, its round's), and the Brain's own limits, which a lift, a new
 * package or the new month lifts (S2.2): the Brain's month and a team's month. The card's cap, a named run's and the
 * house month stop the step for good, and so does Ask's reserve (the Answerer never waits: NEVER_WAITS_AT_CAP).
 */
export const WAITS_AT_CAP = [...RAISABLE_CAPS, "brain_month", "team"] as const;

/** S2.1. The caps one card stands for in a Brain, whichever task reached them: the Brain's month and a team's month. */
export const BRAIN_CAPS = ["brain_month", "team"] as const;

/** The one card a refusal shares, with the lock that makes its look and write one thing; null: a card of its own. */
function sharedCard(
  payload: Refusal["payload"],
  brainId: string | null,
): { lock: string; team: string } | null {
  if (typeof payload.round === "string") return { lock: payload.round, team: "" };
  if (brainId === null || !(BRAIN_CAPS as readonly unknown[]).includes(payload.cap)) return null;
  const team = typeof payload.team === "string" ? payload.team : "";
  return { lock: `${brainId}:${String(payload.cap)}:${team}`, team };
}

export async function refuse(
  tx: Tx,
  refusal: Refusal,
): Promise<WrittenStep & { queueItem: string }> {
  const written = await writeStep(tx, refusal.step);
  // A round's cap is one cap for many tasks: one "spend" item for the round, not one for each task
  // it stops. So are the Brain's month and a team's month in a Brain (S2.1): one card for each, which a lift or a new
  // month closes (S2.2). The lock makes the look and the write one thing, also for a refusal made outside the
  // month's lock (the first, cheap check). It is taken after writeStep, which locks the task's row:
  // every path takes the task's row first and the round's lock second, so none waits in a circle.
  const round = refusal.payload.round;
  const shared = sharedCard(refusal.payload, written.brain_id);
  if (shared !== null) {
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `spend-item:${shared.lock}`,
    ]);
  }
  const open =
    typeof round === "string"
      ? await tx.query<{ id: string }>(
          // A1.1: locked, so a decision on it at this moment either comes first (then it is closed and a new card is
          // written, and no step waits on a decided card) or waits for this one (then it puts this step back too).
          `select id::text from queue_item
            where brain_id = $2 and kind = 'spend' and state = 'open'
              and payload->>'round' = $1 limit 1 for update`,
          [round, written.brain_id],
        )
      : shared !== null
        ? await tx.query<{ id: string }>(
            // S2.1: the Brain's month, or one team's month, in this Brain: locked as a round's card is.
            `select id::text from queue_item
              where brain_id = $1 and kind = 'spend' and state = 'open'
                and payload->>'cap' = $2 and coalesce(payload->>'team', '') = $3 limit 1 for update`,
            [written.brain_id, String(refusal.payload.cap), shared.team],
          )
        : [];
  const items =
    open.length > 0
      ? open
      : await tx.query<{ id: string }>(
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
  // A1.1: a step stopped by a cap a person can raise (RAISABLE_CAPS: its own, its round's) waits for them on this
  // item ("Sizi bekliyor", reason cap), for its Brain's days (0049). It keeps its take: the run's end gives it back
  // (data/loop.ts, endRun). Any other stop of a task that is still at work names the cap when a cap refused it. A task
  // that already ended keeps its state.
  const cap = refusal.payload.cap;
  const waits =
    refusal.payload.why === "cap" &&
    typeof cap === "string" &&
    (WAITS_AT_CAP as readonly string[]).includes(cap) &&
    !(NEVER_WAITS_AT_CAP as readonly string[]).includes(refusal.step.worker)
      ? await tx.query(
          `update task set state = 'person', lease_until = null, wait_reason = 'cap', wait_since = now(),
                           wait_until = now() + make_interval(days => ${waitDaysOf("task")}), wait_item = $2
            where id = $1 and state = 'running' returning id`,
          [refusal.step.taskId, id],
        )
      : [];
  if (waits.length === 0) {
    await tx.query(
      `update task set state = 'stopped', lease_until = null,
                       stop_reason = case when $2 then 'cap' end
        where id = $1 and state in ('queued', 'running', 'waiting')`,
      [refusal.step.taskId, refusal.payload.why === "cap"],
    );
  }
  if (refusal.runFull) {
    await writeAudit(tx, null, RUN_FULL, `run:${refusal.runFull.run}`, {
      cap_usd: refusal.runFull.capUsd,
      task: refusal.step.taskId,
    });
  }
  return { ...written, queueItem: id };
}
