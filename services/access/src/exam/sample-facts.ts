// The sample for "facts right" (spec section 7, E6). Code draws it, from a seed:
//   - 100 Checked facts, spread over sets A, B and C by their share of all Checked facts, at most
//     5 from one source;
//   - plus 20 Broken facts (all of them when there are fewer), so a Checker that kills true
//     facts shows;
//   - 10 of the Checked and 10 of the Broken are marked by both markers, to see whether they agree.
// The marker sees the source window and never the Checker's verdict: the sheet holds a number
// for each item, and the manifest, which the marker does not get, says which fact it is.
// Pure: the candidates come from the data module (src/data/exam-samples.ts).

import { type Rng, rngOf, shuffled, sortedBy } from "./random.js";
import { SETS, type SetName } from "./sets.js";

export const CHECKED_TOTAL = 100;
export const BROKEN_TOTAL = 20;
export const PER_SOURCE = 5;
export const BOTH_CHECKED = 10;
export const BOTH_BROKEN = 10;

export type Candidate = { claim: string; record: string };
export type SetCandidate = Candidate & { set: SetName };

export type FactItem = {
  /** The number the marker sees. It says nothing about the fact. */
  item: string;
  claim: string;
  record: string;
  set: SetName | null;
  kind: "checked" | "broken";
  /** Which markers fill this item in: 1, 2 or both. */
  markers: (1 | 2)[];
};

export type FactDraw = {
  seed: number;
  items: FactItem[];
  /** How many Checked facts each set was asked for, and got. */
  quotas: Record<SetName, { asked: number; got: number }>;
  /** Checked facts with no set in the map, and so out of the draw. */
  outsideMap: number;
  checkedGot: number;
  brokenGot: number;
};

