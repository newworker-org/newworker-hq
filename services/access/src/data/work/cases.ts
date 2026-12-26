// The list of a team's cases. Two reads of the database, however many cases there are: one row for each case to sort, count
// and filter by, then what stands beside the rows of one page.

import { READING } from "../../customer/reading.js";
import { STAGE } from "../../customer/work/gates.js";
import { type StageRef, stageNames, stageOf } from "../../customer/work/line.js";
import { reasonAlone, WORDS } from "../../customer/work/words.js";
import { fold, latin } from "../../work/fold.js";
import { FACE } from "./faces.js";
import { type ClaimRow, evidenceIn, type Face, type PageRow } from "./facts.js";
import { namesOf } from "./names.js";
import type { Team } from "./teams.js";
import { rowsOf, type WorkTx } from "./tx.js";

type Outcome = "passed" | "one_answer" | "under_line" | "stopped";
type Light = {
  id: string;
  no: number;
  name: string;
  other: string;
  sector: string | null;
  address: string | null;
  state: string;
  kind: string;
  asks_for: string | null;
  owner: string | null;
  opened: string;
  looked: string | null;
  at_work: boolean;
  /** Something in it waits for a person: a decision, an answer, a gate or a run at its limit. */
  asks: boolean;
  part: string | null;
  proven: number | null;
  possible: number | null;
  line: number | null;
  outcome: Outcome | null;
};
export type Placed = Light & { stage: StageRef };

/** Every case of the team with what a list sorts and counts by. */
export async function placedCases(tx: WorkTx, team: Team): Promise<Placed[]> {
  const rows = await rowsOf<Light>(
    tx,
    `select c.id, c.no, c.name, array_to_string(c.other_names, ' ') as other, c.fields ->> 'sector' as sector, c.address, s.state, s.kind,
            s.asks_for, s.owner, c.at as opened, r.looked, r.at_work, o.part, z.proven, z.possible, z.line, z.outcome,
            s.kind <> 'closed' and (
              (s.kind = 'waiting' and s.waits_for = 'customer')
              or exists (select from work_gate g where g.case_id = c.id and g.state = 'open')
              or exists (select from case_run x where x.case_id = c.id and x.state = 'stopped' and x.reason = 'money'
                          and not exists (select from case_run y where y.case_id = c.id and y.at > x.at))) as asks
       from customer_case c
       join case_state s on s.case_id = c.id and s.until is null
       left join lateral (select max(coalesce(x.ended_at, x.started_at)) as looked, coalesce(bool_or(x.state = 'running'), false) as at_work
                            from case_run x where x.case_id = c.id) r on true
       left join lateral (select y.part from case_run x join case_step y on y.run_id = x.id
                           where r.at_work and x.case_id = c.id and x.state = 'running' order by y.n desc limit 1) o on true
       left join lateral (select proven, possible, line, outcome from case_score where case_id = c.id order by n desc limit 1) z on true
      where c.product_id = $1`,
    [team.productId],
  );
  return rows.map((r) => ({
    ...r,
    stage: stageOf(team.file.team, team.stages, {
      ...{ state: r.state, part: r.part, atWork: r.at_work },
    }),
  }));
}

export const SORTS = ["waiting", "score", "looked", "name", "no"] as const;
export type Sort = (typeof SORTS)[number];
export type Asked = {
  q?: string | undefined;
  stage?: string | undefined;
  outcome?: string | undefined;
  sector?: string | undefined;
  sort: Sort;
  page: number;
};
export const PAGE = 50;
/** The word of the filter for a case that has no score yet. */
export const NO_OUTCOME = "none";

/** As somebody types a name: small letters, and "dis macunu" finds "Diş Macunu". */
const low = (text: string) => latin(fold(text));
/** What waits for a person comes first, then what is at work, then what rests, then what is closed. */
const RANK: Record<string, number> = { waiting: 1, working: 2, new: 3, resting: 4, closed: 5 };
const rank = (c: Placed) => (c.asks ? 0 : (RANK[c.stage.kind] ?? 9));
const byName = (a: Placed, b: Placed) => a.name.localeCompare(b.name, "tr") || a.no - b.no;
const byScore = (a: Placed, b: Placed) => (b.proven ?? -1) - (a.proven ?? -1) || byName(a, b);
const ORDER: Record<Sort, (a: Placed, b: Placed) => number> = {
  waiting: (a, b) => rank(a) - rank(b) || byScore(a, b),
  score: byScore,
  looked: (a, b) => (b.looked ?? "").localeCompare(a.looked ?? "") || byName(a, b),
  name: byName,
  no: (a, b) => b.no - a.no,
};

