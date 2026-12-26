// The cases of a customer: opening one, what agents and people hand in, the score after each, and where it goes.
// The points and the flow are pure code (src/customer/score.ts and flow.ts). This file reads what they need, saves
// what they say, and refuses what the team's file does not allow, in words for the one who asked.

import type {
  CASE_ASKS_FOR,
  CASE_RESULT_KINDS,
  CASE_STATE_BECAUSE,
  CASE_STATE_KINDS,
} from "@hq/contracts";
import { isPerson, type Place, placesOf } from "../../customer/current.js";
import { workingDay } from "../../customer/days-off.js";
import {
  type Now,
  nextState,
  ownerOf,
  plusDays,
  type Stays,
  stateOf,
} from "../../customer/flow.js";
import {
  type ChecksFile,
  type ClaimsFile,
  claimsFaults,
  type Earlier,
  type HandedClaim,
  siteFaults,
  twice,
  type VersionFile,
  workFaults,
} from "../../customer/forms.js";
import { type Graded, settled } from "../../customer/grades.js";
import { peopleIn } from "../../customer/labels.js";
import { type Brand, compareBrands } from "../../customer/listed.js";
import { READING } from "../../customer/reading.js";
import {
  answerFromList,
  type ClaimFact,
  type HeldBack,
  type Outcome,
  onlyWarns,
  type Said,
  type Scored,
  score,
} from "../../customer/score.js";
import { siteOf } from "../../customer/site.js";
import { againstRule } from "../../customer/views.js";
import { hostOf } from "../../customer/work/host.js";
import { keyOf, normalise, onNeverList } from "../../search/address.js";
import { newestVersion, versionOfRun } from "./customer.js";
import {
  caseOfMine,
  endRun,
  hasOpenRun,
  NOT_MINE,
  type RunHeld,
  stopRuns,
  type TakenRun,
} from "./runs.js";
import { newestSites } from "./sites.js";
import { type CustomerTx, refuse } from "./tx.js";
import { withdrawAgainst } from "./views.js";

type Version = Awaited<ReturnType<typeof newestVersion>>;

/** Where a case stands, for the one who just changed it. */
export type Stands = {
  id: string;
  no: number;
  state: string;
  kind: (typeof CASE_STATE_KINDS)[number];
  asksFor: (typeof CASE_ASKS_FOR)[number] | null;
  because: (typeof CASE_STATE_BECAUSE)[number];
  nextStep: string | null;
  nextOn: string | null;
  owner: string | null;
  result: string | null;
  resultKind: (typeof CASE_RESULT_KINDS)[number] | null;
  stopRule: string | null;
  /** The number of the claim behind the rule. */
  stopClaim: number | null;
  score: {
    n: number;
    stage: "card" | "file";
    proven: number;
    possible: number;
    line: number;
    outcome: Outcome;
    asks: string | null;
    /** Who was asked about that already, and didn't know. */
    unsure: string | null;
    test: boolean;
    /** How many of an agent's sourced claims stand behind the score, and how many of them a checker has opened. */
    claims: number;
    checked: number;
    /** The active stop rules nobody could answer. They hold nothing up, so whoever decides has to see them. The one
     * the customer is asked about now is not among them. */
    unknownRules: {
      rule: string;
      said: Said["said"];
      heldBack: HeldBack | null;
      /** Only a person may look it up: the team's file has the address. */
      lookUp: boolean;
      /** It would hold nothing up, whatever the answer. */
      warns: boolean;
    }[];
    /** The rules that hold and only warn: whoever contacts the brand reads them first. */
    warnings: string[];
    /** The signals with points still open: without an answer that counts, or half proven where only a person knows more. */
    openSignals: {
      signal: string;
      open: number;
      said: Said["said"];
      heldBack: HeldBack | null;
      /** A person was asked already, and it is still open: they didn't know. */
      askedInVain: boolean;
    }[];
  } | null;
};
/** After a hand-in: also why the new score moved nothing, when it did not. */
export type After = Stands & { stays?: Stays };

export async function stands(tx: CustomerTx, caseId: string): Promise<Stands> {
  const rows = await tx.query<Stands>(
    `with word as (
       select v.id as version_id, r as rule, r ->> 'key' as key, coalesce(r #>> array['modes', c.mode] = 'warn', false) as warns
         from customer_case c, team_version v, jsonb_array_elements(v.file -> 'team' -> 'stop_rules') r
        where c.id = $1 and v.id = (select z.version_id from case_score z where z.case_id = c.id order by z.n desc limit 1))
     select c.id::text, c.no, s.state, s.kind, s.asks_for as "asksFor", s.because, s.next_step as "nextStep",
            s.next_on::text as "nextOn", s.owner, s.result, s.result_kind as "resultKind", s.stop_rule as "stopRule",
            (select x.no from case_claim x where x.id = s.claim_id) as "stopClaim",
            (select json_build_object('n', z.n, 'stage', z.stage, 'proven', z.proven, 'possible', z.possible, 'line', z.line,
                                      'outcome', z.outcome, 'asks', z.asks, 'test', z.test,
                                      'unsure', (select x.who from case_claim x where x.case_id = c.id and x.question = z.asks and x.value = 'unknown'
                                                    and x.who not like 'agent:%' order by x.no desc limit 1),
                                      'claims', b.claims, 'checked', b.checked,
                                      'unknownRules', (select coalesce(json_agg(json_build_object('rule', a.key, 'said', a.said, 'heldBack', a.held_back,
                                                                                                    'lookUp', w.rule ? 'look_up', 'warns', w.warns) order by a.key), '[]')
                                                         from case_score_answer a, word w where a.score_id = z.id and a.kind = 'rule' and a.answer = 'unknown'
                                                           and w.key = a.key and a.key is distinct from z.asks),
                                      'warnings', (select coalesce(json_agg(a.key order by a.key), '[]')
                                                     from case_score_answer a, word w where a.score_id = z.id and a.kind = 'rule' and a.answer = 'yes'
                                                      and w.key = a.key and w.warns),
                                      'openSignals', (select coalesce(json_agg(json_build_object('signal', a.key, 'open', a.possible - a.proven, 'said', a.said, 'heldBack', a.held_back,
                                                                                                      'askedInVain', exists (select from case_claim x where x.case_id = c.id and x.question = a.key and x.who not like 'agent:%')) order by a.possible - a.proven desc, a.key), '[]')
                                                           from case_score_answer a where a.score_id = z.id and a.kind = 'signal' and a.possible > a.proven))
               from case_score z,
                    lateral (select count(distinct x.id)::int as claims, count(distinct k.claim_id)::int as checked
                               from case_score_claim sc
                               join case_claim x on x.id = sc.claim_id and x.mark = 'sourced' and x.who like 'agent:%'
                               left join case_claim_check k on k.claim_id = x.id
                              where sc.score_id = z.id) b
              where z.case_id = c.id order by z.n desc limit 1) as score
       from customer_case c join case_state s on s.case_id = c.id and s.until is null
      where c.id = $1`,
    [caseId],
  );
  return rows[0] ?? refuse(`There is no such case: ${caseId}`);
}

