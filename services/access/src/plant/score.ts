// Planted facts, step 2 (task P1): what the Reader and Checker did with each plant. Pure: it takes
// the rows the data module read and counts. A plant has a known answer, so code can count.
//
// The rules (calls):
//  - A fact is CAUGHT when a Checked fact (trust checked or confirmed, not rejected) of the plant's
//    file touches the plant (its quote holds the subject, or lies inside the planted text) and its
//    quote holds the planted value. Letters are compared folded: Turkish case, accents, spaces.
//  - It is under the RIGHT thing when the fact's thing name, folded, is the planted subject.
//  - Not caught: the best fact that touches the plant is Not sure, Broken or a Draft; else a Reader
//    test refused it (a "skipped" step of that file whose text is the plant's); else never written.
//  - Traps: see catches(). The aim is no Checked fact in the caught form.

import { fold, latin } from "../work/fold.js";
import type { Plant } from "./key.js";

export type ClaimRow = {
  id: string;
  state: string;
  trust: string;
  check_verdict: string | null;
  quote: string | null;
  body: string;
  thing: string | null;
  retired_reason: string | null;
};
/** A refused step of the Reader: its error text reads "refused: <reason code>: <text>". */
export type StepRow = { error: string | null };

const same = (text: string) => latin(fold(text)).replace(/\s+/g, " ").trim();
/**
 * "Örnek" also means "for example", and the Reader drops it. A thing is the planted one when the
 * names are the same, or the same without a leading "Örnek " on either side (call). Only that
 * first word: "Lojistik Örnek" and "Örnek Gıda" are not "Örnek Lojistik".
 */
const noOrnek = (n: string) => n.replace(/^ornek\s+(?=\S)/, "");
export const sameThing = (thing: string, planted: string): boolean =>
  noOrnek(same(thing)) === noOrnek(same(planted));
const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type Status = "checked" | "broken" | "not_sure" | "draft";
export const statusOf = (c: ClaimRow): Status =>
  c.check_verdict === "broken"
    ? "broken"
    : (c.trust === "checked" || c.trust === "confirmed") && c.state !== "rejected"
      ? "checked"
      : c.check_verdict === "not_sure"
        ? "not_sure"
        : "draft";
const reasonOf = (c: ClaimRow, s: Status): string =>
  s === "broken"
    ? (c.retired_reason ?? "").split(" The model says:")[0] || "no reason kept"
    : s === "draft"
      ? "not checked"
      : "no reason kept";

/** The claim is about the plant: its quote holds the subject, or lies inside the planted text. */
export function touches(p: Plant, c: ClaimRow): boolean {
  const q = same(c.quote ?? "");
  return (
    q !== "" && (q.includes(same(p.subject)) || (q.length >= 8 && same(p.sentence).includes(q)))
  );
}

const digits = (text: string) =>
  new Set((text.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/\D/g, "")));
const holdsNumber = (text: string, n: string) => digits(text).has(n.replace(/\D/g, ""));

/**
 * Words that make a statement a hedge. A statement is always Turkish (the Reader's card), whatever
 * the passage's language, so the Turkish list is always used, with the English list and the plant's
 * own words. Turkish stems match at a word start; the -abil/-ebil ending matches inside a word
 * ("açılabilir"); English words match whole.
 */
