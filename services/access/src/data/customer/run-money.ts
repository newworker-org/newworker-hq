// What the money wrapper (src/model/) reads and writes when it works for a customer's run. ../money.ts is the same for
// HQ's own tasks. The rules are the wrapper's: one hold before a call, one step after it, and a call that a limit
// refuses is not made. Here is only where the numbers stand.
//
//   - The lock is HQ's (underMonthLock), so of two calls at the same moment, one of HQ's and one of a customer's, the
//     second one sees the first one's hold.
//   - What is held and what is spent also goes, without a name, where HQ's month and its total are added up: spend_held
//     and spend_kept (migration 0101). So the limits of the house hold for a customer's run too.
//   - Above these stand the run's own limit and the month of the customer's product.
//   - A limit that is reached stops the run ("stopped", "money"). It opens nothing in HQ's Queue: that would name it there.

import type { ModelData } from "../../model/index.js";
import type { DbPool } from "../../platform/types.js";
import {
  busyLock,
  type Hold,
  houseReserve,
  lockTimedOut,
  monthSpend,
  type NewStep,
  priceOn,
  type ReserveView,
  type Spend,
  totalSpend,
  underMonthLock,
  type WrittenStep,
} from "../money.js";
import { POOL_WAIT_MS, work } from "../tx.js";
import { isOff, type RunHeld, type RunPart, writeCaseStep } from "./runs.js";
import { type CustomerTx, inCustomer } from "./tx.js";

/** Which part of the run calls, in which talk of it (null: none), who, and with which model. */
export type RunCaller = { part: RunPart; talk: number | null; who: string; model: string };

type Input = Parameters<ModelData["moneyPlan"]>[0];

