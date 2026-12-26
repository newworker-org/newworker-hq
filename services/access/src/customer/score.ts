// How the answers of a case become points, and what they lead to (docs/contracts/customer-files.md, "The score").
// Pure: no clock, no database, no name of any team. The same answers always give the same score.
//
// An agent answers a signal with full, half, none or unknown and names its claims. Code gives the points of the team's
// file and adds them up. An answer counts only when a claim behind it stands; otherwise it counts as unknown, and the
// line says why. Unknown proves nothing and stays possible, so a missing fact is never a "no".
//
// Where the team's file has a question to the customer, an agent's half says how far a stranger could see. The rest stays
// possible until a person answers.

import type { SCORE_ANSWERS, SCORE_HELD_BACK, SCORE_OUTCOMES } from "@hq/contracts";
import { isPerson, type Place } from "./current.js";
import type { Signal, StopRule, TeamFile, VersionFile } from "./forms.js";
import { type Grades, isWeak } from "./grades.js";
import { type Brand, type Found, findListed, saysOf } from "./listed.js";
import { speakOfOneEvent } from "./same-event.js";

type Answer = (typeof SCORE_ANSWERS)[number];
export type HeldBack = (typeof SCORE_HELD_BACK)[number];
export type Outcome = (typeof SCORE_OUTCOMES)[number];

/** What a score needs to know about a claim. Days are written 2026-12-25. */
export type ClaimFact = {
  id: string;
  question: string;
  mark: "sourced" | "guess" | "unknown";
  event: string | null;
  happenedOn: string | null;
  /** The day the page was read, or the day a person said it. */
  readOn: string;
  /** Who wrote it: "agent:…", "theirs:…", "ours:…". */
  who: string;
  test: boolean;
  erased: boolean;
  /** The bare answer to a question about a name or a number. */
  value: string | null;
  /** The newest check, if there is one. */
  verdict: "holds" | "does_not_hold" | "cannot_open" | null;
  /** What the checker thinks of its source and of the thing itself. Left out: nobody graded it (grades.ts). */
  grades?: Grades | null;
  /** Whether a later claim took its place (current.ts). */
  place: Place;
  /** The claims it was handed in to put right. */
  corrects?: readonly string[];
};

/** One answer as it was handed in: to a signal, or to a stop rule. */
export type Said = {
  kind: "signal" | "rule";
  key: string;
  said: Answer;
  claims: string[];
  why: string | null;
};

export type ScoreLine = Said & {
  part: string | null;
  /** What counted: what was said, or "unknown" with the reason. */
  answer: Answer;
  heldBack: HeldBack | null;
  proven: number;
  possible: number;
};

export type Scored = {
  answers: ScoreLine[];
  proven: number;
  possible: number;
  line: number;
  outcome: Outcome;
  /** The one signal or rule to ask the customer about. */
  asks: string | null;
  /** The rule that stopped it, and the claim it stands on. None when the customer's list says so. */
  stop: { rule: string; claim: string | null } | null;
  test: boolean;
};

const DAY_MS = 86_400_000;
/** Days from one day to another. Below zero when the second comes first. */
const daysFrom = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY_MS;

/**
 * Why no claim of these stands behind an answer, or the ones that do. One claim that fell, or whose place a later one
 * took or may take, takes the answer with it: the agent gave it on all of them. Only the yes to a stop rule stays while
 * one of its claims stands or is in doubt, because a case that should have stopped must not go on through the weakest of
 * its proofs, nor through a correction nobody has checked.
 */
