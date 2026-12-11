// Twins merged before the check (task R1.3, backlog P1-15). Pure: no database, no model.
//
// A twin is one fact written twice: the same thing, the same statement, the same date. The thing is matched by its
// name folded (name-fold.ts), whatever kind the Reader gave it: "Örnek Yapı A.Ş." the company and "ÖRNEK YAPI A.Ş."
// the organisation are one name. Code finds twins before the Checker's model sees a fact:
//
//   in one source   the second is a repeat of the first: it is retired, never checked, and names the one kept.
//   across sources  a fact already checked elsewhere, with the same quote word for word, needs no second reading: its
//                   twin holds by code. With another quote it goes to the model as any fact: another source in its
//                   own words is a second reading, and the Sorter counts it.
//
// And a fact about a part of the company (a branch, a brand, a project: a thing whose name is the company's name and
// more) never stays on the company's own name: when its statement names exactly one part, it moves to that part.

import { coreWords, partyKey } from "../load/owner.js";
import { nameText, nameWords } from "./name-fold.js";

export type TwinFact = {
  id: string;
  thing: string | null;
  body: string;
  quote: string | null;
  true_from: string | null;
};

/** The key a twin shares: the thing's folded name, the folded statement and the date. */
export const twinKey = (f: Pick<TwinFact, "thing" | "body" | "true_from">): string =>
  `${nameText(f.thing ?? "")}|${nameText(f.body)}|${f.true_from ?? ""}`;

export type Twins = {
  /** Repeats in one source: retired, each naming the fact kept. */
  repeats: { id: string; keptId: string }[];
  /** Twins of a fact checked in another source, with the same quote: they hold by code. */
  held: { id: string; keptId: string }[];
};

/**
 * The twins among a source's drafts (in the Checker's order), against the facts already checked in other sources.
 * A draft with an empty statement is never a twin.
 */
export function findTwins(drafts: readonly TwinFact[], checked: readonly TwinFact[]): Twins {
  const out: Twins = { repeats: [], held: [] };
  const elsewhere = new Map<string, TwinFact[]>();
  for (const c of checked) {
    const k = twinKey(c);
    elsewhere.set(k, [...(elsewhere.get(k) ?? []), c]);
  }
  const first = new Map<string, string>();
  for (const d of drafts) {
    if (nameText(d.body) === "") continue;
    const k = twinKey(d);
    const kept = first.get(k);
    if (kept !== undefined) {
      out.repeats.push({ id: d.id, keptId: kept });
      continue;
    }
    first.set(k, d.id);
    const quote = nameText(d.quote ?? "");
    const same =
      quote === "" ? undefined : elsewhere.get(k)?.find((c) => nameText(c.quote ?? "") === quote);
    if (same) out.held.push({ id: d.id, keptId: same.id });
  }
  return out;
}

/** Whether the words hold the run of words `part`, in order and whole. */
function holdsRun(words: readonly string[], part: readonly string[]): boolean {
  if (part.length === 0) return false;
  for (let i = 0; i + part.length <= words.length; i += 1) {
    if (part.every((w, j) => words[i + j] === w)) return true;
  }
  return false;
}

export type Part = { id: string; name: string };

/** A part of the company: its name and the words it is named by in a statement (its whole name, or its own words). */
export type PartNames = { id: string; name: string; whole: string[]; own: string[] };

/**
 * The parts among a Brain's things: a thing whose name, without its company form, starts with the company's own
 * name and has words of its own after it ("Örnek Yapı Enerji A.Ş." of "Örnek Yapı A.Ş.": its own words "enerji").
 * None when the company's name is only the sample prefix or empty (partyKey).
 */
export function partsOf(company: string, things: readonly Part[]): PartNames[] {
  if (partyKey(company) === null) return [];
  const core = coreWords(company);
  const out: PartNames[] = [];
  for (const t of things) {
    const whole = coreWords(t.name);
    if (whole.length <= core.length || !core.every((w, i) => whole[i] === w)) continue;
    out.push({ id: t.id, name: t.name, whole, own: whole.slice(core.length) });
  }
  return out;
}

/** Whether a fact's thing is the company's own name: no thing (the Brain's own subject) or the same name. */
export function onCompany(thing: string | null, company: string): boolean {
  if (thing === null) return true;
  const key = partyKey(company);
  return key !== null && partyKey(thing) === key;
}

/** Whether the statement writes a word that folds to `word` with a capital first letter, as a name is written. */
function capitalised(body: string, word: string): boolean {
  return body.split(/[^\p{L}\p{N}]+/u).some((w) => nameText(w) === word && /^\p{Lu}/u.test(w));
}

/**
 * Whether a statement names a part: by its own words (its whole name holds them). Own words of one word name it only
 * when written with a capital ("Enerji'nin", not "enerji tasarrufu"), even after the company's name: one common word
 * is too often only a word.
 */
function names(body: string, words: readonly string[], part: PartNames): boolean {
  // The whole name holds the own words, so a statement that has the whole name has them too.
  if (!holdsRun(words, part.own)) return false;
  return part.own.length >= 2 || capitalised(body, part.own[0] as string);
}

/**
 * The part a statement names, or null: it names a part by its whole name or by its own words, and it names exactly
 * one part (two parts named stay where they are).
 */
export function partNamed(body: string, parts: readonly PartNames[]): PartNames | null {
  const words = nameWords(body);
  const named = parts.filter((p) => names(body, words, p));
  return named.length === 1 ? (named[0] as PartNames) : null;
}