export function runMoney(pool: DbPool, run: RunHeld, by: RunCaller): ModelData {
  const inside = <T>(work: (tx: CustomerTx) => Promise<T>, waitMs?: number) =>
    inCustomer(pool, run.customerId, by.who, work, waitMs);

  /** The run as the wrapper reads a task. Only the runner that has it now, and only while HQ's switch is on. */
  async function asTask(tx: CustomerTx, lock: "" | "for update" = "") {
    const rows = await tx.query<{ state: string; tries: number; limit: string }>(
      `select state, tries, limit_usd::text as limit from case_run where id = $1 ${lock}`,
      [run.id],
    );
    const r = rows[0];
    if (!r) throw new Error(`there is no run ${run.id}`);
    const state =
      r.state !== "running"
        ? r.state
        : r.tries !== run.tries
          ? "another runner's"
          : (await isOff(tx))
            ? "switched_off"
            : "running";
    return { state, limitUsd: r.limit };
  }

  async function spendOf(
    tx: CustomerTx,
    input: Pick<Input, "month" | "brainMonth">,
  ): Promise<Spend> {
    // The product's month is the customer's own, on the database's clock, which dates the steps. A company may set its team
    // a lower one in its settings, and that holds from the moment it is published.
    const rows = await tx.query<{ run: string; cap: string; product: string }>(
      `with mine as (select c.product_id,
                            least(p.month_usd, (select (v.file #>> '{team,limits,month_usd}')::numeric from team_version v
                                                 where v.product_id = p.id and not v.for_run order by v.at desc, v.n desc limit 1)) as month_usd,
                            date_trunc('month', now() at time zone u.time_zone) at time zone u.time_zone as start
                       from case_run r join customer_case c on c.id = r.case_id
                       join customer_product p on p.id = c.product_id join customer u on u.id = r.customer_id where r.id = $1),
            runs as (select r.id from case_run r join customer_case c on c.id = r.case_id where c.product_id = (select product_id from mine))
       select ((select coalesce(sum(cost_usd), 0) from case_step where run_id = $1)
             + (select coalesce(sum(usd), 0) from spend_held where run_id = $1))::text as run,
              coalesce((select month_usd from mine), 0)::text as cap,
              ((select coalesce(sum(cost_usd), 0) from case_step where run_id in (select id from runs) and at >= (select start from mine))
             + (select coalesce(sum(usd), 0) from spend_held where run_id in (select id from runs)))::text as product`,
      [run.id],
    );
    const r = rows[0];
    if (!r) throw new Error("the run's money was not worked out");
    const house = await monthSpend(tx, input.month);
    const reserve =
      input.brainMonth === undefined || house.monthCapUsd === null
        ? "0"
        : await houseReserve(tx, input.brainMonth, null);
    return {
      ...{ task: r.run, ...house, total: await totalSpend(tx) },
      ...{ run: null, round: null, brain: null, team: null, houseReserveUsd: reserve },
      product: { capUsd: r.cap, spentUsd: r.product },
    };
  }

  /**
   * The wrapper's step as a step of the run, and its hold taken back. Written once for each call. What was said goes in
   * only while the run still has its words (they went for a person who was erased, or after some days), and only for the
   * runner that has it: in the next one's talk this answer never came. A run somebody stopped keeps it, for it may go on.
   */
  async function write(tx: CustomerTx, step: NewStep, hold?: Hold): Promise<WrittenStep> {
    const [r] = await tx.query<{ words: boolean }>(
      "select has_words and tries = $2 as words from case_run where id = $1 for update",
      [run.id, run.tries],
    );
    if (!r) throw new Error(`there is no run ${run.id}`);
    const callId = step.callId ?? null;
    const there = await stepOf(tx, callId);
    if (there) return there;
    const taken = hold?.id
      ? await tx.query("delete from spend_held where id = $1 returning id", [hold.id])
      : [];
    // Nothing to take back: this runner was given up, and the next one counted the call at its highest cost (settle).
    const late = hold?.id !== undefined && taken.length === 0;
    const n = await writeCaseStep(tx, run.id, {
      ...{ part: by.part, talk: by.talk, state: step.state, model: step.model, ms: step.ms },
      kind: step.kind === "model" ? "model" : step.kind === "tool" ? "search" : "note",
      tokens: [
        ...[step.tokensIn, step.tokensOut, step.tokensCacheRead],
        ...[step.tokensCacheWrite, step.tokensCacheWrite1h],
      ],
      costUsd: late ? "0" : step.costUsd,
      error: late
        ? `Its cost of $${step.costUsd} was counted already, at its highest, when its program was given up${step.error ? `. ${step.error}` : ""}`
        : step.error,
      ...{ message: r.words ? step.message : null, callId },
    });
    return { n, seq: n, brain_id: null };
  }
  async function stepOf(tx: CustomerTx, callId: string | null): Promise<WrittenStep | null> {
    if (callId === null) return null;
    const rows = await tx.query<{ n: number }>(
      "select n from case_step where run_id = $1 and call_id = $2",
      [run.id, callId],
    );
    return rows[0] ? { n: rows[0].n, seq: rows[0].n, brain_id: null } : null;
  }

  async function stop(
    tx: CustomerTx,
    state: "stopped" | "failed",
    reason: string,
    detail: string | null,
  ) {
    await tx.as("rule:money");
    await tx.query(
      `update case_run set state = $2, reason = $3, detail = $4, lease_until = null, ended_at = clock_timestamp()
        where id = $1 and state = 'running'`,
      [run.id, state, reason, detail],
    );
  }
  async function refuse(tx: CustomerTx, { step, payload }: Parameters<ModelData["refuseCall"]>[0]) {
    const written = await write(tx, step);
    const [why, cap] = [String(payload.why), payload.cap];
    if (why === "cap") await stop(tx, "stopped", "money", typeof cap === "string" ? cap : null);
    else await stop(tx, "failed", "broken", why);
    return { ...written, queueItem: "" };
  }

  return {
    moneyPlan: (input) =>
      inside(async (tx) => {
        const { state, limitUsd } = await asTask(tx);
        return {
          task: { ...{ id: run.id, brain_id: null, worker: by.who }, state, budget_usd: limitUsd },
          model: by.model,
          price: await priceOn(tx, by.model, input.day),
          spend: await spendOf(tx, input),
          holdLevel3: false,
        };
      }, POOL_WAIT_MS),
    priceOn: (model, day) => work(pool, (tx) => priceOn(tx, model, day)),
    reserve: async (input, decide) => {
      try {
        return await inside(async (tx) => {
          const { state, limitUsd } = await underMonthLock(tx, input.lockWaitMs, () =>
            asTask(tx, "for update"),
          );
          const spend = await spendOf(tx, input);
          const view: ReserveView = { ...spend, state, budgetUsd: limitUsd, holdLevel3: false };
          const decision = decide(view);
          if (decision === "not_running") return { kind: "not_running", state };
          if (decision === "held_back") return { kind: "held_back" };
          if (decision !== null && !("warn" in decision))
            return { kind: "refused", written: await refuse(tx, decision) };
          const held = await tx.query<{ id: string }>(
            "insert into spend_held (run_id, usd) values ($1, $2::numeric) returning id::text",
            [run.id, input.worstUsd],
          );
          const id = held[0]?.id;
          if (!id) throw new Error("the hold was not written");
          return { kind: "held", sweptUpTo: "0", warned: null, id };
        }, POOL_WAIT_MS);
      } catch (cause) {
        if (lockTimedOut(cause)) return { kind: "busy", lock: busyLock(cause) };
        throw cause;
      }
    },
    writeStep: (step, hold) => inside((tx) => write(tx, step, hold)),
    writeNote: (step) => inside((tx) => write(tx, step), POOL_WAIT_MS),
    refuseCall: (refusal) => inside((tx) => refuse(tx, refusal), POOL_WAIT_MS),
    /** The step could not be written three times. A plain one takes its place, with the highest cost and no words, and the run ends. */
    markUnrecorded: (_run, handover, hold, callId) =>
      inside(async (tx) => {
        await tx.query("select 1 from case_run where id = $1 for update", [run.id]);
        const there = await stepOf(tx, callId ?? null);
        if (there) return there;
        const taken = hold?.id
          ? await tx.query<{ usd: string }>(
              "delete from spend_held where id = $1 returning usd::text",
              [hold.id],
            )
          : [];
        await writeCaseStep(tx, run.id, {
          ...{ part: by.part, talk: by.talk, kind: "note", state: "failed" },
          ...{ costUsd: taken[0]?.usd ?? "0", error: handover, callId: callId ?? null },
        });
        await stop(tx, "failed", "not_recorded", null);
        return null;
      }),
  };
}
