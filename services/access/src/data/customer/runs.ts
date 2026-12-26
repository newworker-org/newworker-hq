// A run of a customer's team on one case (docs/contracts/data.md, "A run on a case"; migration 0101): the order, who holds
// it now, its steps, and how it ends. Its money is in run-money.ts.
//
// It is held as HQ's loop holds a task (../loop.ts): a runner takes it for a while and says so again and again, and every
// write names the take ("tries"), so a runner that was given up can do nothing more. The tables are the customer's own,
// so the SQL is too.

import { cardEnds } from "../../customer/flow.js";
import { askedOf, isAsked } from "../../customer/forms.js";
import type { DbPool } from "../../platform/types.js";
import { MAX_TAKES } from "../loop.js";
import { priceOn } from "../money.js";
import { type Tx, work } from "../tx.js";
import { newestVersion } from "./customer.js";
import { kept, keptAll } from "./kept.js";
import { type CustomerTx, everyCustomer, inCustomer, refuse } from "./tx.js";

/** The line in HQ's off switch (worker_switch) that stops every customer's runs. */
export const CASE_RUN = "case-run";

export type RunSetup = {
  /** Which model does which part, as config names it on the day of the order. */
  models: {
    gather: string;
    check: string;
    write: string;
    /** Who argues against, who has the ideas and who attacks them. An order from before them has none: the writer's does it. */
    sceptic?: string | undefined;
    ideas?: string | undefined;
    attack?: string | undefined;
  };
  /** The day of each price it is paid at: of a model, by its name, and of a search ("search"). */
  prices: Record<string, string>;
  depth: "quick" | "standard" | "deep";
  /** How many questions are asked, and how often an agent may look something up. */
  questions: number;
  lookups: number;
  /** The lines of the workspace's memory it is given. Left out: there was none. */
  memory?: string[];
};
export type NewRun = {
  caseId: string;
  goal: "card" | "file";
  models: RunSetup["models"];
  depth: RunSetup["depth"];
  /** How often an agent may look something up. Left out: what the team's file says for this depth. */
  lookups?: number;
  /** The day of the price of a search. The days of the models' prices are read here. */
  searchPriced: string;
  /** A version made for this start alone. Left out: the one in use. */
  versionId?: string;
  /** The most this run may cost, in dollars. */
  limitUsd: string;
  who: string;
};
/** What an order means, said before anything is paid. */
export type RunPlan = {
  mode: string;
  setup: RunSetup;
  /** What the quick look may say that ends the run without a finished file. Null: there is no quick look before the work. */
  cardEnds: string[] | null;
};
export type TakenRun = {
  id: string;
  customerId: string;
  caseId: string;
  versionId: string;
  goal: "card" | "file";
  setup: RunSetup;
  limitUsd: string;
  /** Which take of the run this is. */
  tries: number;
};
/** A run as a runner names it. */
export type RunHeld = Pick<TakenRun, "id" | "customerId" | "tries">;

export const isOff = async (tx: Tx) =>
  (await tx.query("select 1 from worker_switch where worker = $1 and paused", [CASE_RUN])).length >
  0;

/** A case takes work while it is open, and its product and customer are too. */
async function takesWork(tx: CustomerTx, caseId: string) {
  const rows = await tx.query<{
    product: string;
    mode: string;
    state: string;
    kind: string;
    asks: string | null;
    month: string | null;
    shut: string | null;
  }>(
    `select c.product_id::text as product, c.mode, s.state, s.kind, s.asks_for as asks, p.month_usd::text as month,
            case when u.state in ('paused', 'ended') then 'customer is ' || u.state
                 when p.state in ('paused', 'ended') then 'product is ' || p.state end as shut
       from customer_case c join case_state s on s.case_id = c.id and s.until is null
       join customer_product p on p.id = c.product_id join customer u on u.id = c.customer_id
      where c.id = $1`,
    [caseId],
  );
  const c = rows[0] ?? refuse(`There is no such case: ${caseId}`);
  if (c.shut) refuse(`This ${c.shut}: no run starts for it`);
  if (c.kind === "closed") refuse("This case is closed. Open it again first: pnpm case:move");
  if (c.kind === "waiting" && c.asks !== "answer")
    refuse(
      `This case stands in "${c.state}" and waits for a person, so no run starts`,
      "Take it back to work first: pnpm case:move",
    );
  if (c.month === null)
    refuse(
      "This product has no limit for a month, so nothing may be spent on it: month_usd in customer.yaml",
    );
  return c;
}
const OPEN = "select id::text from case_run where case_id = $1 and state in ('waiting', 'running')";
export const hasOpenRun = async (tx: CustomerTx, caseId: string) =>
  (await tx.query(OPEN, [caseId])).length > 0;