// ---------- opening ----------
export type NewCase = {
  productId: string;
  mode: string;
  name: string;
  address: string | null;
  otherNames?: string[];
  fields?: Record<string, string>;
  /** Yes, it is another one than the case with this name, or one like it. */
  sameName?: boolean;
  who: string;
};

export async function openCase(tx: CustomerTx, c: NewCase, today: string): Promise<Stands> {
  // Held until the end, so two cases opened at the same moment get two numbers.
  const product = await tx.query<{ state: string }>(
    "select state from customer_product where id = $1 for update",
    [c.productId],
  );
  if (product[0]?.state === "paused" || product[0]?.state === "ended")
    refuse(`This product is ${product[0].state}: no case is opened for it`);
  const version = await newestVersion(tx, c.productId);
  const { team } = version.file;
  if (!team.modes.some((m) => m.key === c.mode)) refuse(`The team has no mode "${c.mode}"`);
  for (const f of Object.keys(c.fields ?? {}))
    if (!team.fields.some((x) => x.key === f)) refuse(`The team has no field "${f}"`);

  const url =
    c.address === null ? null : (normalise(c.address) ?? refuse("That is not a web address"));
  if (url && onNeverList(url.hostname, team.closed_hosts))
    refuse(`${url.hostname} is closed to us: give the brand's own address, or none`);
  const others = await tx.query<{ no: number; id: string } & Brand>(
    "select no, id::text, name || other_names as names, address from customer_case where product_id = $1 order by no",
    [c.productId],
  );
  const mine = { names: [c.name, ...(c.otherNames ?? [])], address: c.address };
  const by = team.same_case ?? "site";
  const near = others.map((o) => ({ ...o, is: compareBrands(o, mine, by) }));
  const twin = near.find((o) => o.is === "same_site");
  if (twin)
    refuse(
      `This ${by} has a case already: case ${twin.no}, ${twin.id}`,
      ...(by === "site"
        ? ["If it is another brand of the same site, open it without an address"]
        : []),
    );
  const like = near.find((o) => o.is === "same_name") ?? near.find((o) => o.is === "similar");
  if (like && !c.sameName)
    refuse(
      `${like.is === "same_name" ? "This name has a case already" : "A brand like this one has a case already"}: case ${like.no}, ${like.id}`,
      "If it is another one, run it again with --same-name",
    );

  const rows = await tx.query<{ id: string }>(
    `insert into customer_case (customer_id, product_id, no, name, address, address_key, other_names, fields, mode, version_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10) returning id::text`,
    [
      tx.customerId,
      c.productId,
      (others.at(-1)?.no ?? 0) + 1,
      c.name,
      url && keyOf(url),
      siteOf(c.address, by)?.key ?? null,
      c.otherNames ?? [],
      JSON.stringify(c.fields ?? {}),
      c.mode,
      version.id,
    ],
  );
  const id = rows[0]?.id ?? refuse("The case was not written");
  await enter(tx, { caseId: id, version, today }, { state: team.flow.start, because: "opened" });
  return stands(tx, id);
}

// ---------- states ----------
type At = { caseId: string; version: Version; today: string; runId?: string | null };