export async function casesOf(tx: WorkTx, team: Team, asked: Asked) {
  const all = await placedCases(tx, team);
  const words = low(asked.q?.trim() ?? "");
  const found = all.filter((c) => !words || low(`${c.name} ${c.other}`).includes(words));
  const by = {
    stage: (c: Placed) => c.stage.key,
    outcome: (c: Placed) => c.outcome ?? NO_OUTCOME,
    sector: (c: Placed) => c.sector ?? "",
  };
  type Facet = keyof typeof by;
  const fits = (c: Placed, but?: Facet) =>
    (Object.keys(by) as Facet[]).every((k) => k === but || !asked[k] || by[k](c) === asked[k]);
  const names = stageNames(team.file.team, team.stages);
  const nameOf = {
    stage: (k: string) => names.get(k) ?? k,
    outcome: (k: string) => WORDS.outcome[k as Outcome] ?? WORDS.noOutcome,
    sector: (k: string) => k || "Belirtilmedi",
  };
  // A filter counts what the others leave, so a number beside it is what its press would show.
  const facet = (k: Facet) => {
    const n = new Map<string, number>();
    for (const c of found) if (fits(c, k)) n.set(by[k](c), (n.get(by[k](c)) ?? 0) + 1);
    const inLine = [...names.keys()];
    return [...n]
      .map(([key, count]) => ({ key, name: nameOf[k](key), n: count }))
      .toSorted((a, b) =>
        k === "stage" ? order(inLine, a.key) - order(inLine, b.key) : b.n - a.n,
      );
  };
  const order = (list: string[], key: string) => {
    const stage = team.stages.findIndex((s) => s.key === key);
    return stage === -1 ? team.stages.length + list.indexOf(key) : stage;
  };
  const rows = found.filter((c) => fits(c)).toSorted(ORDER[asked.sort]);
  const page = rows.slice((asked.page - 1) * PAGE, asked.page * PAGE);
  return {
    ...{
      total: rows.length,
      page: asked.page,
      pageSize: PAGE,
      rows: await dressed(tx, team, page),
    },
    facets: { stage: facet("stage"), outcome: facet("outcome"), sector: facet("sector") },
  };
}

type Beside = {
  id: string;
  face: Face;
  line: string | null;
  claims: ClaimRow[];
  pages: PageRow[];
};
/** The rows of a page with their logo, the strongest reason and how well each is known. */
async function dressed(tx: WorkTx, team: Team, cases: readonly Placed[]) {
  if (cases.length === 0) return [];
  const reason = team.file.team.front?.reason?.line ?? null;
  const beside = await rowsOf<Beside>(
    tx,
    `select c.id, ${FACE} as face,
            coalesce(
              (select k.text from case_claim k where k.case_id = c.id and k.question = $2 and k.erased_at is null order by k.no desc limit 1),
              (select a.why from case_score_answer a where a.score_id = z.id and a.held_back is null and (a.answer = 'yes' or a.proven > 0)
                order by a.kind = 'rule' desc, a.proven desc, a.key limit 1)) as line,
            (select coalesce(json_agg(json_build_object('question', k.question, 'mark', k.mark, 'who', k.who, 'absent', k.absent, 'looked_at', k.looked_at,
                      'source_address', k.source_address, 'verdict', (select h.verdict from case_claim_check h where h.claim_id = k.id order by h.at desc, h.id limit 1))), '[]')
               from case_claim k where k.case_id = c.id and k.erased_at is null and not starts_with(k.question, $3)) as claims,
            (select coalesce(json_agg(json_build_object('address', p.address, 'opened', p.opened, 'why', p.why)), '[]') from case_page p where p.case_id = c.id) as pages
       from customer_case c
       left join lateral (select id from case_score where case_id = c.id order by n desc limit 1) z on true
      where c.id = any($1::uuid[])`,
    [cases.map((c) => c.id), reason === null ? null : READING + reason, READING],
  );
  const names = await namesOf(tx);
  const of = new Map(beside.map((b) => [b.id, b]));
  return cases.flatMap((c) => {
    const b = of.get(c.id);
    if (!b) return [];
    const row = { address: c.address } as Parameters<typeof evidenceIn>[0]["row"];
    return [
      {
        ...b.face,
        ...{
          asks: c.asks,
          stage: c.stage,
          outcome: c.outcome,
          line: b.line && reasonAlone(b.line),
          lookedAt: c.looked,
        },
        score: scoreOf(c),
        evidence: evidenceIn({ team, row, every: b.claims, pages: b.pages, told: new Map() }),
        owner: c.owner === null ? null : names(c.owner).name,
      },
    ];
  });
}