/** The database keeps it too (case_run_one_open), when two order at the same moment. */
async function hasNoRun(tx: CustomerTx, caseId: string) {
  await tx.query("select 1 from customer_case where id = $1 for no key update", [caseId]);
  const open = await tx.query<{ id: string }>(OPEN, [caseId]);
  if (open[0]) refuse(`This case has a run already: ${open[0].id}`);
}

/** The version a start names, or the one in use. */
async function versionFor(tx: CustomerTx, product: string, id: string | undefined) {
  if (id === undefined) return newestVersion(tx, product);
  const rows = await tx.query<Awaited<ReturnType<typeof newestVersion>>>(
    "select id::text, n, folder, file from team_version where product_id = $1 and id = $2",
    [product, id],
  );
  return rows[0] ?? refuse("There is no such version of this team");
}

/** What this order would start. It refuses what the order would refuse, and writes nothing. */
export async function planRun(
  tx: CustomerTx,
  o: NewRun,
  day: string,
): Promise<RunPlan & { versionId: string }> {
  const { product, mode, kind } = await takesWork(tx, o.caseId);
  await hasNoRun(tx, o.caseId);
  const version = await versionFor(tx, product, o.versionId);
  const { team } = version.file;
  for (const job of ["case_research", "case_check"])
    if (!team.agents.some((a) => a.job === job))
      refuse(`The team has no agent for the job ${job}, so nothing can run for it`);
  const prices: Record<string, string> = { search: o.searchPriced };
  for (const model of new Set(Object.values(o.models).filter((m) => m !== undefined)))
    prices[model] =
      (await priceOn(tx, model, day))?.valid_from ?? refuse(`There is no price for ${model}`);
  // Only what a person accepted is given to the agents, and only at the start.
  const memory = await tx.query<{ id: string }>(
    `select id::text from work_memory where state = 'active' and erased_at is null
        and (product_id is null or product_id = $1) and (case_id is null or case_id = $2) order by at, id limit 100`,
    [product, o.caseId],
  );
  return {
    ...{ versionId: version.id, mode },
    cardEnds: kind === "working" && o.goal === "file" ? null : cardEnds(team, mode),
    setup: {
      ...{ models: o.models, prices, depth: o.depth },
      questions: askedOf(team).filter((q) => isAsked(q.depth, o.depth)).length,
      lookups: o.lookups ?? team.limits.lookups[o.depth],
      ...(memory.length > 0 ? { memory: memory.map((m) => m.id) } : {}),
    },
  };
}

export async function orderRun(
  tx: CustomerTx,
  o: NewRun,
  day: string,
): Promise<RunPlan & { id: string }> {
  const { versionId, ...plan } = await planRun(tx, o, day);
  const rows = await tx.query<{ id: string }>(
    `insert into case_run (customer_id, case_id, version_id, goal, setup, limit_usd)
     values ($1, $2, $3, $4, $5::jsonb, $6::numeric) returning id::text`,
    [tx.customerId, o.caseId, versionId, o.goal, JSON.stringify(plan.setup), o.limitUsd],
  );
  return { id: rows[0]?.id ?? refuse("The run was not written"), ...plan };
}