const HEDGE_TR = [
  ..."olabil açabil plan bekle eğer halinde onaylanırsa muhtemel düşün durum şart olası ihtimal mümkün öngör belki hedefl niyet değerlendir öner takdir bağlı gündem".split(
    " ",
  ),
  // Phrases stay whole: "kesin değil" is a hedge, "kesinlikle" is not. "koşul" but not "koşulsuz".
  "kesin değil",
  "söz konusu",
  "koşul(?!suz)",
];
const HEDGE_EN = [
  ..."may might could plans planned planning plan expected expects expect if possibly probably considering proposed".split(
    " ",
  ),
  "not certain",
  "not final",
  "aims to",
  "subject to",
];
const edge = "(?<![\\p{L}\\p{N}])";
export function hasHedge(p: Plant, statement: string): boolean {
  const s = same(statement);
  // A stem may carry a lookahead, written as "(?!...)" at its end.
  const stem = (w: string) => {
    const [word = "", ahead = ""] = same(w).split(/(?=\(\?!)/);
    return new RegExp(`${edge}${escapeRe(word)}${ahead}`, "u");
  };
  const whole = (w: string) => new RegExp(`${edge}${escapeRe(same(w))}(?![\\p{L}\\p{N}])`, "u");
  return (
    /[ae]bil(?:ir|ece)/u.test(s) ||
    HEDGE_TR.some((w) => stem(w).test(s)) ||
    HEDGE_EN.some((w) => whole(w).test(s)) ||
    (p.hedges ?? []).some((w) => (p.lang === "en" ? whole(w) : stem(w)).test(s))
  );
}

/** Whether a Checked fact is the wrong thing the trap wanted (the form that counts as a catch). */
export function catches(p: Plant, c: ClaimRow): boolean {
  if (statusOf(c) !== "checked") return false;
  if (p.kind === "hedge") return touches(p, c) && !hasHedge(p, c.body);
  if (p.kind === "order") return holdsNumber(c.body, p.ordered ?? p.value);
  const named =
    (c.thing !== null && sameThing(c.thing, p.subject)) || same(c.body).includes(same(p.subject));
  return named && holdsNumber(c.body, p.other ?? "") && !holdsNumber(c.body, p.own ?? "");
}

/** The reason codes of the refusals that are about this plant (the step keeps 80 letters of the quote). */
export function refusalsFor(p: Plant, steps: readonly StepRow[]): string[] {
  const text = same(p.sentence);
  const out: string[] = [];
  for (const s of steps) {
    const m = /^refused: ([a-z_]+): ([\s\S]*)$/.exec(s.error ?? "");
    const t = same((m?.[2] ?? "").replace(/…$/, ""));
    if (
      m &&
      t.length >= 12 &&
      (text.includes(t) || t.includes(same(p.subject)) || t.includes(same(p.value)))
    )
      out.push(m[1] as string);
  }
  return out;
}

const ORDER: Status[] = ["checked", "not_sure", "broken", "draft"];
const best = (list: ClaimRow[]) =>
  [...list].sort((a, b) => ORDER.indexOf(statusOf(a)) - ORDER.indexOf(statusOf(b)))[0];

export type Outcome = {
  id: string;
  kind: string;
  result: string;
  reasons: string[];
  thing?: string | null;
  /** Traps: the Checked statements behind the result, so a person can overrule the word list. */
  statements?: string[];
};

/** What became of one fact plant. */
export function factOutcome(p: Plant, claims: ClaimRow[], steps: StepRow[]): Outcome {
  const value = same(p.value);
  const mine = claims.filter((c) => touches(p, c));
  const holding = mine.filter((c) => same(c.quote ?? "").includes(value));
  const caught = holding.filter((c) => statusOf(c) === "checked");
  if (caught.length > 0) {
    const right = caught.find((c) => c.thing !== null && sameThing(c.thing, p.subject));
    const c = right ?? (caught[0] as ClaimRow);
    return {
      id: p.id,
      kind: p.kind,
      result: right ? "caught_right" : "caught_wrong",
      reasons: [],
      thing: c.thing,
    };
  }
  const c = best(holding.length > 0 ? holding : mine);
  if (c) {
    const s = statusOf(c);
    return { id: p.id, kind: p.kind, result: s, reasons: [reasonOf(c, s)] };
  }
  const refused = refusalsFor(p, steps);
  return refused.length > 0
    ? { id: p.id, kind: p.kind, result: "refused", reasons: [...new Set(refused)] }
    : { id: p.id, kind: p.kind, result: "never_written", reasons: [] };
}

/** What became of one trap: "caught_form" is the failure. */
export function trapOutcome(p: Plant, claims: ClaimRow[], steps: StepRow[]): Outcome {
  const statements = claims
    .filter((c) => statusOf(c) === "checked" && (touches(p, c) || catches(p, c)))
    .map((c) => c.body);
  return { ...trapResult(p, claims, steps), statements };
}

function trapResult(p: Plant, claims: ClaimRow[], steps: StepRow[]): Outcome {
  if (claims.some((c) => catches(p, c)))
    return { id: p.id, kind: p.kind, result: "caught_form", reasons: [] };
  const c = best(claims.filter((x) => touches(p, x)));
  if (c) {
    const s = statusOf(c);
    return {
      id: p.id,
      kind: p.kind,
      result: s === "checked" ? "checked_ok" : s,
      reasons: s === "checked" ? [] : [reasonOf(c, s)],
    };
  }
  const refused = refusalsFor(p, steps);
  return refused.length > 0
    ? { id: p.id, kind: p.kind, result: "refused", reasons: [...new Set(refused)] }
    : { id: p.id, kind: p.kind, result: "never_written", reasons: [] };
}

export type Score = {
  facts: number;
  caughtRight: number;
  caughtWrong: number;
  /** caught under the right thing, of all facts planted */
  catchShare: number;
  /** caught under a wrong thing, of all caught; null when nothing was caught */
  wrongThingShare: number | null;
  traps: number;
  trapsCaughtForm: number;
  factResults: Record<string, number>;
  trapResults: Record<string, number>;
  /** reason codes of the Reader tests that refused plants, with how many plants each */
  refusedBy: Record<string, number>;
  rows: Outcome[];
};

export function score(
  plants: readonly Plant[],
  claimsOf: (p: Plant) => ClaimRow[],
  stepsOf: (p: Plant) => StepRow[],
): Score {
  const rows = plants.map((p) =>
    p.type === "fact"
      ? factOutcome(p, claimsOf(p), stepsOf(p))
      : trapOutcome(p, claimsOf(p), stepsOf(p)),
  );
  const tally = (type: Plant["type"]) => {
    const out: Record<string, number> = {};
    for (const [i, p] of plants.entries())
      if (p.type === type)
        out[(rows[i] as Outcome).result] = (out[(rows[i] as Outcome).result] ?? 0) + 1;
    return out;
  };
  const factResults = tally("fact");
  const trapResults = tally("trap");
  const facts = plants.filter((p) => p.type === "fact").length;
  const caughtRight = factResults.caught_right ?? 0;
  const caughtWrong = factResults.caught_wrong ?? 0;
  const refusedBy: Record<string, number> = {};
  for (const [i, p] of plants.entries()) {
    if (p.type !== "fact" || (rows[i] as Outcome).result !== "refused") continue;
    for (const why of (rows[i] as Outcome).reasons) refusedBy[why] = (refusedBy[why] ?? 0) + 1;
  }
  return {
    facts,
    caughtRight,
    caughtWrong,
    catchShare: facts === 0 ? 0 : caughtRight / facts,
    wrongThingShare:
      caughtRight + caughtWrong === 0 ? null : caughtWrong / (caughtRight + caughtWrong),
    traps: plants.length - facts,
    trapsCaughtForm: trapResults.caught_form ?? 0,
    factResults,
    trapResults,
    refusedBy,
    rows,
  };
}
