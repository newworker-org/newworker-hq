// One case with everything that is known of it, read once: its pages, claims with their checks, its newest score, its state.
// Every page of the case (case.ts), its report and the gates of its runs are made from this.

import type { IDEA_FELL_AT } from "@hq/contracts";
import { isPerson, lostGround, type Place as Stand } from "../../customer/current.js";
import type { SourceGrade } from "../../customer/grades.js";
import { isReading, READING } from "../../customer/reading.js";
import { linesAgainst } from "../../customer/views.js";
import {
  evidenceOf,
  type Family,
  familiesOf,
  type Place,
  type PlaceState,
  placeOf,
  stateOfPlace,
} from "../../customer/work/evidence.js";
import { hostOf } from "../../customer/work/host.js";
import { claimPlaces } from "../customer/case.js";
import { FACE } from "./faces.js";
import type { Team } from "./teams.js";
import { rowsOf, WorkRefused, type WorkTx } from "./tx.js";

export type Face = { no: number; name: string; logo: string | null; sector: string | null };
export type ClaimRow = {
  /** The person of the customer whose word the last check is: they called it wrong. */
  refuted_by?: string | null;
  id: string;
  no: number;
  question: string;
  mark: "sourced" | "guess" | "unknown";
  text: string;
  value: string | null;
  absent: boolean;
  event: string | null;
  happened_on: string | null;
  source_address: string | null;
  source_title: string | null;
  source_date: string | null;
  read_on: string | null;
  quote: string | null;
  basis: string | null;
  looked_at: { address: string; opened: string }[] | null;
  about_person: string | null;
  run_id: string | null;
  who: string;
  at: string;
  verdict: "holds" | "does_not_hold" | "cannot_open" | null;
  saw: string | null;
  source_grade: SourceGrade | null;
  fact_grade: number | null;
  same_text_as: number[] | null;
  /** Whether a later claim took its place, and whether what it rests on still stands. */
  stands: Stand;
  grounded: boolean;
};
export type PageRow = {
  address: string;
  title: string | null;
  opened: string;
  why: string | null;
  run_id: string | null;
  on: string;
  at: string;
};
export type AnswerRow = {
  kind: "signal" | "rule";
  key: string;
  part: string | null;
  said: string;
  answer: "full" | "half" | "none" | "yes" | "no" | "unknown";
  held_back: string | null;
  proven: number;
  possible: number;
  why: string | null;
  claims: string[];
};
export type ScoreRow = {
  id: string;
  n: number;
  stage: "card" | "file";
  proven: number;
  possible: number;
  line: number;
  outcome: "passed" | "one_answer" | "under_line" | "stopped";
  asks: string | null;
  run_id: string | null;
  at: string;
};
export type CaseRow = {
  id: string;
  face: Face;
  address: string | null;
  other_names: string[];
  mode: string;
  who: string;
  at: string;
  state: {
    id: string;
    state: string;
    kind: string;
    asks_for: "answer" | "decision" | null;
    next_on: string | null;
    owner: string | null;
    result: string | null;
    stop_rule: string | null;
    reason: string | null;
    because: string;
    who: string;
    at: string;
  };
};
export type Facts = {
  team: Team;
  row: CaseRow;
  /** Every claim that has its words, but the writer's lines. One whose place a later one took is left out. */
  claims: ClaimRow[];
  /** The same with those a later claim replaced: how well a case is known counts all that was found. */
  every: ClaimRow[];
  /** The writer's lines that still stand, by the key they are about. */
  reading: Map<string, ClaimRow>;
  ties: { from_claim: string; to_claim: string; kind: string }[];
  scores: ScoreRow[];
  /** The lines of the newest score. */
  answers: AnswerRow[];
  pages: PageRow[];
  noOf: Map<string, number>;
  /** What the last run wrote of each place of the team's list. */
  told: Map<string, { state: PlaceState; reason: string | null }>;
  /** The ideas of the newest run that had any. */
  ideas: IdeaRow[];
};
export type IdeaRow = {
  service: string | null;
  text: string;
  because: string;
  claims: number[];
  state: "kept" | "refused";
  place: number | null;
  fell_at: (typeof IDEA_FELL_AT)[number] | null;
  why: string;
  could_break: string | null;
};

/** The case of this number in the team, or "not_found". */
export async function caseRow(tx: WorkTx, team: Team, no: string): Promise<CaseRow> {
  const n = /^[1-9]\d{0,8}$/.test(no) ? Number(no) : 0;
  const [row] = await rowsOf<CaseRow>(
    tx,
    `select c.id, ${FACE} as face, c.address, c.other_names, c.mode, c.who, c.at, to_json(s) as state
       from customer_case c join case_state s on s.case_id = c.id and s.until is null
      where c.product_id = $1 and c.no = $2`,
    [team.productId, n],
  );
  if (!row) throw new WorkRefused("not_found");
  return row;
}