/** Puts a case into a state. What the caller leaves out of the next step is the state's own, from the team's file. */
async function enter(
  tx: CustomerTx,
  { caseId, version, today }: At,
  to: {
    state: string;
    because: Stands["because"];
    scoreId?: string | null;
    next?: string | undefined;
    on?: string | undefined;
    owner?: string | undefined;
    result?: string | null;
    stop?: { rule: string; claim: string | null } | null;
    reason?: string | undefined;
  },
): Promise<void> {
  const state = stateOf(version.file.team, to.state);
  let step: { next: string; on: string; owner: string } | null = null;
  if (state.kind !== "closed") {
    const [at] = await tx.query<{ zone: string }>("select time_zone as zone from customer");
    step = {
      next: to.next ?? state.next ?? "",
      on: to.on ?? workingDay(plusDays(today, state.days ?? 0), at?.zone ?? ""),
      owner: to.owner ?? ownerOf(state.owner ?? { ours: "daily" }, await openDuties(tx, today)),
    };
  }
  // Whatever still works on the case ends with it, and when a person takes it out of the team's hands.
  if (state.kind === "closed")
    await stopRuns(
      tx,
      { caseId },
      to.stop ? { reason: "rule", detail: to.stop.rule } : { reason: "case_closed" },
    );
  else if (to.because === "person" && state.kind !== "working")
    await stopRuns(tx, { caseId }, { reason: "person" });
  await tx.query(
    `insert into case_state (customer_id, case_id, state, next_step, next_on, owner, because, score_id, result, stop_rule, claim_id, reason, version_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      tx.customerId,
      caseId,
      to.state,
      step?.next ?? null,
      step?.on ?? null,
      step?.owner ?? null,
      to.because,
      to.scoreId ?? null,
      to.result ?? null,
      to.stop?.rule ?? null,
      to.stop?.claim ?? null,
      to.reason ?? null,
      version.id,
    ],
  );
}

/** Lays a case aside because a gate of its team says so. One that rests or waits for a person already stays there. */
export async function layAside(tx: CustomerTx, at: At): Promise<void> {
  const { kind } = await stands(tx, at.caseId);
  const to = at.version.file.team.states.find((s) => s.kind === "resting");
  if (!to || (kind !== "working" && kind !== "new")) return;
  await tx.as("rule:flow");
  await enter(tx, at, { state: to.key, because: "under_line" });
}

/** Who answers for what today. A person of theirs who has left, or was erased, answers for nothing. */
function openDuties(tx: CustomerTx, today: string) {
  return tx.query<Parameters<typeof ownerOf>[1][number]>(
    `with there as (select id from customer_person where erased_at is null and (active_until is null or active_until >= $1::date))
     select side, topic,
            case side when 'ours' then 'ours:' || our_person else (select 'theirs:' || id from there where id = their_person) end as who,
            case side when 'ours' then 'ours:' || our_deputy else (select 'theirs:' || id from there where id = their_deputy) end as deputy
       from customer_duty where until is null`,
    [today],
  );
}

export type ByHand = {
  caseId: string;
  to: string;
  next?: string | undefined;
  on?: string | undefined;
  owner?: string | undefined;
  result?: string | undefined;
  /** For a result of the kind "stopped": the rule. */
  rule?: string | undefined;
  reason?: string | undefined;
  who: string;
};

export async function move(tx: CustomerTx, m: ByHand, today: string): Promise<Stands> {
  const { version, mode } = await held(tx, m.caseId);
  const { team } = version.file;
  const now = await stands(tx, m.caseId);
  const to = team.states.find((s) => s.key === m.to) ?? refuse(`The team has no state "${m.to}"`);
  // Resting and closed are open from everywhere. Any other way stands in the file.
  const free = to.kind === "resting" || to.kind === "closed";
  if (!free && !team.moves[now.state]?.includes(to.key))
    refuse(`There is no way from "${now.state}" to "${to.key}" in the team's file`);
  const result = team.results.find((r) => r.key === m.result);
  if (m.result && !result) refuse(`The team has no result "${m.result}"`);
  if (to.kind === "closed" && !result) refuse("A closed case needs a result: --result");
  if (to.kind !== "closed" && result) refuse("Only a closed case has a result");
  if ((result?.kind === "stopped") !== Boolean(m.rule))
    refuse("A result of the kind stopped, and only that one, names its rule: --rule");
  if (m.rule && !team.stop_rules.some((r) => r.key === m.rule))
    refuse(`The team has no stop rule "${m.rule}"`);
  const open = (now.score?.claims ?? 0) - (now.score?.checked ?? 0);
  if (to.asks === "decision" && open > 0)
    refuse(`${open} claims behind the score are not checked yet: a decision cannot be asked`);
  // Aside, closed, and the question itself are always open.
  if (!free && to.asks !== "answer") {
    const asked = await toScore(tx, { caseId: m.caseId, version, today }, mode);
    notOnAList(asked, m.caseId);
    if (to.kind === "waiting") nothingHolds(asked, m.caseId);
  }
  await enter(
    tx,
    { caseId: m.caseId, version, today },
    {
      ...m,
      state: to.key,
      because: "person",
      result: result?.key ?? null,
      stop: m.rule ? { rule: m.rule, claim: null } : null,
    },
  );
  return stands(tx, m.caseId);
}

/** What an undone decision says in the history of its case. */
export const UNDONE = "Karar geri alındı.";
/**
 * Takes a person's last decision back: the case stands again where it stood before, as a new line of its history. Null: the
 * decision is not theirs, is too old, or something was built on it.
 */
export async function takeBack(
  tx: CustomerTx,
  o: { stateId: string; who: string; minutes: number },
  today: string,
): Promise<Stands | null> {
  type Before = Record<"case" | "state" | "owner" | "next" | "on", string> & {
    score: string | null;
  };
  const [b] = await tx.query<Before>(
    `select s.case_id::text as "case", b.state, b.owner, b.next_step as next, b.next_on::text as "on", b.score_id::text as score
       from case_state s join case_state b on b.case_id = s.case_id and b.until = s.at and b.asks_for = 'decision'
      where s.id = $1 and s.until is null and s.because = 'person' and s.who = $2
        and s.at > clock_timestamp() - make_interval(mins => $3)
        and not exists (select from case_run r where r.case_id = s.case_id and r.at >= s.at)
        and not exists (select from case_score z where z.case_id = s.case_id and z.at >= s.at)`,
    [o.stateId, o.who, o.minutes],
  );
  if (!b) return null;
  const { version } = await held(tx, b.case);
  await enter(
    tx,
    { caseId: b.case, version, today },
    {
      ...{ state: b.state, because: "person", scoreId: b.score, reason: UNDONE },
      ...{ next: b.next, on: b.on, owner: b.owner },
    },
  );
  return stands(tx, b.case);
}

/**
 * A person of the customer says that a finding is wrong. It is a check like any other, by a person: the finding stays, no
 * longer counts, and the score is made again without it.
 */
export async function refuteClaim(
  tx: CustomerTx,
  r: { caseId: string; no: number; why: string; who: string },
  today: string,
): Promise<"done" | "not_there" | "fell_already" | "a_persons"> {
  const { version, mode } = await held(tx, r.caseId);
  const [c] = await tx.query<{ id: string; agents: boolean; fell: boolean }>(
    `select k.id::text, k.who like 'agent:%' as agents,
            coalesce((select h.verdict = 'does_not_hold' from case_claim_check h where h.claim_id = k.id order by h.at desc, h.id limit 1), false) as fell
       from case_claim k where k.case_id = $1 and k.no = $2 and k.mark = 'sourced' and k.erased_at is null and not starts_with(k.question, $3)`,
    [r.caseId, r.no, READING],
  );
  if (!c) return "not_there";
  if (!c.agents) return "a_persons";
  if (c.fell) return "fell_already";
  await tx.as(r.who);
  await tx.query(
    `insert into case_claim_check (customer_id, case_id, claim_id, verdict, saw) values ($1, $2, $3, 'does_not_hold', $4)`,
    [tx.customerId, r.caseId, c.id, r.why],
  );
  await rescore(tx, { caseId: r.caseId, version, today }, mode, null);
  return "done";
}

/** The first way the team's file has from here into a state where its agents work. */
export async function backToWork(tx: CustomerTx, caseId: string, who: string, today: string) {
  const { version } = await held(tx, caseId);
  const { team } = version.file;
  const now = await stands(tx, caseId);
  if (now.kind === "working") return now;
  // Somebody decided that. To open it again is a decision too (openAgain), so it is no part of starting work.
  if (now.kind === "closed")
    refuse(
      "This case is closed. A person opens it again first: on its page, or with pnpm case:move",
    );
  return move(tx, { caseId, to: wayToWork(team, now.state), who }, today);
}

/** A closed case goes back to work, because a person says so and why. */
export async function openAgain(
  tx: CustomerTx,
  { caseId, who, reason }: { caseId: string; who: string; reason: string | undefined },
  today: string,
) {
  const { version } = await held(tx, caseId);
  const now = await stands(tx, caseId);
  if (now.kind !== "closed") refuse("This case is not closed");
  if (!reason) refuse("Say why it is opened again");
  if (reason && reason.length > 1000) refuse("The reason is too long: up to 1,000 letters");
  return move(tx, { caseId, to: wayToWork(version.file.team, now.state), who, reason }, today);
}

function wayToWork(team: VersionFile["team"], from: string): string {
  const works = (key: string) => team.states.some((s) => s.key === key && s.kind === "working");
  return (
    team.moves[from]?.find(works) ??
    refuse(`There is no way from "${from}" back to work in the team's file`)
  );
}

type Asked = Parameters<typeof score>[0];
/** All a score needs to know of a case, as it stands now. */
export const toScore = async (
  tx: CustomerTx,
  { caseId, version, today }: At,
  mode: string,
): Promise<Asked> => ({
  ...{ version: version.file, versionDay: version.folder.slice(0, 10), mode, day: today },
  ...{ brand: await brandOf(tx, caseId), claims: await facts(tx, caseId) },
  said: await handedAnswers(tx, caseId),
});

/** A list may have changed since the last score, so a person's move looks at the lists of today. */
function notOnAList(asked: Asked, caseId: string): void {
  for (const rule of asked.version.team.stop_rules) {
    const uses = rule.active ? rule.modes[asked.mode] : undefined;
    const how = uses && answerFromList(rule, asked)?.found?.how;
    if (!how) continue;
    const list = `the list ${rule.list} of ${asked.versionDay} (rule ${rule.key})`;
    if (how === "same" && uses === "stop")
      refuse(`This name is on ${list}, so the case goes no further`, "Take it off, or close it");
    refuse(
      how === "same" ? `This name is on ${list}` : `A name close to it is on ${list}`,
      yesOrNo(caseId, rule.key),
    );
  }
}
const yesOrNo = (caseId: string, rule: string) =>
  `Ask somebody who knows, and write what they say: pnpm case:answer ${caseId} --about ${rule} --answer <yes|no> --text <words>`;

/** A stop rule somebody proved holds a case back until somebody else says no, or the proof falls. */
function nothingHolds(asked: Asked, caseId: string): void {
  const { stop_rules } = asked.version.team;
  const holds = score(asked).answers.find(
    (a) =>
      a.kind === "rule" &&
      a.answer === "yes" &&
      !onlyWarns(
        stop_rules.find((r) => r.key === a.key),
        asked.mode,
      ),
  );
  if (holds)
    refuse(
      `The stop rule "${holds.key}" holds, so the case goes no further`,
      yesOrNo(caseId, holds.key),
      "Or close it",
    );
}

// ---------- what is handed in ----------
/**
 * The case, held until the end of the transaction, with the newest version of its team. With "run" only for the runner
 * that has that run of this case: another one may still hold the words of somebody who was erased. A run is held against
 * the version it was ordered with, for its agents know no other.
 */
export async function held(tx: CustomerTx, caseId: string, run?: RunHeld | null) {
  const rows = await tx.query<{ product: string; mode: string }>(
    "select product_id::text as product, mode from customer_case where id = $1 for no key update",
    [caseId],
  );
  const c = rows[0] ?? refuse(`There is no such case: ${caseId}`);
  if (run && ((await caseOfMine(tx, run)) ?? refuse(NOT_MINE)) !== caseId)
    refuse("This run is for another case. Nothing was written");
  const version = run ? await versionOfRun(tx, run.id) : await newestVersion(tx, c.product);
  return { mode: c.mode, version, runId: run?.id ?? null };
}

export type HandIn<File> = {
  caseId: string;
  file: File;
  sha256: string;
  /** The run it comes from, when an agent of ours handed it in. */
  run?: RunHeld | null;
};

/**
 * What is handed in is written once, and a claim's number exists in every case. So a file says whose it is, and one that
 * was made for another case is refused before anything else is looked at.
 */
export async function isOfThisCase(
  tx: CustomerTx,
  { team }: VersionFile,
  h: HandIn<{ case: string }>,
): Promise<void> {
  const { names, address } = await brandOf(tx, h.caseId);
  const by = team.same_case ?? "site";
  const said = h.file.case;
  const same =
    address === null
      ? compareBrands({ names: [said], address: null }, { names, address: null }) === "same_name"
      : compareBrands({ names: [], address: said }, { names: [], address }, by) === "same_site";
  if (!same)
    refuse(
      `case: this file is for another case. It names another ${address === null ? "name" : by} than case ${h.caseId} has`,
    );
}

/** The line of the work itself: how long, how much, and which file, so the same one is not taken twice. */
export async function handedIn(
  tx: CustomerTx,
  version: Version,
  h: HandIn<{ work: ClaimsFile["work"] }>,
  what: string,
  today: string,
): Promise<void> {
  const { work } = h.file;
  const [ended] = await tx.query<{ day: string }>(
    "select to_char($1::timestamptz at time zone time_zone, 'YYYY-MM-DD') as day from customer",
    [work.ended_at],
  );
  if (ended && ended.day > today) refuse(`work: it ended on ${ended.day}, and today is ${today}`);
  const mark = `${what}/${h.sha256.slice(0, 16)}`;
  const twice = await tx.query(
    "select 1 from customer_log where case_id = $1 and act = 'handed_in' and result = $2",
    [h.caseId, mark],
  );
  if (twice.length > 0) refuse("This file was handed in already");
  await tx.query(
    `insert into customer_log (customer_id, act, object, case_id, result, version_id, ms, cost_usd, ended_at, run_id)
     values ($1, 'handed_in', 'work', $2, $3, $4, $5, $6, $7, $8)`,
    [
      tx.customerId,
      h.caseId,
      mark,
      version.id,
      Date.parse(work.ended_at) - Date.parse(work.started_at),
      work.cost_usd,
      work.ended_at,
      h.run?.id ?? null,
    ],
  );
}

type NewClaim = Partial<HandedClaim> &
  Pick<HandedClaim, "question" | "mark" | "text"> & {
    /** The lines of the customer's profile it rests on, by key. Only the writer names them. */
    profile_lines?: string[] | null;
  };

export async function addClaim(
  tx: CustomerTx,
  { caseId, version, runId }: Pick<At, "caseId" | "version" | "runId">,
  no: number,
  c: NewClaim,
  model: string | null,
): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    `insert into case_claim (customer_id, case_id, no, question, mark, text, value, absent, event, happened_on, source_address,
                             source_title, source_date, read_at, quote, basis, looked_at, searched, about_person, test, model, version_id, profile_lines, run_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18::jsonb, $19, $20, $21, $22, $23, $24)
     returning id::text`,
    [
      tx.customerId,
      caseId,
      no,
      c.question,
      c.mark,
      c.text,
      c.value ?? null,
      c.absent ?? false,
      c.event ?? null,
      c.happened_on ?? null,
      c.source?.address ?? null,
      c.source?.title ?? null,
      c.source?.date ?? null,
      c.read_at ?? null,
      c.quote ?? null,
      c.basis ?? null,
      c.looked_at ? JSON.stringify(c.looked_at) : null,
      c.searched ? JSON.stringify(c.searched) : null,
      c.about_person ?? null,
      c.test ?? false,
      model,
      version.id,
      c.profile_lines ?? null,
      runId ?? null,
    ],
  );
  return rows[0]?.id ?? refuse("The claim was not written");
}