/** A stopped or failed run goes on, for somebody who said so. With "limitUsd" it may cost more from now on. */
export async function goOnRun(tx: CustomerTx, runId: string, limitUsd?: string): Promise<void> {
  // The case first, then its run: everybody who holds both does it in this order.
  await tx.query(
    `select 1 from customer_case where id = (select case_id from case_run where id = $1) for no key update`,
    [runId],
  );
  const rows = await tx.query<{ case: string; state: string; words: boolean }>(
    `select case_id::text as case, state, has_words as words from case_run where id = $1 for update`,
    [runId],
  );
  const r = rows[0] ?? refuse(`There is no such run: ${runId}`);
  if (r.state !== "stopped" && r.state !== "failed") refuse(`This run is ${r.state}`);
  if (!r.words)
    refuse("We no longer have what was said in this run, so it can't go on. Order a new one");
  await takesWork(tx, r.case);
  await hasNoRun(tx, r.case);
  await tx.query(
    `update case_run set state = 'waiting', reason = null, detail = null, ended_at = null, lapses = 0,
            waits_since = null, wake_at = clock_timestamp(), limit_usd = coalesce($2::numeric, limit_usd) where id = $1`,
    [runId, limitUsd ?? null],
  );
}

// ---------- who holds it ----------
/** The next run for this runner: customer by customer, the one that waits longest. Null when none waits, or HQ's switch is off. */
export async function takeRun(pool: DbPool, seconds: number): Promise<TakenRun | null> {
  if (await work(pool, isOff)) return null;
  for (const customer of await everyCustomer(pool)) {
    const run = await inCustomer(pool, customer, "rule:runner", (tx) => take(tx, seconds));
    if (run) return run;
  }
  return null;
}
const LAPSED = "state = 'running' and lease_until < now()";

async function take(tx: CustomerTx, seconds: number): Promise<TakenRun | null> {
  // One that dies every time isn't taken for good.
  const dead = await tx.query<{ id: string }>(
    `update case_run set state = 'failed', reason = 'broken', detail = 'runner_died', lease_until = null, ended_at = clock_timestamp()
      where ${LAPSED} and lapses >= $1 returning id::text`,
    [MAX_TAKES - 1],
  );
  for (const { id } of dead) await settle(tx, id);
  const rows = await tx.query<TakenRun>(
    `with next as (
       select r.id, r.state = 'running' as lapsed
         from case_run r join customer_case c on c.id = r.case_id
         join customer_product p on p.id = c.product_id join customer u on u.id = r.customer_id
        where ((r.state = 'waiting' and r.wake_at <= now()) or (r.state = 'running' and r.lease_until < now()))
          and p.state not in ('paused', 'ended') and u.state not in ('paused', 'ended')
        order by r.wake_at, r.at limit 1 for update of r skip locked)
     update case_run r set state = 'running', reason = null, detail = null, tries = r.tries + 1,
            lapses = case when next.lapsed then r.lapses + 1 else r.lapses end,
            lease_until = now() + make_interval(secs => $1), started_at = coalesce(r.started_at, clock_timestamp())
       from next where r.id = next.id
     returning r.id::text, r.customer_id::text as "customerId", r.case_id::text as "caseId", r.version_id::text as "versionId",
               r.goal, r.setup, r.limit_usd::text as "limitUsd", r.tries`,
    [seconds],
  );
  const run = rows[0] ?? null;
  if (run) await settle(tx, run.id);
  return run;
}

/**
 * The calls that were on their way when a runner died: each may be billed, so each becomes a step at its highest cost.
 * Whoever takes a run has none of its own yet.
 */
async function settle(tx: CustomerTx, runId: string): Promise<void> {
  const held = await tx.query<{ usd: string }>(
    "delete from spend_held where run_id = $1 returning usd::text",
    [runId],
  );
  for (const { usd } of held)
    await writeCaseStep(tx, runId, {
      ...{ part: null, kind: "note", state: "failed", costUsd: usd },
      error:
        "The program stopped while this call was on its way. It may be billed, so it counts at its highest cost",
    });
}