function standing(
  said: Said,
  claims: readonly ClaimFact[],
  team: TeamFile,
  day: string,
  events: readonly string[] | null,
): { stand: ClaimFact[]; why: HeldBack | null } {
  const named = claims.filter((c) => said.claims.includes(c.id) && !c.erased);
  const no = (why: HeldBack) => ({ stand: [], why });
  const mine = named.filter(
    (c) => c.place === "stands" || (c.place === "in_doubt" && said.said === "yes"),
  );
  if (mine.length < named.length && (said.said !== "yes" || mine.length === 0))
    return no("replaced");
  const upright = mine.filter((c) => c.verdict !== "does_not_hold");
  const fell = upright.length < mine.length;
  if (fell && said.said !== "yes") return no("failed_check");
  const sourced = upright.filter((c) => c.mark === "sourced");
  if (fell && sourced.length === 0) return no("failed_check");
  if (sourced.length === 0) return no(mine.some((c) => c.mark === "guess") ? "guess" : "no_claim");
  const opened = sourced.filter((c) => c.verdict !== "cannot_open");
  if (opened.length === 0) return no("cannot_open");

  // What a person said stays until they say something else. A page gets old after its question's days.
  const young = opened.filter((c) => {
    const days = team.questions.find((q) => q.key === c.question)?.fresh_days ?? "always";
    return isPerson(c.who) || days === "always" || daysFrom(c.readOn, day) <= days;
  });
  if (young.length === 0) return no("too_old");
  if (events === null || young.some((c) => isPerson(c.who))) return firm(young, said);

  // A signal about something that happened: the event itself must be fresh, not only the page.
  const happened = young.filter((c) => c.event !== null && events.includes(c.event));
  if (happened.length === 0) return no("no_claim");
  // Days are written year first, so as text they stand in their order.
  const past = happened.filter((c) => c.happenedOn !== null && c.happenedOn <= day);
  if (past.length === 0) return no("not_yet");
  const fresh = past.filter((c) => {
    const days = team.events.find((e) => e.key === c.event)?.fresh_days ?? 0;
    return daysFrom(c.happenedOn ?? "", day) <= days;
  });
  return fresh.length > 0 ? firm(fresh, said) : no("too_old");
}

const isWeakHere = (c: ClaimFact) => !isPerson(c.who) && isWeak(c.grades);
/**
 * A point whose every ground is weak doesn't count: it stays possible. The yes to a stop rule stands all the same, and then
 * a person is asked before it ends anything (score, below).
 */
const firm = (stand: ClaimFact[], said: Said): { stand: ClaimFact[]; why: HeldBack | null } =>
  said.said !== "yes" && stand.every(isWeakHere)
    ? { stand: [], why: "weak_grade" }
    : { stand, why: null };

/**
 * Which of the answers handed in to one signal or rule counts, the oldest first. The newest, but:
 * - "I don't know" is no answer. It closes nobody's fact, whoever says it and whenever.
 * - What a person said is never replaced by an agent.
 * - An answer that fell in its check gives way to the one before it, when that one still stands.
 * - A proven yes to a stop rule stays until an agent's no holds in its check.
 * When none counts, the agent's newest word stands there, so an "unknown" keeps its own reason.
 */
function counts(
  all: readonly Said[],
  claims: readonly ClaimFact[],
  heldBack: (s: Said) => HeldBack | null,
): Said | undefined {
  const of = (s: Said) => claims.filter((c) => s.claims.includes(c.id));
  const byPerson = (s: Said) => of(s).some((c) => isPerson(c.who));
  const newest = all.filter((s) => s.said !== "unknown").toReversed();
  const told = newest.find(byPerson);
  if (told) return told;
  for (const s of newest) {
    if (heldBack(s) !== null) continue;
    if (s.said === "yes") return s;
    if (s.said === "no" && of(s).every((c) => c.verdict === "holds")) break;
  }
  const last = newest.find((s) => heldBack(s) !== "failed_check");
  if (last && heldBack(last) === null) return last;
  return all.findLast((s) => !byPerson(s)) ?? all.at(-1);
}

/** Who of the customer's list this case may be: by its own names and address, and by the names research found. */
function listed(
  rule: StopRule,
  list: Parameters<typeof findListed>[0],
  { brand, claims, version }: Pick<Asked, "brand" | "claims" | "version">,
): Found {
  const names = (mark: ClaimFact["mark"]) =>
    claims.flatMap((c) =>
      rule.names_from?.includes(c.question) &&
      c.mark === mark &&
      c.place !== "gone" &&
      !c.erased &&
      c.verdict !== "does_not_hold" &&
      c.value !== null
        ? [c.value]
        : [],
    );
  const by = version.team.same_case;
  const found = findListed(list, { ...brand, names: [...brand.names, ...names("sourced")] }, by);
  if (found) return found;
  // A guess is no name to stop on, but enough to ask.
  const guessed = findListed(list, { names: names("guess"), address: null });
  return guessed && { ...guessed, how: "similar" };
}

