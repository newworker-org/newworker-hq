// A named run with a money cap of its own, across every task, worker and Brain (task E7a: the
// engine's spec, section 9, question 5: "report at 80 percent, stop at 100").
//
// A run is opened and closed by a person (pnpm engine:run start <name> / stop). Its cap is the
// line for its name in config/runs.yaml, read when it opens and kept with it: it does not change
// while the run is open. While it is open, every model call counts against that cap, whichever
// worker, task or Brain makes it. Only one run is open at a time (call), so "the run" of a call is
// never in doubt.
//
// Nothing new in the tables (call): a run is its audit lines. Opening writes "run.opened" with
// the cap and the highest step number at that moment (from_seq); closing writes "run.closed" with
// the highest then (to_seq). The run's money is:
//   - spent: the cost of every step numbered after from_seq (and, once closed, up to to_seq)
//   - held, while it is open: what calls on their way hold now, in every task, as the month
//     counts it, but without the holds kept for billed calls with no step that were kept before
//     the run opened (they are money spent before it)
// So a call outside an open run is not counted, and a closed run counts nothing more.
//
// The check and the hold are one piece of work under the month's lock (reserve() in
// ./money.ts). Opening and closing take that lock too, so a run starts or ends between two
// reservations, never inside one.
//
// Two more lines:
//   - "run.warned": once per run, under the month's lock, by the first call whose hold takes the
//     run's money spent and held to 80 percent of its cap or more (RUN_WARN_PERCENT in
//     src/model/index.ts)
//   - "run.full": by a call the run's cap refused. From then on every call is refused before
//     anything is sent, and the worker loop takes no task of a worker that calls a model, until
//     the run is stopped

import { MONTH_LOCK, UNRECORDED } from "./money.js";
import type { Tx } from "./tx.js";

export const RUN_OPENED = "run.opened";
export const RUN_CLOSED = "run.closed";
export const RUN_WARNED = "run.warned";
export const RUN_FULL = "run.full";

/** A run's name: small letters, digits and "-", like "proof". */
export const RUN_NAME = /^[a-z][a-z0-9-]{0,39}$/;

/** What the run's audit lines name: "run:<name>". */
export const runObject = (name: string) => `run:${name}`;

/** The open run as the caps see it. Money as exact decimal text. */
export type OpenRun = {
  name: string;
  /** The id of its "run.opened" line. */
  openId: string;
  /** Its cap, kept in its "run.opened" line. */
  capUsd: string;
  /** The cost of the steps written since it opened (and, once closed, until then). */
  spentUsd: string;
  /** What calls on their way hold now. 0 once it is closed. */
  heldUsd: string;
  /** Whether its 80 percent line was written. */
  warned: boolean;
  /** Whether its cap refused a call. */
  full: boolean;
};

/** A run as `pnpm engine:run show` prints it. */
export type RunReport = OpenRun & { open: boolean; openedAt: Date; closedAt: Date | null };

/**
 * The money of the run opened by line "o" and closed by line "c" (all nulls while it is open),
 * as SQL columns. $1: UNRECORDED, $2: RUN_WARNED, $3: RUN_FULL. Only parameter numbers go into
 * the text, never a value.
 */
const RUN_COLUMNS = `o.id::text as open_id, substr(o.object, 5) as name, o.at as opened_at,
  c.at as closed_at, c.id is null as open, o.detail->>'cap_usd' as cap,
  (select trim_scale(coalesce(sum(s.cost_usd), 0))::text from run_step s
    where s.seq > (o.detail->>'from_seq')::bigint
      and (c.id is null or s.seq <= (c.detail->>'to_seq')::bigint)) as spent,
  case when c.id is not null then '0' else
    (select trim_scale(coalesce(sum(greatest(t.held_usd - coalesce(
              (select sum(coalesce(a.detail->>'kept_usd', a.detail->>'held_usd')::numeric)
                 from audit a
                where a.action = $1 and a.object = 'task:' || t.id::text and a.id < o.id), 0), 0)), 0))::text
       from task t where t.held_usd > 0) end as held,
  exists (select 1 from audit w where w.action = $2 and w.object = o.object and w.id > o.id
            and (c.id is null or w.id < c.id)) as warned,
  exists (select 1 from audit f where f.action = $3 and f.object = o.object and f.id > o.id
            and (c.id is null or f.id < c.id)) as full`;

type RunRow = {
  open_id: string;
  name: string;
  opened_at: Date;
  closed_at: Date | null;
  open: boolean;
  cap: string;
  spent: string;
  held: string;
  warned: boolean;
  full: boolean;
};

const reportOf = (r: RunRow): RunReport => ({
  name: r.name,
  openId: r.open_id,
  capUsd: r.cap,
  spentUsd: r.spent,
  heldUsd: r.held,
  warned: r.warned,
  full: r.full,
  open: r.open,
  openedAt: r.opened_at,
  closedAt: r.closed_at,
});