const MINE = "id = $1 and tries = $2 and state = 'running'";
export const NOT_MINE = "This run was stopped, or another runner has it. Nothing was written";

/** Holds the run's row until the end of the transaction and answers its case. Null: it is no longer this runner's. */
export async function caseOfMine(tx: CustomerTx, run: RunHeld): Promise<string | null> {
  const rows = await tx.query<{ case: string }>(
    `select case_id::text as case from case_run where ${MINE} for update`,
    [run.id, run.tries],
  );
  return rows[0]?.case ?? null;
}

/** Holds the run for so many seconds more. False: it is no longer this runner's. */
export async function keepRun(tx: CustomerTx, run: RunHeld, seconds: number): Promise<boolean> {
  const rows = await tx.query(
    `update case_run set lease_until = now() + make_interval(secs => $3) where ${MINE} returning id`,
    [run.id, run.tries, seconds],
  );
  return rows.length === 1;
}

/** Puts it back in line: this program stops, or HQ's switch is on. */
export async function giveBackRun(
  tx: CustomerTx,
  run: RunHeld,
  { seconds }: { seconds: number },
): Promise<boolean> {
  const rows = await tx.query(
    `update case_run set state = 'waiting', lease_until = null, lapses = 0,
            wake_at = clock_timestamp() + make_interval(secs => $3) where ${MINE} returning id`,
    [run.id, run.tries, seconds],
  );
  return rows.length === 1;
}

/**
 * Puts it back in line for a service that doesn't answer. "again": it answered nothing since the wait before this one. After
 * "hours" without an answer the run stops for a person, so none stands in line for days without anybody knowing.
 */
export async function waitRun(
  tx: CustomerTx,
  run: RunHeld,
  w: { reason: "model_down" | "search_down"; seconds: number; again: boolean; hours: number },
): Promise<boolean> {
  const rows = await tx.query(
    `with w as (
       select id, since, since <= clock_timestamp() - make_interval(hours => $6) as over
         from (select id, case when $5 then coalesce(waits_since, clock_timestamp()) else clock_timestamp() end as since
                 from case_run where ${MINE} for update) x)
     update case_run r set waits_since = w.since, lease_until = null, lapses = 0,
            state = case when w.over then 'stopped' else 'waiting' end,
            reason = case when w.over then 'waited' else $3 end, detail = case when w.over then $3 end,
            ended_at = case when w.over then clock_timestamp() end,
            wake_at = clock_timestamp() + make_interval(secs => $4)
       from w where r.id = w.id returning r.id`,
    [run.id, run.tries, w.reason, w.seconds, w.again, w.hours],
  );
  return rows.length === 1;
}

export type RunEnd =
  | { state: "done" }
  | { state: "stopped"; reason: "rule" | "below_line" | "money" | "gate"; detail?: string }
  | {
      state: "failed";
      reason: "refused_twice" | "declined" | "not_recorded" | "broken";
      detail?: string;
    };

export async function endRun(tx: CustomerTx, run: RunHeld, end: RunEnd): Promise<boolean> {
  const { reason = null, detail = null } = { ...end } as { reason?: string; detail?: string };
  const rows = await tx.query(
    `update case_run set state = $3, reason = $4, detail = $5, lease_until = null, ended_at = clock_timestamp()
      where ${MINE} returning id`,
    [run.id, run.tries, end.state, reason, detail],
  );
  return rows.length === 1;
}

/**
 * What stays of a run when its words are gone (tally.ts of src/case-run): numbers, and keys of the team's file. Once some
 * of the words are gone, the last count stands.
 */
export async function saveTally(tx: CustomerTx, run: RunHeld, tally: object): Promise<void> {
  await tx.query(
    "update case_run set tally = $3::jsonb where id = $1 and tries = $2 and has_words",
    [run.id, run.tries, JSON.stringify(tally)],
  );
}
/** The claims a run handed in: the page of each, and whether its last check says that it holds. */
export const claimsOfRun = (tx: CustomerTx, runId: string) =>
  tx.query<{ address: string | null; holds: boolean }>(
    `select c.source_address as address,
            coalesce((select k.verdict = 'holds' from case_claim_check k where k.claim_id = c.id order by k.at desc, k.id limit 1), false) as holds
       from case_claim c where c.run_id = $1 order by c.no`,
    [runId],
  );