export async function factsOf(tx: WorkTx, team: Team, row: CaseRow): Promise<Facts> {
  const [all] = await tx.query<{
    claims: Omit<ClaimRow, "stands" | "grounded">[];
    ties: Facts["ties"];
    scores: ScoreRow[];
    answers: AnswerRow[];
    pages: PageRow[];
    told: { place: string; state: PlaceState; reason: string | null }[];
    ideas: IdeaRow[];
  }>(
    `select
       (select coalesce(json_agg(x order by x.no), '[]') from (
          select k.id, k.no, k.question, k.mark, k.text, k.value, k.absent, k.event, k.happened_on, k.source_address, k.source_title,
                 k.source_date, k.read_at::date as read_on, k.quote, k.basis, k.looked_at, k.about_person, k.run_id, k.who, k.at, h.*
            from case_claim k left join lateral (select verdict, saw, source_grade, fact_grade, same_text_as,
                                (select p.name from customer_person p where 'theirs:' || p.id = h.who) as refuted_by from case_claim_check h where h.claim_id = k.id order by h.at desc, h.id limit 1) h on true
           where k.case_id = $1 and k.erased_at is null) x) as claims,
       (select coalesce(json_agg(json_build_object('from_claim', from_claim, 'to_claim', to_claim, 'kind', kind)), '[]') from case_claim_tie where case_id = $1) as ties,
       (select coalesce(json_agg(json_build_object('id', id, 'n', n, 'stage', stage, 'proven', proven, 'possible', possible, 'line', line, 'outcome', outcome,
                                                   'asks', asks, 'run_id', run_id, 'at', at) order by n), '[]') from case_score where case_id = $1) as scores,
       (select coalesce(json_agg(x), '[]') from (
          select a.kind, a.key, a.part, a.said, a.answer, a.held_back, a.proven, a.possible, a.why,
                 (select coalesce(json_agg(sc.claim_id), '[]') from case_score_claim sc where sc.score_id = a.score_id and sc.kind = a.kind and sc.key = a.key) as claims
            from case_score_answer a where a.score_id = (select id from case_score where case_id = $1 order by n desc limit 1)) x) as answers,
       (select coalesce(json_agg(x order by x.at), '[]') from (
          select address, title, opened, why, run_id, at::date as on, at from case_page where case_id = $1) x) as pages,
       (select coalesce(json_agg(x), '[]') from (
          select distinct on (place) place, state, reason from case_place where case_id = $1 order by place, at desc, id) x) as told,
       (select coalesce(json_agg(x order by x.place nulls last, x.no), '[]') from (
          select no, service, text, because, claims, state, place, fell_at, why, could_break from case_idea
           where run_id = (select run_id from case_idea where case_id = $1 order by at desc limit 1)) x) as ideas`,
    [row.id],
  );
  if (!all) throw new WorkRefused("not_found");
  const places = await claimPlaces(tx, row.id);
  const lost = lostGround(
    all.claims.map((c) => ({ ...c, erased: false })),
    all.ties,
    places,
  );
  const claims = all.claims.map((c) => ({
    ...c,
    stands: places.get(c.id) ?? "stands",
    grounded: !lost.has(c.id),
  }));
  const live = claims.filter((c) => c.stands !== "gone");
  return {
    ...{ team, row, ties: all.ties, scores: all.scores, answers: all.answers, pages: all.pages },
    claims: live.filter((c) => !isReading(c.question)),
    every: claims.filter((c) => !isReading(c.question)),
    reading: new Map(
      live
        .filter((c) => isReading(c.question) && c.grounded)
        .map((c) => [c.question.slice(READING.length), c]),
    ),
    noOf: new Map(claims.map((c) => [c.id, c.no])),
    told: new Map(all.told.map(({ place, ...t }) => [place, t])),
    ideas: all.ideas,
  };
}

/** The writer's lines: those of the agent that argues against are there before a report is written. */
export const writersOwn = (f: Pick<Facts, "team" | "reading">): ClaimRow[] => {
  const theirs = linesAgainst(f.team.file.team);
  return [...f.reading].filter(([about]) => !theirs.includes(about)).map(([, c]) => c);
};

/** A finding holds when its checker saw it on the page. What a person said needs no second look. */
export const holds = (c: Pick<ClaimRow, "who" | "verdict">) =>
  isPerson(c.who) || c.verdict === "holds";
/**
 * What a case found, counted once for every page: the findings with a source that were checked, and those of them that hold.
 * A reading, a guess and an unknown are none. FOUND is the same count in SQL, for the case "c".
 */
