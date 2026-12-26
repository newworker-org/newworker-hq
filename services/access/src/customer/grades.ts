// The two grades of a finding, and what they do (docs/contracts/customer-files.md, "Two grades"). The checker gives them.
// Code never raises one: it lowers one where two pages that seem to confirm each other carry the same words. Pure.

import type { SOURCE_GRADES } from "@hq/contracts";
import { even } from "../pages/even.js";

export type SourceGrade = (typeof SOURCE_GRADES)[number];
export type Grades = { source: SourceGrade | null; fact: number | null };

/**
 * Whether a finding is too weak to carry a point alone. It is firm when the thing is sure (1, 2) and its source is one that
 * can know (A to C); a poorer source needs a second one that says the same (1). One that nobody graded counts as before.
 */
export function isWeak(g: Grades | null | undefined): boolean {
  if (!g || (g.source === null && g.fact === null)) return false;
  const fact = g.fact ?? 2;
  if (fact >= 3) return true;
  if (g.source === null || g.source <= "C") return false;
  return !(g.source === "D" && fact === 1);
}

/** The sentences of a page that are long enough to be somebody's own words. */
const sentencesOf = (text: string) =>
  new Set(
    even(text)
      .toLocaleLowerCase("tr")
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 40),
  );
/** Three sentences of one page stand on the other too: one text, printed twice. */
export function isSameText(a: string, b: string): boolean {
  const there = sentencesOf(b);
  let shared = 0;
  for (const s of sentencesOf(a)) if (there.has(s)) shared += 1;
  return shared >= 3;
}

/** What a finding needs to be compared with the others that speak of the same thing. */
export type Graded = {
  no: number;
  question: string;
  event: string | null;
  happenedOn: string | null;
  host: string | null;
  text: string;
  /** Whether it holds, by an earlier check or by this one. */
  holds: boolean;
  /** The claims it is tied to as confirmed by, or confirming. */
  confirms: readonly number[];
};
const speaksOfSame = (a: Graded, b: Graded) =>
  a.confirms.includes(b.no) ||
  b.confirms.includes(a.no) ||
  (a.event !== null && a.event === b.event && a.happenedOn === b.happenedOn) ||
  (a.event === null && b.event === null && a.question === b.question);

/**
 * A 1 says that a second, independent source says the same. It stays a 1 only when another finding that holds speaks of the
 * same thing on another site, in words of its own. Otherwise it is a 2, and the numbers of those with the same words come
 * with it.
 */
export function settled(
  mine: Graded,
  given: { fact: number | null; same: readonly number[] },
  all: readonly Graded[],
): { fact: number | null; same: number[] } {
  const near = all.filter((o) => o.no !== mine.no && speaksOfSame(mine, o));
  const copies = near.filter((o) => isSameText(mine.text, o.text)).map((o) => o.no);
  const same = [...new Set([...given.same.filter((n) => n !== mine.no), ...copies])];
  const second = near.some(
    (o) => o.holds && o.host !== null && o.host !== mine.host && !same.includes(o.no),
  );
  return {
    fact: given.fact === 1 && !second ? 2 : given.fact,
    same: same.toSorted((a, b) => a - b),
  };
}

/** What a grade means, in words for a person: never a letter or a number. */
export function groundOf(g: Grades | null | undefined, same: number): string | null {
  if (!g || g.fact === null) return null;
  if (g.fact === 1) return "Birbirinden bağımsız iki kaynak aynı şeyi söylüyor.";
  if (g.fact === 4) return "Buna aykırı bir bulgu var.";
  if (g.fact === 5) return "Daha iyi bir kaynak tersini söylüyor.";
  if (g.fact === 6) return "Doğruluğunu ölçecek başka bir şey yok.";
  if (same > 0) return "Aynı metin birkaç sitede duruyor, tek kaynak sayıldı.";
  if (g.fact === 3)
    return g.source === "C"
      ? "Bunu yalnız şirketin kendisi söylüyor."
      : "Tek bir kaynağa dayanıyor, değişmiş olabilir.";
  if (g.source === "A") return "Kaynağın kendisinde duruyor.";
  if (g.source !== null && g.source > "C") return "Kaynağı zayıf, ikinci bir kaynak yok.";
  return null;
}