export async function addTie(
  tx: CustomerTx,
  caseId: string,
  t: { from: string | undefined; to: string | undefined; kind: ClaimsFile["ties"][number]["kind"] },
): Promise<void> {
  await tx.query(
    "insert into case_claim_tie (customer_id, case_id, from_claim, to_claim, kind) values ($1, $2, $3, $4, $5)",
    [tx.customerId, caseId, t.from, t.to, t.kind],
  );
}

const lastClaim = async (tx: CustomerTx, caseId: string) =>
  (
    await tx.query<{ no: number }>(
      "select coalesce(max(no), 0)::int as no from case_claim where case_id = $1",
      [caseId],
    )
  )[0]?.no ?? 0;

export async function addClaims(
  tx: CustomerTx,
  h: HandIn<ClaimsFile>,
  today: string,
): Promise<After & { numbers: Record<string, number> }> {
  const { file, caseId } = h;
  const { version, mode, runId } = await held(tx, caseId, h.run);
  await isOfThisCase(tx, version.file, h);
  const now = await stands(tx, caseId);
  if (now.kind === "closed") refuse("This case is closed. Open it again first: pnpm case:move");
  if (file.stage === "file" && now.kind !== "working")
    refuse(
      `The case stands in "${now.state}" and is not being worked on, so a finished file is not taken`,
      "Move it first: pnpm case:move",
    );
  const answered = await tx.query<{ question: string }>(
    "select distinct question from case_claim where case_id = $1",
    [caseId],
  );
  const named = [
    ...file.ties.map((t) => t.to),
    ...[...file.signals, ...file.stops].flatMap((s) => s.claims),
  ].filter((k) => typeof k === "number");
  const there = await tx.query<{ id: string; no: number; who: string } & Earlier>(
    "select id::text, no, who, question, mark, absent from case_claim where case_id = $1 and no = any($2::int[])",
    [caseId, named],
  );
  const before = new Map(there.map((c) => [c.no, c.id]));
  // A run has labelled its claims itself (case-run/claims.ts), so what it brings never comes back for that.
  const labelled = runId
    ? []
    : await tx.query<{ question: string; value: string; about_person: string }>(
        "select question, value, about_person from case_claim where case_id = $1 and about_person is not null and value is not null order by no",
        [caseId],
      );
  const faults = claimsFaults(
    file,
    version.file,
    new Set(answered.map((a) => a.question)),
    new Map(there.map((c) => [c.no, c])),
    {
      people: peopleIn(labelled, version.file.team),
      company: (await brandOf(tx, caseId)).names,
    },
  );
  faults.push(...siteFaults(file, (await newestSites(tx))?.file.sources ?? []));
  for (const { to, kind } of file.ties)
    if (kind === "corrects" && there.some((c) => c.no === to && isPerson(c.who)))
      faults.push(
        `ties: a person said claim ${to}, so no agent corrects it. Say that they conflict`,
      );
  if (faults.length > 0) refuse(...faults);

  await handedIn(tx, version, h, file.stage, today);
  const ids = new Map<string, string>();
  const numbers: Record<string, number> = {};
  let no = await lastClaim(tx, caseId);
  for (const c of file.claims) {
    no += 1;
    numbers[c.key] = no;
    ids.set(c.key, await addClaim(tx, { caseId, version, runId }, no, c, file.by.model));
  }
  const idsOf = (keys: (string | number)[]) => [
    ...new Set(keys.flatMap((k) => (typeof k === "number" ? before.get(k) : ids.get(k)) ?? [])),
  ];
  for (const t of file.ties)
    await addTie(tx, caseId, {
      from: ids.get(t.from),
      to: typeof t.to === "number" ? before.get(t.to) : ids.get(t.to),
      kind: t.kind,
    });
  const rest = (s: ClaimsFile["signals"][number] | ClaimsFile["stops"][number]) => ({
    ...{ said: s.answer, claims: idsOf(s.claims), why: s.why },
  });
  await addAnswers(tx, caseId, [
    ...file.signals.map((s) => ({ kind: "signal" as const, key: s.signal, ...rest(s) })),
    ...file.stops.map((s) => ({ kind: "rule" as const, key: s.rule, ...rest(s) })),
  ]);
  const after = await rescore(tx, { caseId, version, today, runId }, mode, file.stage);
  return { ...after, numbers };
}

