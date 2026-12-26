// What a run of a customer's team does next. Nothing is remembered: it is worked out each time from the case and from the
// steps the database keeps. So a run that was stopped goes on where it stood, whoever takes it. Pure.
//
//   door     code looks the brand up in the customer's lists. A client's rival costs nothing
//   quick    the researcher's quick look. It decides whether the work goes on
//   gather   the finished file, in the same talk
//   check    somebody else opens the pages again, a few claims at a time, each time in an empty talk
//   repair   what fell goes back to the researcher, once, in their own talk. "recheck" looks at what they hand in
//   sceptic  somebody argues against, from the claims that stand. "ideas" are what the customer could do here, and "attack" is
//            somebody else who tries to bring them down. A team without these agents skips them
//   write    what the claims that stand mean for the customer. A last "recheck" holds those lines against them
//   file     the end: the last score moves the case
//
// Between two of them may stand a gate of the team's file (gateDue): code measures it, and the run goes on, does a part once
// more, rests, stops, or waits for a person.

import { isPerson } from "../customer/current.js";
import type { GateForm } from "../customer/forms.js";
import { isReading, whyNot } from "../customer/reading.js";
import { isWanted } from "../customer/views.js";
import { gatesOf, STAGE } from "../customer/work/gates.js";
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
  ...{ sceptic: "case_counter", ideas: "case_ideas", attack: "case_attack" },
};
/** Who of the team does a part. */
export const agentOf = (c: Pick<RunCase, "version">, part: RunPart) =>
  c.version.team.agents.find((a) => a.job === JOBS[part]);

/** What a team does beside its findings: a part needs its agent, a place on the page, and an output that is wanted. */
function viewsOf(c: RunCase): RunPart[] {
  const { team } = c.version;
  const hasLine = team.front?.brief?.against !== undefined;
  const isWorth = c.outcome !== "under_line" && c.outcome !== "stopped";
  const hasIdeas = agentOf(c, "ideas") && agentOf(c, "attack") && isWanted(team, "ideas");
  return [
    ...(agentOf(c, "sceptic") && hasLine ? (["sceptic"] as const) : []),
    // Under the line there is nothing to propose, so nothing is paid for it.
    ...(hasIdeas && isWorth ? (["ideas", "attack"] as const) : []),
  ];
}

const saidIn = (s: StepSaid) => (s.message ?? {}) as Said;
/** A view that could not be had is behind the run too: its step says "skipped". */
const isDone = (s: StepSaid) => s.state !== "failed" && saidIn(s).done === true;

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
  // A gate sent a part back, once. Its order stands behind the note of the gate when it has begun.
  const back = steps.findLast((s) => saidIn(s).gateSaid === "repair");
  const again = back && saidIn(back).again;
  if (back && again && !steps.some((s) => s.n > back.n && s.kind === "order" && s.part === again)) {
    const last = Math.max(RESEARCH, ...steps.map((s) => s.talk ?? 0));
    return { do: "talk", part: again, talk: again === "gather" ? RESEARCH : last + 1 };
  }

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
  for (const part of viewsOf(c)) {
    if (did(part) || did("write")) continue;
    if (part === "attack" && !steps.some((s) => s.part === "ideas" && saidIn(s).took)) continue;
    return { do: "talk", part, talk: nextTalk };
  }
  if (!did("write") && agentOf(c, "write") && isWanted(c.version.team, "write"))
    return { do: "talk", part: "write", talk: nextTalk };
  const lines = writersLines(c, asked);
  if (lines.length > 0) return { do: "talk", part: "recheck", talk: nextTalk, about: lines };
  return { do: "finish" };
}

// ---------- the gates of the team ----------
/** What stands before each gate, by the stage it is behind: the part that must have been done in this run. */
const BEHIND: Record<string, RunPart> = {
  ...{ [STAGE.quick]: "quick", [STAGE.gather]: "gather" },
  ...{ [STAGE.check]: "check", [STAGE.score]: "write" },
};
/** The gate of the score is the flow's (src/customer/flow.ts), and the money is watched at every call. */
const ELSEWHERE = new Set<string>(["scope", "score", "spend"]);

/** How far the next step is: a gate behind an earlier stage has to be passed before it. */
function stagesBehind(todo: Todo, isWritten: boolean): readonly string[] {
  const all = [STAGE.quick, STAGE.gather, STAGE.check, STAGE.score];
  if (todo.do === "finish") return all;
  if (todo.do === "end")
    return todo.end.state === "stopped" && todo.end.reason === "below_line" && !todo.end.detail
      ? all.slice(0, 1)
      : [];
  if (todo.do === "door" || todo.part === "quick") return [];
  if (todo.part === "gather") return all.slice(0, 1);
  if (["sceptic", "ideas", "attack", "write"].includes(todo.part) || isWritten)
    return all.slice(0, 3);
  return all.slice(0, 2);
}

/**
 * The gate a run stands at before its next step, or null. Only the gates of the team's own file stop a run: a team without
 * any works as its flow says. "again": the part that may be done once more for it. A gate is measured once, and again
 * after a repair. One that a person let through is behind the run.
 */
export function gateDue(
  goal: "card" | "file",
  c: Pick<RunCase, "version" | "passed">,
  steps: readonly StepSaid[],
  todo: Todo,
): { gate: GateForm; again: "gather" | "write" | null } | null {
  const { team } = c.version;
  if (!team.gates || goal === "card") return null;
  const isOpen = (s: StepSaid) =>
    s.kind === "order" && !steps.some((x) => x.n > s.n && x.part === s.part && isDone(x));
  if (steps.some(isOpen)) return null;
  const did = (part: RunPart | undefined) => steps.some((s) => s.part === part && isDone(s));
  const settled = new Set([
    ...(c.passed ?? []),
    ...steps.flatMap((s) => (saidIn(s).gateSaid === "passed" ? (saidIn(s).gate ?? []) : [])),
  ]);
  const isRepair = todo.do === "talk" && todo.part === "repair";
  const behind = stagesBehind(todo, did("write"));
  for (const gate of gatesOf(team)) {
    if (gate.locked || ELSEWHERE.has(gate.key) || settled.has(gate.key)) continue;
    // What the checker threw out goes back to the researcher first. A gate that does not ask for that is read before it.
    const early = isRepair && gate.after === STAGE.check && gate.on_fail !== "repair";
    // Where nothing was found there was nothing to check. The gate behind the check stands there all the same.
    const wasThere =
      did(BEHIND[gate.after]) || (gate.after === STAGE.check && !isRepair && did("gather"));
    if ((!early && !behind.includes(gate.after)) || !wasThere) continue;
    const part = { [STAGE.gather]: "gather", [STAGE.score]: "write" }[gate.after] ?? null;
    const isDoneTwice = steps.some(
      (s) => saidIn(s).gate === gate.key && saidIn(s).gateSaid === "repair",
    );
    return { gate, again: isDoneTwice ? null : (part as "gather" | "write" | null) };
  }
  return null;
}

/** What a gate does with what was measured. A repair that was done, or that there is none for, becomes a question. */
export function gateSays(
  gate: Pick<GateForm, "on_pass" | "on_fail">,
  holds: boolean,
  again: string | null,
): "passed" | "ask" | "repair" | "stop" | "rest" {
  if (holds) return gate.on_pass === "ask" ? "ask" : "passed";
  if (gate.on_fail !== "repair") return gate.on_fail;
  return again === null ? "ask" : "repair";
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
  const views = new Set(c.version.team.stop_rules.filter((r) => r.view).map((r) => r.key));
  const given = answersNow(c).filter((a) => a.said !== "unknown" && !views.has(a.key));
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
