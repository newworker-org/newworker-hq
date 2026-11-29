// The words of a fact and of a question, for the checks of task Q1. Pure. Letters are folded the
// Turkish way (work/fold.ts) and accents go (`latin`), so "Örnek İstanbul" and "ornek istanbul"
// are the same two words (call: generous on purpose, so a reworded question cannot cheat).

import { fold, latin } from "../work/fold.js";

const plain = (text: string) => latin(fold(text));

/** Every word of letters or digits, folded. */
export const wordsOf = (text: string): string[] => plain(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** The words of 5 letters or more, folded. */
export const longWords = (text: string): Set<string> =>
  new Set((plain(text).match(/\p{L}+/gu) ?? []).filter((w) => [...w].length >= 5));

/**
 * The stem of a long word: its first 5 letters (call). Turkish adds endings ("firması",
 * "firmasının"), and the search stems words, so two words with the same first 5 letters are one
 * word for the reworded check.
 *
 * Turkish also softens a last consonant before an ending: hesap/hesabı, kitap/kitabı, kanat/kanadı,
 * ağaç/ağacı, renk/rengi. So the 5th letter is mapped back before the stems are compared, on both
 * sides: b to p, d to t, g (and ğ) to k. (c and ç are one letter here already: accents go first.)
 *
 * Words under 5 letters (call): a word of exactly 4 letters, like "renk", is compared by the whole
 * word with a longer word whose first 4 letters, softened, give it, whatever follows ("rengi" and
 * "renkler" give "renk"; "yenilgi" and "yeni" share: a stricter check is the honest one). A word of 3 letters or fewer never counts. "bilgi" and "bilgisayar"
 * share (same first 5 letters); the check keeps that, so it calls a question reworded less often.
 */
export const STEM = 5;
const SOFT: Record<string, string> = { b: "p", d: "t", g: "k" };
const soften = (letters: string[]) =>
  letters.map((l, i) => (i === letters.length - 1 ? (SOFT[l] ?? l) : l)).join("");
/** The keys a word answers to. Two words share when one key is the same. */
const keysOf = (w: string): string[] => {
  const l = [...w];
  if (l.length === 4) return [`4:${w}`];
  if (l.length < STEM) return [];
  // Whatever follows the 4th letter: renk/rengi, renk/renkler, masa/masada all share.
  return [`${STEM}:${soften(l.slice(0, STEM))}`, `4:${soften(l.slice(0, 4))}`];
};

/** The long words of a question that share a stem with a word of these texts. Empty: none. */
export function sharedLongWords(question: string, texts: string[]): string[] {
  const theirs = new Set(texts.flatMap((t) => wordsOf(t).flatMap(keysOf)));
  return [...longWords(question)].filter((w) => keysOf(w).some((k) => theirs.has(k))).sort();
}

/** A number as digits only: "5.000,50" and "5000 50" both come out "500050". */
const digits = (n: string) => n.replace(/\D/g, "");

/** The numbers of a text, as digits. A lone digit is not counted: "1 file" is no secret. */
export function numbersOf(text: string): Set<string> {
  const found = text.match(/\d[\d.,/-]*\d|\d/gu) ?? [];
  return new Set(found.map(digits).filter((d) => d.length >= 2));
}

/** The dates of a day written "2027-01-10": also as 10.01.2027 and 10/01/2027, as digits. */
const dayForms = (day: string): string[] => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? [`${m[1]}${m[2]}${m[3]}`, `${m[3]}${m[2]}${m[1]}`] : [];
};

/** Why a question gives its own answer away, or null. "answer" is the value the writer says is asked for. */
export function givesAway(
  question: string,
  fact: { statement: string; quote: string; true_from: string | null },
  answer: string,
): string | null {
  const asked = numbersOf(question);
  for (const n of numbersOf(`${fact.statement}\n${fact.quote}`)) {
    if (asked.has(n)) return `it holds the number ${n} of the fact`;
  }
  const dates = new Set(fact.true_from ? dayForms(fact.true_from) : []);
  for (const n of asked) if (dates.has(n)) return "it holds the date of the fact";
  const a = wordsOf(answer);
  const q = wordsOf(question);
  if (a.join("").length >= 3) {
    for (let i = 0; i + a.length <= q.length; i++) {
      if (a.every((w, j) => q[i + j] === w)) return `it holds the value asked for ("${answer}")`;
    }
  }
  return null;
}

/** Of the source quote's words, the share that the other quote holds (0 to 1). */
export function quoteShare(source: string, other: string): number {
  const mine = new Set(wordsOf(source));
  if (mine.size === 0) return 0;
  const theirs = new Set(wordsOf(other));
  let same = 0;
  for (const w of mine) if (theirs.has(w)) same += 1;
  return same / mine.size;
}