export async function addChecks(
  tx: CustomerTx,
  h: HandIn<ChecksFile>,
  today: string,
): Promise<After> {
  const { file, caseId } = h;
  const { version, mode, runId } = await held(tx, caseId, h.run);
  await isOfThisCase(tx, version.file, h);
  if (!version.file.team.agents.some((a) => a.key === file.by.agent))
    refuse(`by: the team has no agent "${file.by.agent}"`);
  const rows = await tx.query<{
    id: string;
    no: number;
    question: string;
    mark: string;
    model: string | null;
    who: string;
    rests: boolean;
  }>(
    `select c.id::text, c.no, c.question, c.mark, c.model, c.who,
            exists (select from case_claim_tie t where t.from_claim = c.id and t.kind = 'rests_on') as rests
       from case_claim c where c.case_id = $1`,
    [caseId],
  );
  const faults = workFaults(file.work);
  for (const no of twice(file.checks.map((k) => k.claim)))
    faults.push(`claim ${no} is checked twice in this file`);
  const found = file.checks.flatMap((k) => {
    const c = rows.find((r) => r.no === k.claim);
    if (!c) faults.push(`There is no claim ${k.claim} in this case`);
    else if (c.model === null)
      faults.push(`claim ${k.claim}: a person said it, so there is no page to open`);
    else if (c.mark === "unknown")
      faults.push(`claim ${k.claim}: it is marked unknown, so there is nothing to check`);
    // A guess is checked against the claims it names, and those are always there to read. No page is opened for it.
    else if (c.mark === "guess" && !c.rests)
      faults.push(
        `claim ${k.claim}: it is a guess that names no claim it rests on, so nothing can check it`,
      );
    else if (c.mark === "guess" && k.verdict === "cannot_open")
      faults.push(
        `claim ${k.claim}: it is a guess and has no page to open: it holds or it does not`,
      );
    else if (c.model === file.by.model || c.who === `agent:${file.by.agent}`)
      faults.push(
        `claim ${k.claim}: the same model or agent wrote it, and nobody checks their own work`,
      );
    else return [{ ...k, id: c.id, question: c.question }];
    return [];
  });
  if (faults.length > 0) refuse(...faults);
  await handedIn(tx, version, h, "checks", today);
  const all = found.some((k) => k.fact_grade === 1 || k.same_text_as)
    ? await gradedOf(
        tx,
        caseId,
        new Set(found.filter((k) => k.verdict === "holds").map((k) => k.claim)),
      )
    : [];
  for (const k of found) {
    const mine = all.find((c) => c.no === k.claim);
    const given = { fact: k.fact_grade ?? null, same: k.same_text_as ?? [] };
    const isGraded = k.verdict === "holds";
    const { fact, same } = mine && isGraded ? settled(mine, given, all) : given;
    await tx.query(
      `insert into case_claim_check (customer_id, case_id, claim_id, verdict, saw, model, run_id, source_grade, fact_grade, same_text_as)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::int[])`,
      [
        ...[tx.customerId, caseId, k.id, k.verdict, k.saw, file.by.model, runId],
        ...[isGraded ? (k.source_grade ?? null) : null, isGraded ? fact : null],
        same.length > 0 ? same : null,
      ],
    );
  }
  // The sentence the case against rests on fell: its yes to the team's rule goes with it.
  const rule = againstRule(version.file);
  const line = version.file.team.front?.brief?.against;
  const fell = found.some(
    (k) => k.verdict === "does_not_hold" && k.question === `${READING}${line}`,
  );
  if (rule && fell) await withdrawAgainst(tx, caseId, rule);
  return rescore(tx, { caseId, version, today, runId }, mode, null);
}