/** Shares of `total` by the sizes in `sizes`, whole numbers adding up to `total` (largest remainder). */
export function byShare(sizes: Record<SetName, number>, total: number): Record<SetName, number> {
  const all = SETS.reduce((n, s) => n + sizes[s], 0);
  const out = { A: 0, B: 0, C: 0 } as Record<SetName, number>;
  if (all === 0) return out;
  const parts = SETS.map((s) => {
    const exact = (sizes[s] * total) / all;
    return { s, whole: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let left = total - parts.reduce((n, p) => n + p.whole, 0);
  for (const p of [...parts].sort((a, b) => b.rest - a.rest || (a.s < b.s ? -1 : 1))) {
    out[p.s] = p.whole + (left > 0 ? 1 : 0);
    if (left > 0) left -= 1;
  }
  return out;
}

/**
 * The Checked facts: a quota for each set by its share, then a seeded draw inside each set that
 * takes at most `perSource` from one record. A set that cannot fill its quota (too few facts, or
 * too many from one source) hands what is left to the sets that still have room, by their share.
 */
export function drawChecked(
  candidates: SetCandidate[],
  rng: Rng,
  total = CHECKED_TOTAL,
  perSource = PER_SOURCE,
): { picked: SetCandidate[]; quotas: FactDraw["quotas"] } {
  const bySet = new Map<SetName, SetCandidate[]>();
  for (const s of SETS)
    bySet.set(
      s,
      shuffled(
        sortedBy(
          candidates.filter((c) => c.set === s),
          (c) => c.claim,
        ),
        rng,
      ),
    );
  const sizes = Object.fromEntries(SETS.map((s) => [s, bySet.get(s)?.length ?? 0])) as Record<
    SetName,
    number
  >;
  const asked = byShare(sizes, total);
  const picked = new Map<SetName, SetCandidate[]>();
  const perRecord = new Map<string, number>();
  const take = (s: SetName, n: number) => {
    const got = picked.get(s) ?? [];
    for (const c of bySet.get(s) ?? []) {
      if (n <= 0) break;
      if (got.includes(c)) continue;
      if ((perRecord.get(c.record) ?? 0) >= perSource) continue;
      got.push(c);
      perRecord.set(c.record, (perRecord.get(c.record) ?? 0) + 1);
      n -= 1;
    }
    picked.set(s, got);
  };
  for (const s of SETS) take(s, asked[s]);
  // What a set could not give goes to the sets that can still give, by their room: the facts
  // still to take under the cap, record by record. Until 100 are drawn or nothing more can be taken.
  const room = (s: SetName) => {
    const left = new Map<string, number>();
    for (const c of bySet.get(s) ?? []) {
      if (picked.get(s)?.includes(c)) continue;
      left.set(c.record, (left.get(c.record) ?? 0) + 1);
    }
    let n = 0;
    for (const [record, k] of left) n += Math.min(k, perSource - (perRecord.get(record) ?? 0));
    return Math.max(0, n);
  };
  for (;;) {
    const short = total - SETS.reduce((n, s) => n + (picked.get(s)?.length ?? 0), 0);
    if (short <= 0) break;
    const rooms = Object.fromEntries(SETS.map((s) => [s, room(s)])) as Record<SetName, number>;
    if (SETS.every((s) => rooms[s] === 0)) break;
    const extra = byShare(
      rooms,
      Math.min(
        short,
        SETS.reduce((n, s) => n + rooms[s], 0),
      ),
    );
    const before = SETS.reduce((n, s) => n + (picked.get(s)?.length ?? 0), 0);
    for (const s of SETS) take(s, extra[s]);
    if (SETS.reduce((n, s) => n + (picked.get(s)?.length ?? 0), 0) === before) break;
  }
  return {
    picked: SETS.flatMap((s) => picked.get(s) ?? []),
    quotas: Object.fromEntries(
      SETS.map((s) => [s, { asked: asked[s], got: picked.get(s)?.length ?? 0 }]),
    ) as FactDraw["quotas"],
  };
}

/** Up to `total` Broken facts, seeded. When there are no more than `total`, every one of them. */
export function drawBroken<T extends Candidate>(
  candidates: T[],
  rng: Rng,
  total = BROKEN_TOTAL,
): T[] {
  const ordered = sortedBy(candidates, (c) => c.claim);
  return ordered.length <= total ? ordered : shuffled(ordered, rng).slice(0, total);
}

/**
 * The whole draw. "setOf" maps a record to its set (the map file). The items are mixed in one
 * seeded order and numbered f001 and on, so a Broken fact has no place that gives it away. Of
 * each kind, `both` go to both markers and the rest are shared out one and two in turn.
 */
export function drawFacts(
  input: {
    checked: Candidate[];
    broken: Candidate[];
    setOf: ReadonlyMap<string, SetName>;
  },
  seed: number,
): FactDraw {
  const rng = rngOf(seed);
  const inMap = input.checked.filter((c) => input.setOf.has(c.record));
  const withSet: SetCandidate[] = inMap.map((c) => ({
    ...c,
    set: input.setOf.get(c.record) as SetName,
  }));
  const { picked, quotas } = drawChecked(withSet, rng);
  const broken = drawBroken(input.broken, rng);
  const make = (c: Candidate, kind: FactItem["kind"], both: Set<string>, n: number): FactItem => ({
    item: "",
    claim: c.claim,
    record: c.record,
    set: input.setOf.get(c.record) ?? null,
    kind,
    markers: both.has(c.claim) ? [1, 2] : [n % 2 === 0 ? 1 : 2],
  });
  const split = (list: Candidate[], kind: FactItem["kind"], bothN: number) => {
    const order = shuffled(
      sortedBy(list, (c) => c.claim),
      rng,
    );
    const both = new Set(order.slice(0, bothN).map((c) => c.claim));
    let n = 0;
    return order.map((c) => make(c, kind, both, both.has(c.claim) ? 0 : n++));
  };
  const items = shuffled(
    [...split(picked, "checked", BOTH_CHECKED), ...split(broken, "broken", BOTH_BROKEN)],
    rng,
  ).map((it, i) => ({ ...it, item: `f${String(i + 1).padStart(3, "0")}` }));
  return {
    seed,
    items,
    quotas,
    outsideMap: input.checked.length - inMap.length,
    checkedGot: picked.length,
    brokenGot: broken.length,
  };
}
