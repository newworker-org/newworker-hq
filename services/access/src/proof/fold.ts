// The fold and the match of eval/proof/key.yaml, exactly as its header says. Pure: text in, answer out.
//
// Folding: small letters, Turkish letters as Latin ones, a dot or comma between two digits taken out ("2.400" is
// "2400", "8,33" is "833"), then every other mark a space, spaces joined.
// Matching: a text matches a line when it holds every phrase of its "must"; a phrase must start a word, and a
// phrase that ends in a digit must not be followed by another digit ("10" does not match "10000").

import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const TURKISH: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  ö: "o",
  ş: "s",
  ü: "u",
  â: "a",
  î: "i",
  û: "u",
};

export function fold(text: string): string {
  const lower = text
    .normalize("NFC")
    .replace(/İ/g, "i")
    .replace(/I/g, "i")
    .toLowerCase()
    .replace(/[çğıöşüâîû]/g, (c) => TURKISH[c] ?? c);
  return lower
    .replace(/(\d)[.,](?=\d)/g, "$1")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** True when the folded text holds the folded phrase as the key's header says. */
export function holdsPhrase(foldedText: string, phrase: string): boolean {
  const p = fold(phrase);
  if (p === "") return false;
  const endsInDigit = /\d$/.test(p);
  let at = foldedText.indexOf(p);
  while (at !== -1) {
    const startsWord = at === 0 || foldedText[at - 1] === " ";
    const next = foldedText[at + p.length];
    const endOk = !endsInDigit || next === undefined || !/\d/.test(next);
    if (startsWord && endOk) return true;
    at = foldedText.indexOf(p, at + 1);
  }
  return false;
}

/** True when the text (any form) holds every phrase of `must`. */
export function matches(text: string, must: readonly string[]): boolean {
  const f = fold(text);
  return must.length > 0 && must.every((p) => holdsPhrase(f, p));
}

const must = z.array(z.union([z.string(), z.number()]).transform(String)).min(1);
const line = z.object({ id: z.string(), file: z.number().int().min(1), must });
const keyShape = z.object({
  brain_name: z.string(),
  files: z.array(z.string()).min(1),
  facts: z.array(line),
  junk: z.array(line),
  clashes: z.array(z.object({ id: z.string(), a: must, b: must })),
  questions: z.array(z.object({ id: z.string(), ask: z.string(), must })),
});
export type ProofKey = z.infer<typeof keyShape>;

export function parseKey(yamlText: string): ProofKey {
  const parsed = keyShape.safeParse(load(yamlText, { schema: CORE_SCHEMA }));
  if (!parsed.success)
    throw new Error(`The proof key is not valid:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

export type MatchFact = { id: string; text: string };

export type KeyResult = {
  wantedFound: string[];
  wantedMissing: string[];
  /** Per fact id: the wanted lines it matched (empty when it is junk). */
  wantedOf: Map<string, string[]>;
  junk: { matchedJunkLine: number; matchedNoLine: number; total: number };
  junkLinesHit: string[];
};

/**
 * Sorts the facts against the key: a fact that matches a "facts" line is wanted; one that matches only a "junk" line,
 * or no line at all, is junk. A line is found when any wanted fact matched it.
 */
export function matchKey(key: ProofKey, facts: MatchFact[]): KeyResult {
  const found = new Set<string>();
  const wantedOf = new Map<string, string[]>();
  const junkHit = new Set<string>();
  let matchedJunkLine = 0;
  let matchedNoLine = 0;
  for (const f of facts) {
    const folded = fold(f.text);
    const hit = key.facts.filter((l) => l.must.every((p) => holdsPhrase(folded, p)));
    if (hit.length > 0) {
      wantedOf.set(
        f.id,
        hit.map((l) => l.id),
      );
      for (const l of hit) found.add(l.id);
      continue;
    }
    const jhit = key.junk.filter((l) => l.must.every((p) => holdsPhrase(folded, p)));
    if (jhit.length > 0) {
      matchedJunkLine += 1;
      for (const l of jhit) junkHit.add(l.id);
    } else matchedNoLine += 1;
  }
  return {
    wantedFound: key.facts.filter((l) => found.has(l.id)).map((l) => l.id),
    wantedMissing: key.facts.filter((l) => !found.has(l.id)).map((l) => l.id),
    wantedOf,
    junk: { matchedJunkLine, matchedNoLine, total: matchedJunkLine + matchedNoLine },
    junkLinesHit: [...junkHit].sort(),
  };
}

/** Whether a pair of facts the database showed as a clash is the key's clash (either way round). */
export function clashFound(
  clash: { a: readonly string[]; b: readonly string[] },
  texts: Map<string, string>,
  pairs: [string, string][],
): boolean {
  return pairs.some(([x, y]) => {
    const tx = texts.get(x);
    const ty = texts.get(y);
    if (tx === undefined || ty === undefined) return false;
    return (
      (matches(tx, clash.a) && matches(ty, clash.b)) ||
      (matches(tx, clash.b) && matches(ty, clash.a))
    );
  });
}