/** The run that is open now, with its money. Null when none is. */
export async function openRun(tx: Tx): Promise<OpenRun | null> {
  const rows = await tx.query<RunRow>(
    `with last as (select id, at, action, object, detail from audit
                    where action = any($4::text[]) order by id desc limit 1),
          o as (select * from last where action = $5),
          c as (select null::bigint as id, null::timestamptz as at, null::jsonb as detail)
     select ${RUN_COLUMNS} from o, c`,
    [UNRECORDED, RUN_WARNED, RUN_FULL, [RUN_OPENED, RUN_CLOSED], RUN_OPENED],
  );
  const r = rows[0];
  if (!r) return null;
  const { open: _open, openedAt: _at, closedAt: _closed, ...run } = reportOf(r);
  return run;
}

/** The last run of this name, open or closed. Null when there was none. */
export async function runReport(tx: Tx, name: string): Promise<RunReport | null> {
  const rows = await tx.query<RunRow>(
    `with o as (select id, at, object, detail from audit
                 where action = $4 and object = $6 order by id desc limit 1),
          c as (select x.id, x.at, x.detail from audit x, o
                 where x.action = $5 and x.object = o.object and x.id > o.id
                 order by x.id limit 1)
     select ${RUN_COLUMNS} from o left join c on true`,
    [UNRECORDED, RUN_WARNED, RUN_FULL, RUN_OPENED, RUN_CLOSED, runObject(name)],
  );
  const r = rows[0];
  return r ? reportOf(r) : null;
}

/** The name of the run that was opened last, open or closed. Null when there was none. */
export async function lastRunName(tx: Tx): Promise<string | null> {
  const rows = await tx.query<{ name: string }>(
    "select substr(object, 5) as name from audit where action = $1 order by id desc limit 1",
    [RUN_OPENED],
  );
  return rows[0]?.name ?? null;
}

async function takeMonthLock(tx: Tx, lockWaitMs: number) {
  if (!Number.isInteger(lockWaitMs) || lockWaitMs < 1) {
    throw new Error("the wait for the month's lock must be a whole number of milliseconds above 0");
  }
  await tx.query("select set_config('lock_timeout', $1, true)", [`${lockWaitMs}ms`]);
  await tx.query("select pg_advisory_xact_lock($1)", [MONTH_LOCK]);
}

export type RunChange =
  | { kind: "opened"; run: RunReport }
  | { kind: "closed"; run: RunReport }
  | { kind: "refused"; why: string };

/** A cap in dollars as plain decimal text, above 0. */
const CAP = /^(0|[1-9][0-9]{0,5})(\.[0-9]{1,6})?$/;

/** Opens a run with its cap, under the month's lock. Refused while another run is open. */
export async function startRun(
  tx: Tx,
  input: { name: string; capUsd: string; personId: string | null; lockWaitMs: number },
): Promise<RunChange> {
  if (!RUN_NAME.test(input.name)) {
    return {
      kind: "refused",
      why: `"${input.name}" is not a run's name: small letters, digits and "-"`,
    };
  }
  if (!CAP.test(input.capUsd) || Number(input.capUsd) <= 0) {
    return { kind: "refused", why: "the cap must be a plain number of dollars above 0, like 20" };
  }
  await takeMonthLock(tx, input.lockWaitMs);
  const open = await openRun(tx);
  if (open) return { kind: "refused", why: `the run "${open.name}" is open. Stop it first` };
  await tx.query(
    `insert into audit (person_id, action, object, detail)
     select $1, $2, $3, jsonb_build_object('from_seq', coalesce(max(seq), 0)::text,
                                           'cap_usd', trim_scale($4::numeric)::text)
       from run_step`,
    [input.personId, RUN_OPENED, runObject(input.name), input.capUsd],
  );
  const run = await runReport(tx, input.name);
  if (!run) throw new Error("the run was not opened");
  return { kind: "opened", run };
}

/** Closes the open run, under the month's lock. Its money is what it is now; nothing more counts. */
export async function stopRun(
  tx: Tx,
  input: { personId: string | null; lockWaitMs: number },
): Promise<RunChange> {
  await takeMonthLock(tx, input.lockWaitMs);
  const open = await openRun(tx);
  if (!open) return { kind: "refused", why: "no run is open" };
  await tx.query(
    `insert into audit (person_id, action, object, detail)
     select $1, $2, $3, jsonb_build_object('to_seq', coalesce(max(seq), 0)::text,
                                           'spent_usd', $4::text, 'held_usd', $5::text)
       from run_step`,
    [input.personId, RUN_CLOSED, runObject(open.name), open.spentUsd, open.heldUsd],
  );
  const run = await runReport(tx, open.name);
  if (!run) throw new Error("the run was not closed");
  return { kind: "closed", run };
}

/**
 * A task a command queued that the loop did not take because the open run's cap is reached. It
 * is stopped with the reason, so it does not wait to run later outside the run's cap, or twice
 * when the command is run again. Only a task that is still queued and was never taken.
 */
export async function stopQueuedTask(tx: Tx, taskId: string, why: string): Promise<boolean> {
  const rows = await tx.query(
    `update task set state = 'stopped', handover = $2
      where id = $1 and state = 'queued' and attempts = 0 returning id`,
    [taskId, why.slice(0, 1000)],
  );
  return rows.length === 1;
}