export function findingsOf(claims: readonly ClaimRow[]) {
  const checked = claims.filter((c) => c.mark === "sourced" && (c.verdict || isPerson(c.who)));
  return { checked: checked.length, held: checked.filter(holds).length };
}
const SAID = "(k.who like 'theirs:%' or k.who like 'ours:%')";
export const FOUND = `select count(*) filter (where ${SAID} or h.verdict = 'holds')::int as held, count(*) filter (where ${SAID} or h.verdict is not null)::int as checked
   from case_claim k left join lateral (select verdict from case_claim_check h where h.claim_id = k.id order by h.at desc, h.id limit 1) h on true
  where k.case_id = c.id and k.mark = 'sourced' and k.erased_at is null and not starts_with(k.question, '${READING}')`;

/** The pages of a case, each once: read when it opened in any of its visits. */
export function pagesOf(f: Pick<Facts, "pages">) {
  const read = new Set(
    f.pages.filter((p) => p.opened === "content" || p.opened === "part").map((p) => p.address),
  );
  const all = [...new Map(f.pages.map((p) => [p.address, p])).values()].map((p) =>
    read.has(p.address)
      ? (f.pages.findLast(
          (x) => x.address === p.address && (x.opened === "content" || x.opened === "part"),
        ) ?? p)
      : p,
  );
  return { all, read: read.size, shut: all.length - read.size };
}
export const nosOf = (f: Pick<Facts, "noOf">, ids: readonly string[]) =>
  ids.flatMap((id) => f.noOf.get(id) ?? []).toSorted((a, b) => a - b);

export type PlaceSeen = {
  place: Place;
  state: PlaceState;
  pages: PageRow[];
  claims: ClaimRow[];
};
/** Every place of the team's list, and what became of it in this case. */
export function placesSeen(f: Pick<Facts, "team" | "row" | "claims" | "pages" | "told">): {
  family: Family;
  places: PlaceSeen[];
}[] {
  const families = familiesOf(f.team.file.team);
  const own = hostOf(f.row.address);
  const at = (address: string | null) =>
    address === null ? null : (placeOf(address, families, own)?.key ?? null);
  const pages = f.pages.map((p) => [at(p.address), p] as const);
  const claims = f.claims.map((c) => [at(c.source_address), c] as const);
  const absent = new Set(
    f.claims
      .filter((c) => c.absent || c.mark === "unknown")
      .flatMap((c) => c.looked_at ?? [])
      .map((l) => at(l.address)),
  );
  // Where the file names no sites, a claim's own question says which kind of source it came from.
  const kinds = new Map(f.team.file.team.questions.map((q) => [q.key, q.sources]));
  const named = f.team.file.team.places !== undefined;
  return families.map((family) => ({
    family,
    places: family.places.map((place) => {
      const mine = named
        ? claims.filter(([k]) => k === place.key).map(([, c]) => c)
        : f.claims.filter((c) => c.source_address && kinds.get(c.question)?.[0] === place.key);
      const opened = named
        ? pages.filter(([k]) => k === place.key).map(([, p]) => p)
        : f.pages.filter((p) => mine.some((c) => c.source_address === p.address));
      const seen = stateOfPlace(place, opened, {
        claims: mine.length,
        absent: absent.has(place.key),
      });
      // What the pages say counts first. Of a place nobody opened, the agent's own word does.
      const told = f.told.get(place.key);
      const state =
        seen === "not_reached" && told && TOLD.has(told.state) && place.on !== false
          ? told.state
          : seen;
      return { place, state, pages: opened, claims: mine };
    }),
  }));
}

/** What an agent may say of a place it opened no page of. */
const TOLD = new Set<PlaceState>(["not_there", "person"]);

/** The needed places, and those that have a state with a reason: what the gate of the coverage counts. */
export function coverageIn(f: Parameters<typeof placesSeen>[0]) {
  const needed = placesSeen(f)
    .flatMap((x) => x.places)
    .filter((p) => p.place.required && p.place.on !== false);
  return {
    looked: needed.filter((p) => p.state !== "not_reached").length,
    required: needed.length,
  };
}

const OPENED = new Set<PlaceState>(["read", "not_there"]);
/** Counted from every claim and page of the case, so a row of the list and the page of the case say the same. */
export function evidenceIn(f: Pick<Facts, "team" | "row" | "every" | "pages" | "told">) {
  const claims = f.every;
  if (claims.length === 0 && f.pages.length === 0) return null;
  const needed = placesSeen({ ...f, claims })
    .flatMap((x) => x.places)
    .filter((p) => p.place.required && p.place.on !== false);
  return evidenceOf({
    read: needed.filter((p) => OPENED.has(p.state) && p.pages.length > 0).length,
    required: needed.length,
    ...findingsOf(claims),
  });
}
