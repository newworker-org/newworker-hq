// What the page of a run shows (src/customer/run-page.ts): how it stands, every step with its time and cost, and what a
// person has to know of it. What agents and pages said is not read here: of a step's message only what code learnt with it,
// and of a model's answer what it asked for.

import type { TeamFile } from "../../customer/forms.js";
import {
  CASE_RUN,
  isOff,
  type RunPart,
  type RunSetup,
  type RunStands,
  type RunStep,
  runStands,
} from "./runs.js";
import { type CustomerTx, refuse } from "./tx.js";

export type StepShown = {
  n: number;
  part: RunPart;
  talk: number | null;
  kind: RunStep["kind"];
  state: "ok" | "failed" | "skipped";
  at: string;
  ms: number | null;
  usd: string;
  model: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  /** How much of what went in came from the provider's cache. */
  tokensCached: number | null;
  error: string | null;
  page: { address: string; opened: string; why: string | null; status: number | null } | null;
  /** What code learnt with it (Said in src/case-run/talk.ts). Null when it is gone. */
  said: unknown;
};
export type RunShown = {
  stands: RunStands;
  customer: string;
  timeZone: string;
  case: { id: string; name: string };
  /** The team as it was when the run was ordered. */
  team: TeamFile;
  setup: RunSetup;
  /** Who ordered it. Null: no person of ours. */
  by: string | null;
  at: string;
  endedAt: string | null;
  /** When it is due again, while it waits. */
  wakeAt: string;
  /** Held for calls on their way, in dollars. */
  held: string;
  /** Its steps still hold what was said, so it can go on. */
  hasWords: boolean;
  tally: unknown;
  /** Why no program takes it although it waits: HQ's switch, or the customer or its product rests. */
  rests: { why: "switch"; since: string | null } | { why: "paused" } | null;
  steps: StepShown[];
  /** The questions of the case that have a claim, whoever wrote it. */
  has: string[];
  /** The claims of this run that nobody checked. */
  unchecked: number;
};

/** What stays out: our words and the tools, a page's or a search's words, and the addresses they gave. */
const NOT_SHOWN = "'{system,tools,text,knows}'::text[]";

export async function runShown(tx: CustomerTx, runId: string): Promise<RunShown> {
  const stands = await runStands(tx, runId);
  type Row = Omit<RunShown, "stands" | "rests" | "steps"> & { paused: boolean };
  const [r] = await tx.query<Row>(
    `select u.name as customer, u.time_zone as "timeZone", json_build_object('id', c.id, 'name', c.name) as "case",
            v.file -> 'team' as team, r.setup, to_json(r.at) #>> '{}' as at, to_json(r.ended_at) #>> '{}' as "endedAt",
            to_json(r.wake_at) #>> '{}' as "wakeAt", r.has_words as "hasWords", r.tally,
            (select p.name from person p where 'ours:' || p.id = r.who) as by,
            (select coalesce(sum(usd), 0)::text from spend_held where run_id = r.id) as held,
            u.state in ('paused', 'ended') or p.state in ('paused', 'ended') as paused,
            array(select distinct question from case_claim where case_id = c.id order by question) as has,
            (select count(*)::int from case_claim k where k.run_id = r.id and k.mark = 'sourced'
                and not exists (select 1 from case_claim_check x where x.claim_id = k.id)) as unchecked
       from case_run r join customer_case c on c.id = r.case_id join customer u on u.id = r.customer_id
       join customer_product p on p.id = c.product_id join team_version v on v.id = r.version_id
      where r.id = $1`,
    [runId],
  );
  if (!r) return refuse(`There is no such run: ${runId}`);
  const { paused, ...run } = r;
  const steps = await tx.query<StepShown>(
    `select s.n, s.part, s.talk, s.kind, s.state, to_json(s.at) #>> '{}' as at, s.ms, s.cost_usd::text as usd, s.model,
            s.tokens_in as "tokensIn", s.tokens_out as "tokensOut", s.tokens_cache_read as "tokensCached", s.error,
            s.message - ${NOT_SHOWN} as said,
            case when p.id is not null then json_build_object('address', p.address, 'opened', p.opened, 'why', p.why, 'status', p.status) end as page
       from case_step s left join case_page p on p.id = s.page_id where s.run_id = $1 order by s.n`,
    [runId],
  );
  return {
    stands,
    ...run,
    rests: (await switchedOff(tx)) ?? (paused ? { why: "paused" } : null),
    steps,
  };
}

async function switchedOff(
  tx: CustomerTx,
): Promise<{ why: "switch"; since: string | null } | null> {
  if (!(await isOff(tx))) return null;
  // Turned off twice, it rests since the first time.
  const [first] = await tx.query<{ since: string | null }>(
    `select to_json(min(at)) #>> '{}' as since from audit where action = 'worker.pause' and object = $1
        and id > coalesce((select max(id) from audit where action = 'worker.resume' and object = $1), 0)`,
    [`worker:${CASE_RUN}`],
  );
  return { why: "switch", since: first?.since ?? null };
}

/** The runs of a case, the newest first. */
export async function runsOf(
  tx: CustomerTx,
  caseId: string,
): Promise<(RunStands & { at: string })[]> {
  const rows = await tx.query<{ id: string; at: string }>(
    "select id::text, to_json(at) #>> '{}' as at from case_run where case_id = $1 order by at desc, id",
    [caseId],
  );
  const all: (RunStands & { at: string })[] = [];
  for (const { id, at } of rows) all.push({ ...(await runStands(tx, id)), at });
  return all;
}
