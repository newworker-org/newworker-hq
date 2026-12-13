// Contract line F3.5: a team's finished work and what became of it (api.md, "A team's outputs").
// `task`, `queue_item`, `report` and `output` are read here in the job's Brain; nothing is written.

import { type JobRow, readJob } from "./jobs.js";
import { inBrain, type Tx } from "./tx.js";

export type Fate = "approved" | "corrected" | "rejected" | "waiting" | "none";

/** What the stored rows say about one job: its newest gate item (a team gate or a step's own approval) and its output. */
export type FateFacts = {
  gate: { state: string; decision: string | null } | null;
  output: { state: string } | null;
};

/**
 * The one rule of a fate. A person's word on the job's gate comes first: an open gate is `waiting`, `approve` is
 * `approved`, `dismiss` is `rejected`. Any other close (a wait that ran out, a gate another decision settled) is no
 * word from a person. With no word at the gate, an output a person approved or sent is `approved`. `corrected` is never
 * given: no stored row says a person changed the work before approving it, and a fate is never guessed.
 */
export function fateOf(f: FateFacts): Fate {
  if (f.gate) {
    if (f.gate.state === "open") return "waiting";
    if (f.gate.state === "done" && f.gate.decision === "approve") return "approved";
    if (f.gate.state === "dismissed" && f.gate.decision === "dismiss") return "rejected";
  }
  if (f.output && (f.output.state === "approved" || f.output.state === "sent")) return "approved";
  return "none";
}

export const TEAM_OUTPUTS_DAYS_MAX = 90;

export type TeamOutputRow = {
  job: JobRow;
  result: {
    kind: "batch" | "report" | "output";
    id: string;
    code: string | null;
    title: string | null;
  } | null;
  fate: Fate;
  decided_at: string | null;
  by: { id: string; name: string } | null;
};

type Candidate = {
  id: string;
  at: string;
  in_page: boolean;
  result_kind: "batch" | "report" | "output" | null;
  result_id: string | null;
  gate_state: string | null;
  gate_decision: string | null;
  gate_at: string | null;
  gate_by: string | null;
  gate_by_name: string | null;
  out_state: string | null;
  out_title: string | null;
  out_by: string | null;
  out_by_name: string | null;
  report_number: number | null;
  report_lead: string | null;
};

/**
 * One team's outputs in one Brain: the jobs of the last `days` days that made something or reached a gate (a job that
 * only ran has nothing to show), newest first by `(started_at, id)`, paged as the team jobs read pages. `counts` cover
 * the whole window, not the page, and are worked out from the same rows with the same rule.
 */
export async function teamOutputsOfBrain(
  tx: Tx,
  brainId: string,
  workers: string[],
  page: { days: number; before: string | null; beforeId: string | null; limit: number },
  titleOf: (lead: string | null) => string,
): Promise<{
  rows: TeamOutputRow[];
  counts: { jobs: number; approved: number; corrected: number; rejected: number; waiting: number };
  next: string | null;
  next_id: string | null;
}> {
  const limit = Math.min(Math.max(page.limit, 1), 50);
  const days = Math.min(Math.max(Math.trunc(page.days), 1), TEAM_OUTPUTS_DAYS_MAX);
  const found = await inBrain(tx, brainId, () =>
    tx.query<Candidate>(
      `select t.id::text, to_json(t.created_at)#>>'{}' as at,
              ($3::timestamptz is null or t.created_at < $3::timestamptz
               or ($4::uuid is not null and t.created_at = $3::timestamptz and t.id < $4::uuid)) as in_page,
              t.result_kind, t.result_id::text,
              g.state as gate_state, g.decision as gate_decision,
              to_json(g.decided_at)#>>'{}' as gate_at, g.decided_by::text as gate_by, gp.name as gate_by_name,
              o.state as out_state, o.title as out_title, o.approved_by::text as out_by, op.name as out_by_name,
              r.number as report_number, r.body -> 'lead' ->> 'text' as report_lead
         from task t
         left join lateral (
           select q.state, q.decision, q.decided_at, q.decided_by
             from queue_item q join task qt on qt.id = q.task_id
            where qt.root_id = t.id and q.kind = 'approve' and (q.payload ? 'team_gate' or q.payload ? 'step_ask')
            order by q.created_at desc, q.id desc limit 1) g on true
         left join person gp on gp.id = g.decided_by
         left join output o on t.result_kind = 'output' and o.brain_id = t.brain_id and o.id = t.result_id
         left join person op on op.id = o.approved_by
         left join report r on t.result_kind = 'report' and r.brain_id = t.brain_id and r.id = t.result_id
                           and r.scope = 'brain'
        where t.brain_id = $1 and t.parent_id is null and t.worker = any($2::text[])
          and t.created_at >= now() - ($5::int * interval '1 day')
          and (t.result_kind is not null or g.state is not null)
        order by t.created_at desc, t.id desc`,
      [brainId, workers, page.before, page.beforeId, days],
    ),
  );
  const counts = { jobs: found.length, approved: 0, corrected: 0, rejected: 0, waiting: 0 };
  const shown: { c: Candidate; fate: Fate }[] = [];
  for (const c of found) {
    const fate = fateOf({
      gate: c.gate_state ? { state: c.gate_state, decision: c.gate_decision } : null,
      output: c.out_state ? { state: c.out_state } : null,
    });
    if (fate !== "none") counts[fate] += 1;
    if (c.in_page) shown.push({ c, fate });
  }
  const pageRows = shown.slice(0, limit);
  const rows: TeamOutputRow[] = [];
  for (const { c, fate } of pageRows) {
    const job = await readJob(tx, c.id);
    if (!job) continue;
    const gateWord = c.gate_state === "done" || c.gate_state === "dismissed";
    const byGate = (fate === "approved" || fate === "rejected") && gateWord;
    rows.push({
      job,
      result: c.result_kind && c.result_id ? resultOf(c, titleOf) : null,
      fate,
      decided_at: byGate ? c.gate_at : null,
      by: byGate
        ? c.gate_by && c.gate_by_name
          ? { id: c.gate_by, name: c.gate_by_name }
          : null
        : fate === "approved" && c.out_by && c.out_by_name
          ? { id: c.out_by, name: c.out_by_name }
          : null,
    });
  }
  const last = shown.length > limit ? shown[limit - 1] : undefined;
  return { rows, counts, next: last?.c.at ?? null, next_id: last?.c.id ?? null };
}

function resultOf(c: Candidate, titleOf: (lead: string | null) => string): TeamOutputRow["result"] {
  if (!c.result_kind || !c.result_id) return null;
  const id = c.result_id;
  if (c.result_kind === "report") {
    const code = c.report_number === null ? null : `R-${String(c.report_number).padStart(4, "0")}`;
    const title = titleOf(c.report_lead);
    return { kind: "report", id, code, title: title === "" ? null : title };
  }
  if (c.result_kind === "output") return { kind: "output", id, code: null, title: c.out_title };
  return { kind: "batch", id, code: null, title: null };
}
