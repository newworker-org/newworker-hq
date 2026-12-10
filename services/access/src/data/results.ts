// The result rows of every measure (migration 0032, table measure_result). Same rules as the rest
// of the data module: every function names its Brain, runs in one transaction as hq_app, and takes
// parameters only. A row is added once and never changed.

import type { DbPool } from "../platform/types.js";
import { inBrain, work } from "./tx.js";

export type NewResult = {
  kind: string;
  setName: string;
  codeVersion: string;
  configVersion: string;
  counts: Record<string, unknown>;
  brainState: string | null;
  changeRef: string | null;
  examRunId: string | null;
  costUsd: number;
  seconds: number;
  startedHow: "hand" | "change" | "schedule";
  startedBy: string | null;
  startedAt: Date;
  comparedTo: string | null;
  verdict: "keep" | "drop" | "needs_yes" | null;
};

export type ResultRow = {
  id: string;
  kind: string;
  set_name: string;
  code_version: string;
  config_version: string;
  counts: Record<string, unknown>;
  cost_usd: string;
  seconds: string;
  started_how: string;
  started_at: string;
  ended_at: string;
  compared_to: string | null;
  verdict: string | null;
  decision: string | null;
};

const COLUMNS = `id::text, kind, set_name, code_version, config_version, counts, cost_usd::text,
  seconds::text, started_how, started_at::text, ended_at::text, compared_to::text, verdict, decision`;

export function createResultData(pool: DbPool) {
  return {
    add: (brainId: string, r: NewResult) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const rows = await tx.query<{ id: string }>(
            `insert into measure_result (brain_id, kind, set_name, code_version, config_version, counts,
               cost_usd, seconds, started_how, started_by, started_at, compared_to, verdict,
               brain_state, change_ref, exam_run_id)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) returning id::text`,
            [
              brainId,
              r.kind,
              r.setName,
              r.codeVersion,
              r.configVersion,
              JSON.stringify(r.counts),
              r.costUsd,
              r.seconds,
              r.startedHow,
              r.startedBy,
              r.startedAt,
              r.comparedTo,
              r.verdict,
              r.brainState,
              r.changeRef,
              r.examRunId,
            ],
          );
          return rows[0]?.id ?? null;
        }),
      ),
    one: (brainId: string, id: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const rows = await tx.query<ResultRow>(
            `select ${COLUMNS} from measure_result where brain_id = $1 and id = $2`,
            [brainId, id],
          );
          return rows[0] ?? null;
        }),
      ),
    /** A person's yes or no on a needs_yes result. False when there is no such row still waiting. */
    decide: (brainId: string, id: string, decision: "yes" | "no", personId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const rows = await tx.query<{ id: string }>(
            `update measure_result set decision = $3, decided_by = $4, decided_at = now()
              where brain_id = $1 and id = $2 and verdict = 'needs_yes' and decision is null
              returning id::text`,
            [brainId, id, decision, personId],
          );
          return rows.length === 1;
        }),
      ),
    /** The newest rows, newest first. */
    latest: (brainId: string, limit: number) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<ResultRow>(
            `select ${COLUMNS} from measure_result where brain_id = $1
              order by ended_at desc limit $2`,
            [brainId, limit],
          ),
        ),
      ),
    /** What paid measuring of this Brain spent since the first of this month (UTC). */
    spentThisMonth: (brainId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const rows = await tx.query<{ usd: string }>(
            `select coalesce(sum(cost_usd), 0)::text as usd from measure_result
              where brain_id = $1 and ended_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'`,
            [brainId],
          );
          return Number(rows[0]?.usd ?? 0);
        }),
      ),
  };
}

export type ResultData = ReturnType<typeof createResultData>;
