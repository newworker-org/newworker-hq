// A case as the run on it sees it (src/case-run/steps.ts): where it stands, what was handed in, and what of that still
// counts. And the run's first step, the door: code looks the brand up in the customer's lists before a model costs anything.

import type { VersionFile } from "../../customer/forms.js";
import type { Grades } from "../../customer/grades.js";
import type { Carrier } from "../../customer/reading.js";
import { score } from "../../customer/score.js";
import {
  claimPlaces,
  handedAnswers,
  held,
  ledTo,
  rescore,
  type Stands,
  stands,
  toScore,
} from "./case.js";
import { carriers } from "./reading.js";
import { caseOfMine, endRun, type RunHeld, type TakenRun, writeCaseStep } from "./runs.js";
import type { CustomerTx } from "./tx.js";

export type RunClaim = Carrier & {
  id: string;
  /** Whether a later claim took its place (src/customer/current.ts). */
  place: "stands" | "in_doubt" | "gone";
  /** What the last checker saw. */
  saw: string | null;
  text: string;
  absent: boolean;
  event: string | null;
  happenedOn: string | null;
  address: string | null;
  title: string | null;
  /** The day its page gives for itself. */
  day: string | null;
  quote: string | null;
  basis: string | null;
  lookedAt: { address: string; opened: string }[] | null;
  searched: string[] | null;
  /** The numbers of the claims it rests on. */
  restsOn: number[];
  /** The lines of the profile it rests on, by key. */
  profileLines: string[];
  /** What its newest check thinks of its source and of the thing itself. */
  grades?: Grades | null;
  /** It was handed in by this run. */
  mine: boolean;
};
export type RunCase = {
  name: string;
  address: string | null;
  otherNames: string[];
  fields: Record<string, string>;
  mode: string;
  /** The customer's own day. */
  today: string;
  state: string;
  kind: Stands["kind"];
  /** While it waits for an answer: the signal or the rule it waits for. */
  asks: string | null;
  /** What the newest score leads to. */
  outcome?: string | null;
  /** What the customer is called, and its own site. Nobody outside learns whom it looks at. */
  customer: { names: string[]; site: string | null };
  /** The team as it was when the run was ordered. */
  version: VersionFile;
  claims: RunClaim[];
  /** The gates of the team a person let this run through. */
  passed?: string[];
  /** What the company told its teams, as it stood when the run was ordered. */
  memory?: { kind: string; says: string }[];
  /** Every answer that was given, the oldest first, with the numbers of its claims. */
  answers: {
    kind: "signal" | "rule";
    key: string;
    said: Awaited<ReturnType<typeof handedAnswers>>[number]["said"];
    claims: number[];
  }[];
};

/** Null: the run is no longer this runner's. */
export async function runCase(
  tx: CustomerTx,
  run: TakenRun,
  today: string,
): Promise<RunCase | null> {
  if ((await caseOfMine(tx, run)) === null) return null;
  const { caseId } = run;
  const { version, mode } = await held(tx, caseId, run);
  const now = await stands(tx, caseId);
  const [c] = await tx.query<
    Pick<RunCase, "name" | "address" | "otherNames" | "fields"> & {
      names: string[];
      site: string | null;
    }
  >(
    `select c.name, c.address, c.other_names as "otherNames", c.fields, u.site,
            u.name || array(select short from customer_short_name where customer_id = u.id order by since) as names
       from customer_case c join customer u on u.id = c.customer_id where c.id = $1`,
    [caseId],
  );
  if (!c) return null;
  const { names, site, ...brand } = c;
  const claims = await claimsOf(tx, caseId, run.id);
  const no = new Map(claims.map((k) => [k.id, k.no]));
  return {
    ...{ ...brand, mode, today, state: now.state, kind: now.kind },
    outcome: now.score?.outcome ?? null,
    asks: now.kind === "waiting" ? (await ledTo(tx, caseId)).asks : null,
    ...{ customer: { names, site }, version: version.file, claims },
    passed: (
      await tx.query<{ gate: string }>(
        "select gate from work_gate where run_id = $1 and state = 'passed'",
        [run.id],
      )
    ).map((g) => g.gate),
    memory: await tx.query<{ kind: string; says: string }>(
      `select m.kind, h.text as says from case_run r
         join work_memory m on m.id::text in (select jsonb_array_elements_text(coalesce(r.setup -> 'memory', '[]')))
         join lateral (select state, text from work_memory_change h where h.memory_id = m.id and h.at <= r.at order by h.at desc, h.id limit 1) h on true
        where r.id = $1 and h.text is not null order by m.at, m.id`,
      [run.id],
    ),
    answers: (await handedAnswers(tx, caseId)).map(({ kind, key, said, claims: ids }) => ({
      ...{ kind, key, said, claims: ids.flatMap((id) => no.get(id) ?? []) },
    })),
  };
}

async function claimsOf(tx: CustomerTx, caseId: string, runId: string): Promise<RunClaim[]> {
  type Rest = Omit<RunClaim, keyof Carrier | "place" | "restsOn">;
  const rest = await tx.query<Rest>(
    `select c.id::text, c.text, c.absent, c.event, c.happened_on::text as "happenedOn", c.source_address as address,
            c.source_title as title, c.source_date::text as day, c.quote, c.basis, c.looked_at as "lookedAt", c.searched,
            coalesce(c.profile_lines, '{}') as "profileLines",
            coalesce(c.run_id = $2, false) as mine,
            (select k.saw from case_claim_check k where k.claim_id = c.id order by k.at desc, k.id limit 1) as saw,
            (select case when k.source_grade is null and k.fact_grade is null then null else json_build_object('source', k.source_grade, 'fact', k.fact_grade) end
               from case_claim_check k where k.claim_id = c.id order by k.at desc, k.id limit 1) as grades
       from case_claim c where c.case_id = $1 order by c.no`,
    [caseId, runId],
  );
  const ties = await tx.query<{ from: string; no: number }>(
    `select t.from_claim::text as "from", c.no from case_claim_tie t join case_claim c on c.id = t.to_claim
      where t.case_id = $1 and t.kind = 'rests_on' order by c.no`,
    [caseId],
  );
  const places = await claimPlaces(tx, caseId);
  const byId = new Map(rest.map((r) => [r.id, r]));
  return (await carriers(tx, caseId)).flatMap((c) => {
    const more = byId.get(c.id);
    if (!more) return [];
    const restsOn = ties.filter((t) => t.from === c.id).map((t) => t.no);
    return [{ ...c, ...more, place: places.get(c.id) ?? "gone", restsOn }];
  });
}

/**
 * Looks the brand up in the customer's lists. On one of them the case goes where the team's file says and the run ends: no
 * model was asked. The step says what was found, for whoever reads the run. False: no longer this runner's.
 */
export async function door(tx: CustomerTx, run: TakenRun, today: string): Promise<boolean> {
  const { version, mode, runId } = await held(tx, run.caseId, run);
  const at = { caseId: run.caseId, version, today, runId };
  const scored = score(await toScore(tx, at, mode));
  const found = version.file.team.stop_rules.find(
    (r) => r.list !== undefined && r.key === (scored.stop?.rule ?? scored.asks),
  );
  const text = found
    ? `The brand is on a list of the customer (${found.key}), or a name close to it is. Nothing was looked up`
    : "The brand is on none of the customer's lists";
  await writeCaseStep(tx, run.id, { part: "door", kind: "note", message: { done: true, text } });
  if (found) {
    await rescore(tx, at, mode, "card");
    await endRun(tx, run as RunHeld, { state: "stopped", reason: "rule", detail: found.key });
  }
  return true;
}
