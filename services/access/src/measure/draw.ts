// Which facts get a question (task Q1, step "make"). Pure: the candidates come from the data
// module, the order comes from the seed, so the same seed draws the same facts again.
//
// The spread rule (call):
//   1. Every kind of fact the Brain has is in the draw once, first.
//   2. Then the files take turns: one fact from each file in a seeded order, round after round,
//      until the count is reached or nothing is left.
//   3. No file gives more than `perFile` facts (default: one thirtieth of the count, at least 5).
// Half of the drawn facts, chosen by the seed, are asked in their own words; the rest reworded.

import { type Rng, rngOf, shuffled, sortedBy } from "../exam/random.js";

export type Mode = "own_words" | "reworded";
export type Drawable = { id: string; kind: string; record: string };
export type Drawn<T> = T & { mode: Mode };

export const DEFAULT_COUNT = 300;
export const perFileOf = (count: number) => Math.max(5, Math.ceil(count / 30));

export function drawFacts<T extends Drawable>(
  candidates: readonly T[],
  seed: number,
  count = DEFAULT_COUNT,
  perFile = perFileOf(count),
): { picked: Drawn<T>[]; perFile: number } {
  const rng: Rng = rngOf(seed);
  const ordered = shuffled(
    sortedBy(candidates, (c) => c.id),
    rng,
  );
  const taken = new Set<T>();
  const perRecord = new Map<string, number>();
  const take = (c: T) => {
    taken.add(c);
    perRecord.set(c.record, (perRecord.get(c.record) ?? 0) + 1);
  };
  const room = (c: T) => !taken.has(c) && (perRecord.get(c.record) ?? 0) < perFile;
  // 1. One of each kind.
  for (const kind of [...new Set(ordered.map((c) => c.kind))].sort()) {
    if (taken.size >= count) break;
    const one = ordered.find((c) => c.kind === kind && room(c));
    if (one) take(one);
  }
  // 2. The files take turns.
  const files = shuffled(
    [...new Set(sortedBy(ordered, (c) => c.record).map((c) => c.record))].sort(),
    rng,
  );
  for (let more = true; more && taken.size < count; ) {
    more = false;
    for (const file of files) {
      if (taken.size >= count) break;
      const one = ordered.find((c) => c.record === file && room(c));
      if (one) {
        take(one);
        more = true;
      }
    }
  }
  // 3. Half own words, half reworded, by the seed.
  const mixed = shuffled(
    sortedBy([...taken], (c) => c.id),
    rng,
  );
  const picked = mixed.map(
    (c, i): Drawn<T> => ({ ...c, mode: i % 2 === 0 ? "own_words" : "reworded" }),
  );
  return { picked, perFile };
}
