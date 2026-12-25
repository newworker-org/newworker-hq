// What a run of a customer's team does next. Nothing is remembered: it is worked out each time from the case and from the
// steps the database keeps. So a run that was stopped goes on where it stood, whoever takes it. Pure.
//
//   door     code looks the brand up in the customer's lists. A client's rival costs nothing
//   quick    the researcher's quick look. It decides whether the work goes on
//   gather   the finished file, in the same talk
//   check    somebody else opens the pages again, a few claims at a time, each time in an empty talk
//   repair   what fell goes back to the researcher, once, in their own talk. "recheck" looks at what they hand in
//   write    what the claims that stand mean for the customer. A last "recheck" holds those lines against them
//   file     the end: the last score moves the case

import { isPerson } from "../customer/current.js";
import { isReading, whyNot } from "../customer/reading.js";
import type { RunCase, RunClaim, RunEnd, RunPart, StepSaid } from "../data/customer/index.js";
import type { Said } from "./talk.js";

export type Todo =
  | { do: "door" }
  /** "about": the numbers of the claims to check. */
  | { do: "talk"; part: RunPart; talk: number; about?: number[] }
  | { do: "end"; end: RunEnd }
  | { do: "finish" };

/** The researcher has one talk in a run, and it is the first. */
export const RESEARCH = 1;

const JOBS: Partial<Record<RunPart, string>> = {
  ...{ quick: "case_research", gather: "case_research", repair: "case_research" },
  ...{ check: "case_check", recheck: "case_check", write: "case_write" },
};
/** Who of the team does a part. */
export const agentOf = (c: Pick<RunCase, "version">, part: RunPart) =>
  c.version.team.agents.find((a) => a.job === JOBS[part]);

const saidIn = (s: StepSaid) => (s.message ?? {}) as Said;
const isDone = (s: StepSaid) => s.state === "ok" && saidIn(s).done === true;

export function whatNext(
  goal: "card" | "file",
  c: RunCase,
  steps: readonly StepSaid[],
  /** How many claims one talk checks. */
  most: number,
): Todo {
  const did = (part: RunPart) => steps.some((s) => s.part === part && isDone(s));
  const order = steps.findLast((s) => s.kind === "order");
  if (order && !steps.some((s) => s.n > order.n && s.part === order.part && isDone(s))) {
    const { about } = saidIn(order);
    const talk = { do: "talk" as const, part: order.part, talk: order.talk ?? RESEARCH };
    return about ? { ...talk, about } : talk;
  }
  if (!did("door")) return { do: "door" };

  const isInWork = c.kind === "working";
  if (!did("quick") && (goal === "card" || !(isInWork || did("gather"))))
    return { do: "talk", part: "quick", talk: RESEARCH };
  if (goal === "card") return { do: "finish" };
  if (!did("gather")) {
    if (!isInWork) return { do: "end", end: whyNoFurther(c) };
    return { do: "talk", part: "gather", talk: RESEARCH };
  }

  const nextTalk = Math.max(RESEARCH, ...steps.map((s) => s.talk ?? 0)) + 1;
  const asked = new Set(steps.flatMap((s) => saidIn(s).about ?? []));
  const about = toCheck(c, asked, most);
  if (about.length > 0)
    return { do: "talk", part: did("repair") ? "recheck" : "check", talk: nextTalk, about };
  if (!did("repair") && toRepair(c).claims.length > 0)
    return { do: "talk", part: "repair", talk: RESEARCH };
  if (!did("write") && agentOf(c, "write")) return { do: "talk", part: "write", talk: nextTalk };
  const lines = writersLines(c, asked);
  if (lines.length > 0) return { do: "talk", part: "recheck", talk: nextTalk, about: lines };
  return { do: "finish" };
}

/** The quick look led somewhere else than to work: under the line, or to a question only the customer can answer. */
function whyNoFurther(c: RunCase): RunEnd {
  const stopped = { state: "stopped" as const };
  if (c.asks === null) return { ...stopped, reason: "below_line" };
  if (c.version.team.stop_rules.some((r) => r.key === c.asks))
    return { ...stopped, reason: "rule", detail: c.asks };
  return { ...stopped, reason: "below_line", detail: "one_answer" };
}

/** What an agent handed in as a claim about the brand, and what still counts of it. */
const counts = (k: RunClaim) =>
  !isPerson(k.who) && !k.erased && k.place === "stands" && !isReading(k.question);

/**
 * The next claims for the checker. Those of one page go together, so it is opened once. A conclusion opens no page and
 * waits for the claims it rests on. The checker may leave one out, and then nobody is asked again: it gives no point.
 */
function toCheck(c: RunCase, asked: ReadonlySet<number>, most: number): number[] {
  const open = c.claims.filter((k) => counts(k) && k.verdict === null);
  const facts = open.filter((k) => k.mark === "sourced");
  if (facts.length === 0)
    return open
      .filter((k) => k.mark === "guess" && k.restsOn.length > 0 && k.grounded && !asked.has(k.no))
      .map((k) => k.no)
      .slice(0, most);
  const pages = new Map<string, number[]>();
  for (const k of facts) {
    // Without the page of a file: the file is one address.
    const page = (k.address ?? k.lookedAt?.[0]?.address ?? "").replace(/#.*$/, "");
    pages.set(page, [...(pages.get(page) ?? []), k.no]);
  }
  const batch: number[] = [];
  for (const mine of pages.values())
    if (batch.length === 0 || batch.length + mine.length <= most) batch.push(...mine);
  return batch.slice(0, most).toSorted((a, b) => a - b);
}

/**
 * What this run's writer wrote, for the checker. The page shows a line only when it holds (src/customer/page.ts). One that
 * falls is left out: nobody writes it again.
 */
const writersLines = (c: RunCase, asked: ReadonlySet<number>) =>
  c.claims
    .filter((k) => k.mine && isReading(k.question) && !k.erased && k.grounded)
    .filter((k) => k.verdict === null && !asked.has(k.no))
    .map((k) => k.no);

/** The last answer to each signal and each rule. */
export const answersNow = (c: Pick<RunCase, "answers">) => [
  ...new Map(c.answers.map((a) => [`${a.kind} ${a.key}`, a])).values(),
];

export type ToRepair = {
  claims: RunClaim[];
  /** The answers that stand on one of them. */
  answers: RunCase["answers"];
  /** Their questions, where nothing else answers one. */
  questions: string[];
};
/**
 * What goes back to the researcher: a claim that fell, a conclusion that lost its ground, and a page the checker couldn't
 * open when an answer stands on it.
 */
export function toRepair(c: RunCase): ToRepair {
  const given = answersNow(c).filter((a) => a.said !== "unknown");
  const behind = new Set(given.flatMap((a) => a.claims));
  const claims = c.claims.filter(
    (k) =>
      counts(k) &&
      (k.verdict === "does_not_hold" ||
        (k.verdict === "cannot_open" && behind.has(k.no)) ||
        (k.mark === "guess" && !k.grounded)),
  );
  const fallen = new Set(claims.map((k) => k.no));
  const held = new Set(c.claims.filter((k) => whyNot(k) === null).map((k) => k.question));
  return {
    claims,
    answers: given.filter((a) => a.claims.some((no) => fallen.has(no))),
    questions: [...new Set(claims.map((k) => k.question))].filter((q) => !held.has(q)),
  };
}