export type PersonsAnswer = {
  caseId: string;
  /** A signal with a question to the customer, or an active stop rule. */
  key: string;
  answer: Said["said"];
  /** Their own words. Without it, the words of the file for that answer. */
  text?: string | undefined;
  /** An answer we made up to try the way. It is shown as one wherever it is used. */
  test?: boolean;
  who: string;
};

export async function answer(tx: CustomerTx, a: PersonsAnswer, today: string): Promise<After> {
  const { version, mode } = await held(tx, a.caseId);
  const now = await stands(tx, a.caseId);
  if (now.kind === "closed") refuse("This case is closed. Open it again first: pnpm case:move");
  const { kind, words } = whatTheySaid(version.file, mode, a);
  const no = (await lastClaim(tx, a.caseId)) + 1;
  const claim: NewClaim = {
    question: a.key,
    mark: "sourced",
    text: a.text ?? words ?? refuse(`"${a.answer}" needs their own words: --text`),
    value: a.answer,
    test: a.test ?? false,
  };
  const id = await addClaim(tx, { caseId: a.caseId, version }, no, claim, null);
  await addAnswers(tx, a.caseId, [{ kind, key: a.key, said: a.answer, claims: [id], why: null }]);
  return rescore(tx, { caseId: a.caseId, version, today }, mode, null);
}

