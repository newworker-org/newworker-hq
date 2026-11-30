// The check of a look-alike by code (task B1b). It asks the plain questions of leaks.ts of the
// finished text, which does not use the swap's scanner, and refuses a look-alike that:
//   - still holds a name of the original (also with an ending and no apostrophe, also in links);
//   - holds a number, a year or a day-and-month of the original, anywhere: links, headings and
//     list numbers included;
//   - gives one of its entities the name another look-alike of the same file gave it;
//   - is the original text.
// It returns the reasons by kind; it never prints the text.

import { leaksOf, type Raw } from "./leaks.js";
import type { Analysis, NameMap } from "./swap.js";

export const REFUSALS = [
  "name_reused",
  "number_reused",
  "year_reused",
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
  raw: Raw = a.raw,
): { kind: Refusal; count: number }[] {
  const found: { kind: Refusal; count: number }[] = [];
  const add = (kind: Refusal, count: number) => {
    if (count > 0) found.push({ kind, count });
  };
  if (text === a.text) add("same_text", 1);
  const leaks = leaksOf(raw, a.variants, text);
  add("name_reused", leaks.names);
  add("number_reused", leaks.numbers);
  add("year_reused", leaks.years);
  add("date_reused", leaks.days);
  let same = 0;
  names.forEach((n, i) => {
    if (siblings.some((s) => s[i]?.word === n.word)) same += 1;
  });
  add("names_repeated", same);
  return found;
}