/**
 * What code says to a rule that is answered from one of the customer's lists. Null when a person's own yes or no about
 * this case counts instead: always, but for the name itself where the rule stops.
 */
export function answerFromList(
  rule: StopRule,
  input: Omit<Asked, "day">,
): { line: ScoreLine; found: Found } | null {
  if (rule.list === undefined) return null;
  const { team, profile } = input.version;
  const list = profile[rule.list];
  const found = listed(rule, list, input);
  const told = input.said
    .filter((s) => s.kind === "rule" && s.key === rule.key && s.said !== "unknown")
    .flatMap((s) => s.claims);
  const byPerson = input.claims.some((c) => told.includes(c.id) && isPerson(c.who));
  if (byPerson && !(found?.how === "same" && rule.modes[input.mode] === "stop")) return null;
  const answer = found === null ? "no" : found.how === "same" ? "yes" : "unknown";
  const looked = { list: rule.list, day: input.versionDay, language: team.language };
  const line: ScoreLine = {
    ...{ kind: "rule", key: rule.key, part: null, said: answer, answer, heldBack: null },
    ...{ claims: [], proven: 0, possible: 0 },
    why: saysOf({ ...looked, size: list.length, found }),
  };
  return { line, found };
}

type Asked = {
  version: VersionFile;
  /** The day of the version, and so of the lists in it. */
  versionDay: string;
  mode: string;
  /** What the case is called. Rules answered from a list look for it. */
  brand: Brand;
  /** The customer's own day. Freshness is counted from it. */
  day: string;
  claims: readonly ClaimFact[];
  /** Every answer that was handed in, the oldest first. */
  said: readonly Said[];
};

/**
 * What a person can still be asked about, with the points a full answer would add: the most first. A signal somebody has
 * answered already, if only with "I don't know", is not asked again.
 */
export function openQuestions(
  signals: readonly Signal[],
  lines: readonly Pick<ScoreLine, "kind" | "key" | "proven" | "possible">[],
  claims: readonly Pick<ClaimFact, "question" | "who">[],
): { signal: Signal; brings: number }[] {
  return signals
    .filter((s) => s.customer_question)
    .filter((s) => !claims.some((c) => c.question === s.key && isPerson(c.who)))
    .map((signal) => {
      const line = lines.find((l) => l.kind === "signal" && l.key === signal.key);
      return { signal, brings: line ? line.possible - line.proven : 0 };
    })
    .filter((q) => q.brings > 0)
    .toSorted((a, b) => b.brings - a.brings);
}