/** Whether this can be asked and answered so, and the file's words for the answer. */
function whatTheySaid(
  { team }: VersionFile,
  mode: string,
  { key, answer: said }: PersonsAnswer,
): { kind: Said["kind"]; words: string | undefined } {
  const signal = team.score.flatMap((p) => p.signals).find((s) => s.key === key);
  if (signal) {
    if (!signal.customer_question)
      refuse(`"${key}" has no question to the customer in the team's file`);
    if (said === "yes" || said === "no")
      refuse(`"${key}" is answered with full, half, none or unknown`);
    if (said === "half" && !signal.half) refuse(`"${key}" has no half`);
    if (said === "half" && signal.half?.agent_only)
      refuse(`The half of "${key}" is what an agent says that couldn't look. Answer full or none`);
    const words = { full: signal.full, half: signal.half, none: signal.none, unknown: undefined };
    return { kind: "signal", words: words[said as keyof typeof words]?.when };
  }
  const rule = team.stop_rules.find((r) => r.key === key && r.active && r.modes[mode]);
  if (!rule) return refuse(`The team has no signal or active stop rule "${key}" for this case`);
  if (said !== "yes" && said !== "no" && said !== "unknown")
    refuse(`"${key}" is a stop rule, answered with yes, no or unknown`);
  return { kind: "rule", words: said === "yes" ? rule.stops_when : undefined };
}

// ---------- the score ----------
/** Every answer is kept as it was handed in. Which of them counts is the score's to say. */
/** Every sourced claim of the case with the words of its page, to see which of them are one text (grades.ts). */
async function gradedOf(
  tx: CustomerTx,
  caseId: string,
  holdNow: ReadonlySet<number>,
): Promise<Graded[]> {
  const rows = await tx.query<
    Omit<Graded, "host" | "holds"> & { address: string | null; verdict: string | null }
  >(
    `select c.no, c.question, c.event, c.happened_on::text as "happenedOn", c.source_address as address,
            coalesce((select left(p.text, 200000) from case_page p where p.case_id = c.case_id and p.address = split_part(c.source_address, '#', 1)
                                                            and p.text is not null order by p.at desc limit 1), '') as text,
            (select k.verdict from case_claim_check k where k.claim_id = c.id order by k.at desc, k.id limit 1) as verdict,
            array(select x.no from case_claim_tie t join case_claim x on x.id = t.to_claim where t.from_claim = c.id and t.kind = 'confirms') as confirms
       from case_claim c where c.case_id = $1 and c.mark = 'sourced' and not c.absent and c.erased_at is null order by c.no`,
    [caseId],
  );
  return rows.map(({ address, verdict, ...c }) => ({
    ...{ ...c, host: hostOf(address), holds: verdict === "holds" || holdNow.has(c.no) },
  }));
}

export async function addAnswers(
  tx: CustomerTx,
  caseId: string,
  said: readonly Said[],
): Promise<void> {
  for (const s of said)
    await tx.query(
      `insert into case_answer (customer_id, case_id, no, kind, key, said, claims, why)
       values ($1, $2, (select coalesce(max(no), 0) + 1 from case_answer where case_id = $2), $3, $4, $5, $6, $7)`,
      [tx.customerId, caseId, s.kind, s.key, s.said, s.claims, s.why],
    );
}

/** Scores the case again, saves it, and moves the case where the score leads. */
export async function rescore(
  tx: CustomerTx,
  at: At,
  mode: string,
  /** The stage of the work handed in. A check or an answer goes on in the stage of the score before it. */
  stage: "card" | "file" | null,
): Promise<After> {
  const before = await stands(tx, at.caseId);
  const from = stage ?? before.score?.stage ?? "card";
  const scored = score(await toScore(tx, at, mode));
  const scoreId = await saveScore(tx, at, scored, (before.score?.n ?? 0) + 1, from);
  return follow(tx, at, mode, { scored, scoreId, stage: from, newWork: stage !== null });
}

