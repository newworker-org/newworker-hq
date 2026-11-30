// The check of a look-alike by code (task B1b). It reads the finished text again with the same
// scanner as the swap, and refuses a look-alike that:
//   - still holds a name of the original (folded, so "ORNEK" and "Örnek" are the same letters);
//   - holds a number of two digits or more, or a code, or a year, or a date, that the original holds;
//   - gives one of its entities the name that another look-alike of the same file gave it;
//   - is the original text.
// It returns the reasons by kind; it never prints the text.

import { flat } from "./flat.js";
import { scan, setsOf } from "./scan.js";
import { type Analysis, findNames, linkForms, type NameMap } from "./swap.js";

export const REFUSALS = [
  "name_reused",
  "number_reused",
  "code_reused",
  "date_reused",
  "names_repeated",
  "same_text",
] as const;
export type Refusal = (typeof REFUSALS)[number];

/** The reasons a look-alike is refused: each kind once, with how many places. Empty: it passes. */
export function checkLookalike(
  a: Analysis,
  text: string,
  names: NameMap,
  siblings: NameMap[],
): { kind: Refusal; count: number }[] {
  const found: { kind: Refusal; count: number }[] = [];
  const add = (kind: Refusal, count: number) => {
    if (count > 0) found.push({ kind, count });
  };
  if (text === a.text) add("same_text", 1);

  const left = findNames(text, a.variants).length + linkNames(a, text);
  add("name_reused", left);

  const mine = setsOf(scan(text));
  const count = <T>(own: Set<T>, theirs: Set<T>) => [...own].filter((x) => theirs.has(x)).length;
  add("number_reused", count(mine.numbers, a.sets.numbers));
  add("code_reused", count(mine.codes, a.sets.codes));
  add("date_reused", count(mine.years, a.sets.years) + count(mine.dates, a.sets.dates));

  let same = 0;
  names.forEach((n, i) => {
    if (siblings.some((s) => s[i]?.word === n.word)) same += 1;
  });
  add("names_repeated", same);
  return found;
}

/** Names left inside links (findNames does not look inside them for the swap, the check does). */
function linkNames(a: Analysis, text: string): number {
  const forms = linkForms(a.variants);
  let n = 0;
  for (const s of scan(text)) {
    if (s.kind !== "url") continue;
    const f = flat(s.text);
    if (forms.some((x) => f.includes(x.form))) n += 1;
  }
  return n;
}