export const scoreOf = (c: Pick<Light, "proven" | "possible" | "line">) =>
  c.proven === null || c.possible === null || c.line === null
    ? null
    : { value: c.proven, possible: c.possible, line: c.line };

/** What each stage of the line holds now, and what came into it and went on this month. */
export async function stagesNow(tx: WorkTx, team: Team, cases: readonly Placed[]) {
  const [n] = await tx.query<Record<string, number>>(
    `with month as (select $2::date::timestamptz as since),
          mine as (select id, at from customer_case where product_id = $1),
          run as (select r.id, r.case_id, r.goal from case_run r, month where r.case_id in (select id from mine) and r.at >= month.since),
          step as (select r.case_id, bool_or(s.part = 'gather') as gather, bool_or(s.part in ('check', 'recheck')) as checked from run r join case_step s on s.run_id = r.id group by 1),
          z as (select z.case_id, bool_or(z.stage = 'card') as card, bool_or(z.stage = 'card' and z.outcome in ('passed', 'one_answer')) as card_on,
                       bool_or(z.stage = 'file') as file, bool_or(z.stage = 'file' and z.outcome in ('passed', 'one_answer')) as file_on
                  from case_score z, month where z.case_id in (select id from mine) and z.at >= month.since group by 1),
          s as (select s.case_id, bool_or(s.kind = 'waiting' and s.waits_for = 'customer') as asked,
                       bool_or(s.kind = 'waiting' and s.waits_for = 'customer' and s.until is not null) as answered
                  from case_state s, month where s.case_id in (select id from mine) and s.at >= month.since group by 1)
     select (select count(*) from mine, month where at >= month.since)::int as new_seen,
            (select count(distinct r.case_id) from run r join mine m on m.id = r.case_id, month where m.at >= month.since)::int as new_passed,
            (select count(*) from z where card)::int as quick_seen, (select count(*) from z where card_on)::int as quick_passed,
            (select count(*) from step where gather)::int as gather_seen, (select count(*) from step where gather and checked)::int as gather_passed,
            (select count(*) from step where checked)::int as check_seen, (select count(*) from step join z using (case_id) where checked and file)::int as check_passed,
            (select count(*) from z where file)::int as score_seen, (select count(*) from z where file_on)::int as score_passed,
            (select count(*) from s where asked)::int as decide_seen, (select count(*) from s where answered)::int as decide_passed`,
    [team.productId, tx.company.monthStart],
  );
  const word = Object.fromEntries(Object.entries(STAGE).map(([k, v]) => [v, k]));
  // A case that came to a stage has been through those before it, also when a person or an older file let it skip one. So no
  // stage sees more than the one before let on.
  const rows = team.stages.map((s) => ({
    ...{ key: s.key, name: s.name, does: s.does, gate: s.gate },
    now: cases.filter((c) => c.stage.key === s.key).length,
    seen: n?.[`${word[s.key]}_seen`] ?? 0,
    passed: n?.[`${word[s.key]}_passed`] ?? 0,
  }));
  for (const [i, row] of [...rows.entries()].toReversed()) {
    row.passed = Math.max(row.passed, rows[i + 1]?.seen ?? 0);
    row.seen = Math.max(row.seen, row.passed);
  }
  return rows;
}