/** How a run stands: keys and numbers only, so anybody may print it. */
export type RunStands = {
  id: string;
  caseId: string;
  goal: "card" | "file";
  state: "waiting" | "running" | "done" | "stopped" | "failed";
  reason: string | null;
  detail: string | null;
  /** Since when the service it waits for doesn't answer. */
  waitsSince: string | null;
  tries: number;
  limitUsd: string;
  /** What it cost so far, with what is held for calls on their way. */
  usd: string;
  steps: number;
  calls: number;
  /** Its searches, and the pages it opened. A page we stayed out of is none. */
  lookups: number;
  /** From its first take to its end, or until now. Its waits count too. */
  seconds: number | null;
};
export async function runStands(tx: CustomerTx, runId: string): Promise<RunStands> {
  const rows = await tx.query<RunStands>(
    `select r.id::text, r.case_id::text as "caseId", r.goal, r.state, r.reason, r.detail, r.tries,
            to_json(r.waits_since) #>> '{}' as "waitsSince", r.limit_usd::text as "limitUsd",
            (coalesce(s.usd, 0) + (select coalesce(sum(h.usd), 0) from spend_held h where h.run_id = r.id))::text as usd,
            s.steps, s.calls,
            s.searches + (select count(*) from case_page p where p.run_id = r.id and p.opened <> 'shut')::int as lookups,
            round(extract(epoch from coalesce(r.ended_at, clock_timestamp()) - r.started_at))::int as seconds
       from case_run r,
            lateral (select sum(cost_usd) as usd, count(*)::int as steps, count(*) filter (where kind = 'model')::int as calls,
                            count(*) filter (where kind = 'search' and state = 'ok')::int as searches
                       from case_step where run_id = r.id) s
      where r.id = $1`,
    [runId],
  );
  return rows[0] ?? refuse(`There is no such run: ${runId}`);
}

/** Stops whatever of a case is open: for a person, or because the case was closed. A call on its way still writes its step. */
export async function stopRuns(
  tx: CustomerTx,
  which: { runId: string } | { caseId: string },
  why: { reason: "person" | "case_closed" } | { reason: "rule"; detail: string },
): Promise<number> {
  const rows = await tx.query(
    `update case_run set state = 'stopped', reason = $2, detail = $3, lease_until = null, ended_at = clock_timestamp()
      where ${"runId" in which ? "id" : "case_id"} = $1 and state in ('waiting', 'running') returning id`,
    [
      "runId" in which ? which.runId : which.caseId,
      why.reason,
      "detail" in why ? why.detail : null,
    ],
  );
  return rows.length;
}

/** Whether any customer's run waits or runs, and HQ's switch lets it. */
export async function anyRun(pool: DbPool): Promise<boolean> {
  if (await work(pool, isOff)) return false;
  for (const customer of await everyCustomer(pool)) {
    const rows = await inCustomer(pool, customer, null, (tx) =>
      tx.query("select 1 from case_run where state in ('waiting', 'running') limit 1"),
    );
    if (rows.length > 0) return true;
  }
  return false;
}

// ---------- its steps ----------
export type RunPart =
  | "door"
  | "terms"
  | "quick"
  | "gather"
  | "check"
  | "repair"
  | "recheck"
  | "sceptic"
  | "ideas"
  | "attack"
  | "logo"
  | "write"
  | "file";
export type RunStep = {
  /** Null: the part of the step before it. */
  part: RunPart | null;
  talk?: number | null;
  kind: "order" | "model" | "search" | "page" | "picture" | "hand_in" | "note";
  state?: "ok" | "failed" | "skipped";
  pageId?: string | null;
  model?: string | null;
  tokens?: (number | null)[];
  costUsd?: string;
  ms?: number | null;
  error?: string | null;
  /** What was said. It goes after some days. */
  message?: unknown;
  callId?: string | null;
};

