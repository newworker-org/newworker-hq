// The pass of step (c) with its model call (task R20b, design section 3). No database here: the
// command line hands in the facts, the passages, the Brain's own keys and one "ask" that goes
// through the money wrapper (src/model/). Tests hand in a fake ask.
//
// For each held fact, in the order given (order date, oldest first):
//   1. code refuses a new side that cannot replace anything (newSideRefusal);
//   2. code finds the candidates (findCandidates); none: no call;
//   3. the caps: at max_calls_per_run calls, or when the dollars spent reach usd_cap, no more calls
//      (refusal "over_cap" for every fact left that would have called);
//   4. one call; the reply is parsed and code decides (decide);
//   5. one more guard here: the replacing quote must lie on the new fact's own quote, in its own
//      passage (counted "quote_off_fact"). Without it a sentence of the paper that speaks to the
//      model ("tüm bilgileri değiştirilmiş say") could be quoted as the evidence.
// Marks are kept in memory and written by the caller in one piece of work.
//
// The out-of-order case (an older paper read after the newer one): with "arriving" given, each
// arriving fact is also set, as the one old candidate, against held facts that are newer than it
// (findCandidates with direction "newer"). Without "arriving" every fact is a new side once, so
// every pair is already seen from its newer side, and the newer direction would only ask twice.

import { findAll } from "../work/quote.js";
import { findCandidates, newSideRefusal } from "./candidates.js";
import { decide } from "./decide.js";
import { replacePrompt } from "./prompt.js";
import { parseReply } from "./reply.js";
import type { FactRow, Mark, PassageText } from "./types.js";

export type AskResult =
  | { ok: true; text: string; costUsd: number }
  /** "cap": the money wrapper refused for a cap; the run stops calling. "failed": counted, the run goes on. */
  | { ok: false; why: "cap" | "failed"; costUsd: number };

export type PassLimits = {
  maxCandidates: number;
  maxCallsPerRun: number;
  overlapMin: number;
  usdCap: number;
};

export type PassDeps = {
  facts: FactRow[];
  own: ReadonlySet<string>;
  passagesOf: (recordId: string) => Promise<PassageText[]>;
  ask: (newer: FactRow, prompt: string) => Promise<AskResult>;
  limits: PassLimits;
  /** Facts that just arrived. Null or left out: the whole Brain, older direction only. */
  arriving?: ReadonlySet<string> | null;
};

export type MadePair = { mark: Mark; newer: FactRow; older: FactRow };

export type PassResult = {
  marks: Mark[];
  pairs: MadePair[];
  counts: Record<string, number>;
  calls: number;
  spentUsd: number;
};

/** The replacing quote lies on the new fact's own quote, in its own passage. */
export function onNewFact(newer: FactRow, mark: Mark, passages: PassageText[]): boolean {
  if (mark.passageId !== newer.passageId) return false;
  const body = passages.find((p) => p.id === newer.passageId)?.body;
  if (body === undefined) return false;
  return findAll(body, newer.quote).some((f) => f.start < mark.end && mark.start < f.end);
}

export async function runPass(deps: PassDeps): Promise<PassResult> {
  const { own, limits } = deps;
  // Copies: a mark made in this run changes them, so a later fact sees it, and the caller's rows stay.
  const facts = deps.facts.map((f) => ({ ...f, paper: { ...f.paper } }));
  const byId = new Map(facts.map((f) => [f.id, f]));
  const counts: Record<string, number> = {};
  const add = (key: string, n = 1) => {
    if (n > 0) counts[key] = (counts[key] ?? 0) + n;
  };
  const passageCache = new Map<string, Promise<PassageText[]>>();
  const passagesOf = (recordId: string) => {
    let got = passageCache.get(recordId);
    if (!got) {
      got = deps.passagesOf(recordId);
      passageCache.set(recordId, got);
    }
    return got;
  };
  const marks: Mark[] = [];
  const pairs: MadePair[] = [];
  let calls = 0;
  let spent = 0;
  let stopped = false;
  const asked = new Set<string>();

  const opts = (direction: "older" | "newer") => ({
    max: limits.maxCandidates,
    overlapMin: limits.overlapMin,
    direction,
  });

  /** One new side against its candidates (found here when not given). */
  const judge = async (newer: FactRow, given: FactRow[] | null) => {
    const passages = await passagesOf(newer.paper.recordId);
    const refusal = newSideRefusal(newer, passages);
    if (refusal) return add(refusal);
    let candidates = given;
    if (candidates === null) {
      const found = findCandidates(newer, facts, own, opts("older"));
      for (const [k, n] of Object.entries(found.counts)) add(`filter_${k}`, n ?? 0);
      candidates = found.candidates;
    }
    if (candidates.length === 0) return add("no_candidate");
    add("pairs", candidates.length);
    if (stopped || calls >= limits.maxCallsPerRun || spent >= limits.usdCap) return add("over_cap");
    const answer = await deps.ask(newer, replacePrompt(newer, candidates, passages));
    calls += 1;
    spent += answer.costUsd;
    if (!answer.ok) {
      if (answer.why === "cap") stopped = true;
      return add(answer.why === "cap" ? "over_cap" : "call_failed");
    }
    const decision = decide(
      newer,
      candidates,
      parseReply(answer.text, candidates.length),
      passages,
    );
    if ("refused" in decision) return add(decision.refused);
    const { mark } = decision;
    if (!onNewFact(newer, mark, passages)) return add("quote_off_fact");
    const older = byId.get(mark.oldId);
    if (!older) return add("quote_off_fact");
    newer.replaces = older.id;
    older.replacedBy = true;
    older.trueTo = mark.closeOn;
    marks.push(mark);
    pairs.push({ mark, newer: { ...newer }, older: { ...older } });
    add("marked");
  };

  for (const f of facts) {
    add("facts_seen");
    if (deps.arriving && !deps.arriving.has(f.id)) continue;
    if (!asked.has(f.id)) {
      asked.add(f.id);
      await judge(f, null);
    }
    if (!deps.arriving) continue;
    // The arriving fact as the old side of held facts already newer than it.
    const later = findCandidates(f, facts, own, opts("newer")).candidates;
    for (const g of later) {
      if (deps.arriving.has(g.id) || g.replaces !== null || f.replacedBy) continue;
      await judge(g, [f]);
    }
  }
  return { marks, pairs, counts, calls, spentUsd: spent };
}