export function score(input: Asked): Scored {
  const { team } = input.version;
  const byId = new Map(input.claims.map((c) => [c.id, c]));
  const persons = (l: Said) => l.claims.some((id) => isPerson(byId.get(id)?.who ?? ""));
  const told = (s: Said) =>
    s.claims
      .flatMap((id) => byId.get(id) ?? [])
      .map((c) => ({ id: c.id, event: c.event, on: c.happenedOn }));
  const correctedBy = (id: string) => byId.get(id)?.corrects ?? [];
  const lineOf = (
    { kind, key, part }: Pick<ScoreLine, "kind" | "key" | "part">,
    events: string[] | null,
    points: (answer: Answer, said: Said) => Points,
    /** The answer that takes this one along, if one does. */
    fallen: Said | null = null,
  ) => {
    const heldOf = (s: Said): ReturnType<typeof standing> => {
      if (s.said === "unknown") return { stand: [], why: null };
      // "None" and "no" say that nothing fresh happened, so they can name no event.
      const isNo = /^no/.test(s.said);
      const held = standing(s, input.claims, team, input.day, isNo ? null : events);
      const falls = !isNo && fallen && speakOfOneEvent(told(s), told(fallen), correctedBy);
      return falls && held.why === null ? { stand: [], why: "fell_with" } : held;
    };
    const mine = input.said.filter((s) => s.kind === kind && s.key === key);
    const said = counts(mine, input.claims, (s) => heldOf(s).why) ?? {
      ...{ kind, key, said: "unknown" as const, claims: [], why: null },
    };
    const { stand, why: heldBack } = heldOf(said);
    const answer = heldBack ? "unknown" : said.said;
    const line: ScoreLine = { ...said, part, answer, heldBack, ...points(answer, said) };
    return { stand, said, line };
  };
  const answered = ({ part, signal }: { part: string; signal: Signal }, fallen?: Said | null) => ({
    signal,
    ...lineOf(
      { kind: "signal", key: signal.key, part },
      signal.events ?? null,
      (answer, said) => pointsOf(signal, answer, persons(said)),
      fallen,
    ),
  });
  const all = team.score.flatMap((p) => p.signals.map((signal) => ({ part: p.key, signal })));
  const first = new Map(
    all.filter((x) => !x.signal.falls_with).map((x) => [x.signal.key, answered(x)]),
  );
  /** What a "none" to this signal speaks of. A person was asked about the event the agent's answer named. */
  const none = (key: string | undefined): Said | null => {
    const by = first.get(key ?? "");
    if (by?.line.answer !== "none") return null;
    if (!persons(by.said)) return by.said;
    const before = input.said.slice(0, input.said.indexOf(by.said));
    const asked = (s: Said) =>
      s.kind === "signal" && s.key === key && told(s).some((c) => c.event !== null);
    return before.findLast(asked) ?? null;
  };
  const signals = all.map((x) => first.get(x.signal.key) ?? answered(x, none(x.signal.falls_with)));
  const rules = team.stop_rules
    .filter((r) => r.active && r.modes[input.mode] !== undefined)
    .map((rule) => {
      const own = answerFromList(rule, input);
      if (own) return { rule, similar: own.found?.how === "similar", stand: [], line: own.line };
      const none = () => ({ proven: 0, possible: 0 });
      return {
        ...{ rule, similar: false },
        ...lineOf({ kind: "rule", key: rule.key, part: null }, rule.events ?? null, none),
      };
    });

  const answers = [...signals, ...rules].map((x) => x.line);
  const proven = answers.reduce((n, a) => n + a.proven, 0);
  const possible = answers.reduce((n, a) => n + a.possible, 0);
  const { line } = team.limits;
  const done = (outcome: Outcome, asks: string | null = null, stop: Scored["stop"] = null) => ({
    answers,
    proven,
    possible,
    line,
    outcome,
    asks,
    stop,
    test: answers.some((a) => a.claims.some((id) => byId.get(id)?.test)),
  });

  // A stop rule comes first. Where the rule only asks, a person's yes stops the case and a person's no lets it go on.
  // One that only warns does neither, whoever says yes.
  const holds = rules.filter((r) => r.line.answer === "yes" && !onlyWarns(r.rule, input.mode));
  const stopped = holds.find(
    (r) =>
      // What stands on weak ground alone asks a person first. The customer's own list has no ground to be weak.
      (r.rule.modes[input.mode] === "stop" &&
        (r.stand.length === 0 || !r.stand.every(isWeakHere))) ||
      r.stand.some((c) => isPerson(c.who)),
  );
  if (stopped)
    return done("stopped", null, {
      rule: stopped.rule.key,
      claim: stopped.stand[0]?.id ?? null,
    });
  const doubt = holds[0] ?? rules.find((r) => r.similar);
  if (doubt) return done("one_answer", doubt.rule.key);
  if (proven >= line) return done("passed");

  // What only the customer can answer, and has not been asked in vain.
  const open = openQuestions(
    signals.map((s) => s.signal),
    answers,
    input.claims,
  );
  const [most] = open;
  const reach = proven + open.reduce((n, o) => n + o.brings, 0);
  return most && reach >= line ? done("one_answer", most.signal.key) : done("under_line");
}

/** A rule that stands on the page of a case and holds nothing back. */
export const onlyWarns = (rule: Pick<StopRule, "modes"> | undefined, mode: string) =>
  rule?.modes[mode] === "warn";

type Points = { proven: number; possible: number };

function pointsOf(signal: Signal, answer: Answer, byPerson: boolean): Points {
  const full = signal.full.points;
  const proven = answer === "full" ? full : answer === "half" ? (signal.half?.points ?? 0) : 0;
  const open =
    answer === "unknown" ||
    (answer === "half" && signal.customer_question !== undefined && !byPerson);
  return { proven, possible: open ? full : proven };
}