/** Writes the run's next step. The run's row must be held, so two steps get two numbers. */
export async function writeCaseStep(tx: CustomerTx, runId: string, s: RunStep): Promise<number> {
  const [tokensIn, tokensOut, cacheRead, cacheWrite, cacheWrite1h] = s.tokens ?? [];
  const rows = await tx.query<{ n: number }>(
    `insert into case_step (customer_id, run_id, n, part, talk, kind, state, page_id, model, tokens_in, tokens_out,
                            tokens_cache_read, tokens_cache_write, tokens_cache_write_1h, cost_usd, ms, error, message, call_id)
     select $1, $2, coalesce(max(n), 0) + 1,
            coalesce($3, (select x.part from case_step x where x.run_id = $2 order by x.n desc limit 1), 'door'),
            $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::numeric, $15, $16, $17::jsonb, $18
       from case_step where run_id = $2 returning n`,
    [
      ...[
        tx.customerId,
        runId,
        s.part,
        s.talk ?? null,
        s.kind,
        s.state ?? "ok",
        s.pageId ?? null,
        s.model ?? null,
      ],
      ...[
        tokensIn ?? null,
        tokensOut ?? null,
        cacheRead ?? null,
        cacheWrite ?? null,
        cacheWrite1h ?? null,
      ],
      ...[s.costUsd ?? "0", s.ms ?? null, s.error ? kept(s.error).slice(0, 1000) : null],
      ...[s.message == null ? null : JSON.stringify(keptAll(s.message)), s.callId ?? null],
    ],
  );
  return rows[0]?.n ?? refuse("The step was not written");
}

/** A step that cost nothing: an order to an agent, a page, a file handed in, a note. */
export async function addStep(tx: CustomerTx, run: RunHeld, step: RunStep): Promise<number> {
  if ((await caseOfMine(tx, run)) === null) refuse(NOT_MINE);
  return writeCaseStep(tx, run.id, step);
}

/** Deletes what was said that many days ago or earlier. A run that lost some of it can't go on, so an open one ends. */
export async function forgetTalks(tx: CustomerTx, days: number, now: Date): Promise<void> {
  // A gate nobody answered in time asks no more: the run behind it can't go on, and a new one may start.
  await tx.query(
    `with late as (
       update work_gate g set state = 'withdrawn', reason = 'Yanıt süresinde gelmedi, çalışma kayıtları silindi. Yeniden başlatılabilir.'
        where g.state = 'open' and exists (select from case_step s where s.run_id = g.run_id and s.message is not null
                                              and s.at <= $1::timestamptz - make_interval(days => $2)) returning g.run_id)
     update case_run set reason = 'words_gone', detail = null where id in (select run_id from late) and state = 'stopped'`,
    [now.toISOString(), days],
  );
  await tx.query(
    `with gone as (
       update case_step set message = null
        where message is not null and at <= $1::timestamptz - make_interval(days => $2) returning run_id)
     update case_run set has_words = false, lease_until = null,
            state = case when state in ('waiting', 'running') then 'stopped' else state end,
            reason = case when state in ('waiting', 'running') then 'words_gone' else reason end,
            detail = case when state in ('waiting', 'running') then null else detail end,
            ended_at = coalesce(ended_at, clock_timestamp())
      where id in (select run_id from gone)`,
    [now.toISOString(), days],
  );
}

export type StepSaid = {
  n: number;
  part: RunPart;
  talk: number | null;
  kind: RunStep["kind"];
  state: "ok" | "failed" | "skipped";
  pageId: string | null;
  message: unknown;
  /** When it was written. */
  at: string;
};
/** The steps so far, the first one first. */
export const stepsSaid = (tx: CustomerTx, runId: string) =>
  tx.query<StepSaid>(
    `select n, part, talk, kind, state, page_id::text as "pageId", message, to_json(at) #>> '{}' as at
       from case_step where run_id = $1 order by n`,
    [runId],
  );