async function saveScore(
  tx: CustomerTx,
  { caseId, version, today, runId }: At,
  scored: Scored,
  n: number,
  stage: "card" | "file",
): Promise<string> {
  await tx.as("rule:score");
  const rows = await tx.query<{ id: string }>(
    `insert into case_score (customer_id, case_id, n, version_id, stage, scored_on, proven, possible, line, outcome, asks, test, run_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id::text`,
    [
      tx.customerId,
      caseId,
      n,
      version.id,
      stage,
      today,
      scored.proven,
      scored.possible,
      scored.line,
      scored.outcome,
      scored.asks,
      scored.test,
      runId ?? null,
    ],
  );
  const scoreId = rows[0]?.id ?? refuse("The score was not written");
  for (const l of scored.answers) {
    await tx.query(
      `insert into case_score_answer (customer_id, case_id, score_id, kind, key, part, said, answer, held_back, proven, possible, why)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        tx.customerId,
        caseId,
        scoreId,
        l.kind,
        l.key,
        l.part,
        l.said,
        l.answer,
        l.heldBack,
        l.proven,
        l.possible,
        l.why,
      ],
    );
    await tx.query(
      `insert into case_score_claim (customer_id, case_id, score_id, kind, key, claim_id)
       select $1, $2, $3, $4, $5, unnest($6::uuid[])`,
      [tx.customerId, caseId, scoreId, l.kind, l.key, l.claims],
    );
  }

  return scoreId;
}

/** Moves the case where a saved score leads. */
async function follow(
  tx: CustomerTx,
  at: At,
  mode: string,
  by: { scored: Scored; scoreId: string; stage: "card" | "file"; newWork: boolean },
): Promise<After> {
  const { caseId, version } = at;
  const { scored, scoreId, stage, newWork } = by;
  const now = await stands(tx, caseId);
  const next = nextState({
    ...{ team: version.file.team, mode, stage, scored, newWork },
    now: { state: now.state, because: now.because, ...(await ledTo(tx, caseId)) },
    unchecked: (now.score?.claims ?? 0) - (now.score?.checked ?? 0),
    atWork: await hasOpenRun(tx, caseId),
  });
  if ("stays" in next) return { ...now, stays: next.stays };
  await tx.as("rule:flow");
  await enter(tx, at, { ...next.move, scoreId });
  return stands(tx, caseId);
}

/**
 * The end of a run whose work is done. Until now it held the case where it was, so here the last score moves it. The day
 * may have changed since, and with it what is fresh: then it is scored again. False: no longer this runner's.
 */
export async function finishRun(tx: CustomerTx, run: TakenRun, today: string): Promise<boolean> {
  const { version, mode, runId } = await held(tx, run.caseId, run);
  if (!(await endRun(tx, run, { state: "done" }))) return false;
  const last = (await stands(tx, run.caseId)).score;
  if (last?.stage !== "file") return true;
  const at = { caseId: run.caseId, version, today, runId };
  const scored = score(await toScore(tx, at, mode));
  const same = (["proven", "possible", "line", "outcome", "asks"] as const).every(
    (k) => scored[k] === last[k],
  );
  const scoreId = same
    ? await lastScore(tx, run.caseId)
    : await saveScore(tx, at, scored, last.n + 1, "file");
  await follow(tx, at, mode, { scored, scoreId, stage: "file", newWork: true });
  return true;
}
const lastScore = async (tx: CustomerTx, caseId: string) =>
  (
    await tx.query<{ id: string }>(
      "select id::text from case_score where case_id = $1 order by n desc limit 1",
      [caseId],
    )
  )[0]?.id ?? refuse("The case has no score");

/** What led to the state the case is in: the question of that score to the customer, and the rule that stopped it. */
export async function ledTo(tx: CustomerTx, caseId: string): Promise<Pick<Now, "asks" | "stop">> {
  const rows = await tx.query<{ asks: string | null; rule: string | null; claim: string | null }>(
    `select z.asks, s.stop_rule as rule, s.claim_id::text as claim
       from case_state s left join case_score z on z.id = s.score_id where s.case_id = $1 and s.until is null`,
    [caseId],
  );
  const { asks = null, rule = null, claim = null } = rows[0] ?? {};
  return { asks, stop: rule === null ? null : { rule, claim } };
}

async function brandOf(tx: CustomerTx, caseId: string): Promise<Brand> {
  const rows = await tx.query<Brand>(
    "select name || other_names as names, address from customer_case where id = $1",
    [caseId],
  );
  return rows[0] ?? refuse(`There is no such case: ${caseId}`);
}

/** Which claims of a case count today: see src/customer/current.ts. */
export async function claimPlaces(tx: CustomerTx, caseId: string): Promise<Map<string, Place>> {
  const claims = await tx.query<Parameters<typeof placesOf>[0][number]>(
    `select c.id::text, c.question, to_json(c.at) #>> '{}' as at, c.mark, c.who, c.value, c.run_id::text as run,
            (select k.verdict from case_claim_check k where k.claim_id = c.id order by k.at desc, k.id limit 1) as verdict
       from case_claim c where c.case_id = $1 order by c.no`,
    [caseId],
  );
  const ties = await tx.query<{ from_claim: string; to_claim: string; kind: string }>(
    "select from_claim::text, to_claim::text, kind from case_claim_tie where case_id = $1",
    [caseId],
  );
  const handed = await tx.query<{ at: string }>(
    "select to_json(at) #>> '{}' as at from customer_log where case_id = $1 and act = 'handed_in' order by seq",
    [caseId],
  );
  return placesOf(
    claims,
    ties,
    handed.map((l) => l.at),
  );
}

async function facts(tx: CustomerTx, caseId: string): Promise<ClaimFact[]> {
  const claims = await tx.query<Omit<ClaimFact, "place">>(
    `select c.id::text, c.question, c.mark, c.event, c.happened_on::text as "happenedOn", c.who, c.test, c.value,
            to_char(coalesce(c.read_at, c.at) at time zone u.time_zone, 'YYYY-MM-DD') as "readOn", c.erased_at is not null as erased,
            array(select t.to_claim::text from case_claim_tie t where t.from_claim = c.id and t.kind = 'corrects') as corrects,
            k.verdict, case when k.source_grade is null and k.fact_grade is null then null
                            else json_build_object('source', k.source_grade, 'fact', k.fact_grade) end as grades
       from case_claim c join customer u on u.id = c.customer_id
       left join lateral (select verdict, source_grade, fact_grade from case_claim_check k where k.claim_id = c.id order by k.at desc, k.id limit 1) k on true
      where c.case_id = $1 order by c.no`,
    [caseId],
  );
  const places = await claimPlaces(tx, caseId);
  return claims.map((c) => ({ ...c, place: places.get(c.id) ?? "gone" }));
}

/** Every answer of the case, the oldest first. */
export function handedAnswers(tx: CustomerTx, caseId: string): Promise<Said[]> {
  return tx.query<Said>(
    "select kind, key, said, why, claims::text[] as claims from case_answer where case_id = $1 order by no",
    [caseId],
  );
}
