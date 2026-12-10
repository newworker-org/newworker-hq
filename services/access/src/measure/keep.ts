// The keep rule of the measuring page (page 2, section 6; plan decisions line 536 wired in). Pure.
// Old and new answer the same questions. Code counts which went from wrong to right (wins) and
// from right to wrong (losses). The change stays when wins beat losses by more than chance (a sign
// test), no made-up answer is new, and no leak. A question that went from right to wrong is listed
// by its id and needs a person's yes. Only ids and counts leave: never a question or an answer.

/**
 * A question's mark in one result. Wins and losses count only wrong to right and right to wrong, as
 * the page says: a move to or from "partly" is neither. Right to partly is still listed for a yes.
 */
export type ResultMark = "right" | "partly" | "wrong" | "not_key_marked";

export type KeepInput = {
  old: Record<string, ResultMark>;
  new: Record<string, ResultMark>;
  /** Ids of questions the new side answered with something made up (an absent question answered). */
  newMadeUp: string[];
  /** Ids the old side already answered with something made up: those are not new. */
  oldMadeUp: string[];
  /** Leaks the new side had. Any leak drops the change. */
  leaks: number;
  /** The chance level of the sign test, one-sided. From config/measure.yaml. */
  alpha: number;
};

export type KeepResult = {
  verdict: "keep" | "drop" | "needs_yes";
  /** Questions both sides marked by key. */
  shared: number;
  wins: number;
  losses: number;
  /** One-sided chance that wins beat losses this much by luck (exact binomial, p = 1/2). */
  p: number;
  /** Ids that went from right to wrong (or to partly): each needs a yes. */
  right_to_worse: string[];
  new_made_up: string[];
  reasons: string[];
};

const RANK: Record<ResultMark, number | null> = {
  right: 2,
  partly: 1,
  wrong: 0,
  not_key_marked: null,
};

/** P(X >= wins) for X ~ Binomial(wins + losses, 1/2). 1 when there is nothing to weigh. */
export function signTestP(wins: number, losses: number): number {
  const n = wins + losses;
  if (n === 0) return 1;
  // log of n choose k, summed in logs so 300 questions do not overflow
  const logChoose = (k: number) => {
    let s = 0;
    for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
    return s;
  };
  let p = 0;
  for (let k = wins; k <= n; k++) p += Math.exp(logChoose(k) - n * Math.LN2);
  return Math.min(1, p);
}

export function keepRule(input: KeepInput): KeepResult {
  let wins = 0;
  let losses = 0;
  let shared = 0;
  const rightToWorse: string[] = [];
  for (const id of Object.keys(input.new).sort()) {
    const before = input.old[id];
    const after = input.new[id];
    if (before === undefined || after === undefined) continue;
    const a = RANK[before];
    const b = RANK[after];
    if (a === null || b === null) continue;
    shared += 1;
    if (before === "wrong" && after === "right") wins += 1;
    else if (before === "right" && after === "wrong") losses += 1;
    if (a === 2 && b < 2) rightToWorse.push(id);
  }
  const oldMadeUp = new Set(input.oldMadeUp);
  const newMadeUp = [...new Set(input.newMadeUp)].filter((id) => !oldMadeUp.has(id)).sort();
  const p = signTestP(wins, losses);
  const reasons: string[] = [];
  if (input.leaks > 0) reasons.push(`${input.leaks} leak(s)`);
  if (newMadeUp.length > 0) reasons.push(`${newMadeUp.length} new made-up answer(s)`);
  if (!(wins > losses && p < input.alpha)) {
    reasons.push(`wins ${wins} against losses ${losses} is within chance (p ${p.toFixed(3)})`);
  }
  let verdict: KeepResult["verdict"] = "keep";
  if (reasons.length > 0) verdict = "drop";
  else if (rightToWorse.length > 0) {
    verdict = "needs_yes";
    reasons.push(`${rightToWorse.length} question(s) went from right to worse: a person says yes`);
  }
  return {
    verdict,
    shared,
    wins,
    losses,
    p,
    right_to_worse: rightToWorse,
    new_made_up: newMadeUp,
    reasons,
  };
}
