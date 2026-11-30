// L1: loads the two Brains, times findFacts, counts the planted facts, checks the wall between
// Brains. It uses the load test's data module only (no model, no money). The command is
// scripts/engine-load-test.ts; the test is test/db/load-test.test.ts.

import type { LoadTestData, NewFact } from "../data/load-test.js";
import { vectorText } from "../model/meaning.js";
import { MAX_FACTS } from "../work/answerer.js";
import {
  ASKER,
  type BrainShape,
  factText,
  makeFact,
  makeNoMatch,
  makePlanted,
  makeThings,
  moveOutOfP,
  type Planted,
  shapesOf,
  wordOfRank,
} from "./spread.js";

export type Options = {
  facts: number;
  smallFacts: number;
  planted: number;
  noMatch: number;
  runs: number;
  cutMs: number;
  seed: number;
  /** Give every fact made-up meanings, and the planted questions meanings near their fact. */
  meaning?: boolean;
  /** Each question also gets three made-up rewrites' word lists (the picked search has them). */
  rewriteWords?: boolean;
  /** Passages to make in the big Brain (records with one fact each linked), for the passage search. 0: none. */
  passages?: number;
  /** A word for the Brains' slugs, so two runs never meet. */
  tag: string;
  log: (line: string) => void;
};

export type Question = {
  label: string;
  planted: number | null;
  search: { names: string[]; words: string[] };
  /** The question's made-up meaning (only with Options.meaning). */
  meaning?: string;
  /** The question's meaning, then three made-up rewrites' (only with Options.meaning): four meaning lists. */
  meanings?: string[];
  /** The words of three made-up rewrites (only with Options.rewriteWords): rotations of the question's words. */
  alsoWords?: string[][];
};

export type Loaded = {
  bigId: string;
  smallId: string;
  big: BrainShape;
  small: BrainShape;
  planted: Planted[];
  plantedIds: string[];
  /** The passage that holds each planted fact and has the fact's meaning (only with meaning and passages). */
  plantedPassageIds: (string | null)[];
  smallIds: string[];
  questions: Question[];
};

const BATCH = 5000;

/** Seeded points of 1,024 numbers (mulberry32), so a run with the same seed makes the same meanings. */
function pointMaker(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  };
  return () => Array.from({ length: 1024 }, next);
}

async function loadBrain(
  data: LoadTestData,
  brainId: string,
  shape: BrainShape,
  planted: Planted[],
  log: (line: string) => void,
) {
  const things = moveOutOfP(makeThings(shape), planted);
  const ids = await data.addThings(brainId, things);
  const idOf = (i: number | null) => (i === null ? null : (ids.get(things[i]?.name ?? "") ?? null));
  const made: string[] = [];
  for (let from = 0; from < shape.facts; from += BATCH) {
    const batch: NewFact[] = [];
    for (let i = from; i < Math.min(shape.facts, from + BATCH); i++) {
      const f = makeFact(shape, i);
      const text = factText(shape, i, f.about === null ? null : (things[f.about]?.name ?? null));
      batch.push({
        kind: f.kind,
        about: idOf(f.about),
        to: idOf(f.to),
        relation: f.relation,
        section: f.section,
        statement: text.statement,
        quote: text.quote,
        from: f.from,
        level: f.level,
        trust: f.trust,
      });
    }
    made.push(...(await data.addFacts(brainId, batch)));
    if ((from / BATCH) % 10 === 0)
      log(`  ${Math.min(shape.facts, from + BATCH)} of ${shape.facts} facts`);
  }
  const plantedIds: string[] = [];
  for (const p of planted) {
    const [id] = await data.addFacts(brainId, [
      {
        kind: "fact",
        about: idOf(p.about),
        to: null,
        relation: null,
        section: p.section,
        statement: p.statement,
        quote: p.quote,
        from: p.from,
        level: p.level,
        trust: "checked",
      },
    ]);
    if (!id) throw new Error("a planted fact was not written");
    plantedIds.push(id);
  }
  return { made, plantedIds };
}

/** Makes both Brains. The planted facts and their questions come from the seed alone. */
export async function load(data: LoadTestData, o: Options): Promise<Loaded> {
  const { big, small } = shapesOf(o.facts, o.smallFacts, o.seed);
  const planted = makePlanted(big, o.planted);
  const bigId = await data.makeBrain(`ornek-yuk-buyuk-${o.tag}`, "Örnek Büyük Brain");
  const smallId = await data.makeBrain(`ornek-yuk-kucuk-${o.tag}`, "Örnek Küçük Brain");
  o.log(`big Brain ${bigId}`);
  const b = await loadBrain(data, bigId, big, planted, o.log);
  o.log(`small Brain ${smallId}`);
  const s = await loadBrain(data, smallId, small, [], o.log);
  const questions: Question[] = [
    ...planted.map((p, i) => ({ label: `planted ${i + 1}`, planted: i, search: p.search })),
    ...makeNoMatch(o.noMatch).map((search, i) => ({
      label: `no match ${i + 1}`,
      planted: null,
      search,
    })),
  ];
  const plantedPoints: number[][] = [];
  let plantedPassageIds: (string | null)[] = [];
  if (o.meaning) {
    // Planted facts get a point of their own, and their question a point close to it. The rest are random.
    const point = pointMaker(o.seed);
    for (const [i, id] of b.plantedIds.entries()) {
      const p = point();
      plantedPoints.push(p);
      await data.setMeanings(bigId, [{ id, vector: vectorText(p) }]);
      const q = questions[i];
      const noise = point();
      if (q) q.meaning = vectorText(p.map((x, k) => x + (noise[k] ?? 0) * 0.05));
    }
    for (const q of questions) {
      q.meaning ??= vectorText(point());
      q.meanings = [q.meaning, vectorText(point()), vectorText(point()), vectorText(point())];
      if (o.rewriteWords) {
        const w = q.search.words;
        q.alsoWords = [1, 2, 3].map((n) =>
          [...w.slice(n % Math.max(1, w.length)), ...w.slice(0, n % Math.max(1, w.length))].slice(
            0,
            4,
          ),
        );
      }
    }
    o.log(
      `made-up meanings: ${(await data.giveMeanings(bigId, o.seed)) + (await data.giveMeanings(smallId, o.seed))} facts`,
    );
  }
  if (o.passages) {
    o.log(`passages: ${await data.addPassages(bigId, o.passages, o.meaning === true, o.seed)}`);
    if (o.meaning) {
      // One passage that holds each planted fact takes the fact's own point, so the planted question is near it.
      plantedPassageIds = await data.setPassageMeanings(
        bigId,
        planted.map((p, i) => ({
          statement: p.statement,
          vector: vectorText(plantedPoints[i] ?? []),
        })),
      );
    }
  }
  return {
    bigId,
    smallId,
    big,
    small,
    planted,
    plantedIds: b.plantedIds,
    plantedPassageIds,
    smallIds: s.made,
    questions,
  };
}

export type Timing = {
  label: string;
  runs: { ms: number; over: boolean }[];
  middle: number;
  slowest: number;
  anyOver: boolean;
  /** Facts returned by the first run that finished. */
  ids: string[];
  /** Passage search only: the seconds of each part for each run, and the meaning lists of the first run that finished. */
  parts?: { rule: number; words: number; meaning: number; mix: number }[];
  lists?: string[][];
};

const middleOf = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

/** Each question `runs` times in one Brain. A call that passes the cut counts as the cut. */
export async function timeBrain(
  data: LoadTestData,
  brainId: string,
  questions: Question[],
  o: Pick<Options, "runs" | "cutMs" | "log">,
  kind: "facts" | "passages" = "facts",
): Promise<Timing[]> {
  const out: Timing[] = [];
  for (const q of questions) {
    const runs: Timing["runs"] = [];
    let ids: string[] = [];
    const parts: NonNullable<Timing["parts"]> = [];
    let lists: string[][] = [];
    for (let r = 0; r < o.runs; r++) {
      // The meaning: the question's and its three rewrites' (four lists) when the run has them.
      const meaning = q.meanings ?? q.meaning;
      const search = {
        ...(meaning ? { ...q.search, meaning } : q.search),
        ...(q.alsoWords ? { alsoWords: q.alsoWords } : {}),
      };
      const got =
        kind === "facts"
          ? await data.find(brainId, ASKER, search, o.cutMs)
          : await data.findPParts(
              brainId,
              ASKER,
              {
                ...search,
                words: [
                  ...q.search.words,
                  ...q.search.names.flatMap((n) => n.match(/[\p{L}\p{N}]{4,}/gu) ?? []),
                ],
              },
              o.cutMs,
            );
      runs.push({ ms: got.ms, over: got.over });
      if ("lists" in got && !got.over) {
        parts.push({ rule: got.rule, words: got.words, meaning: got.meaning, mix: got.mix });
        if (lists.length === 0) lists = got.lists;
      }
      const found = "facts" in got ? got.facts : got.passages;
      if (!got.over && ids.length === 0) ids = found.map((f) => f.id);
    }
    const ms = runs.map((r) => (r.over ? o.cutMs : r.ms));
    const t = {
      label: q.label,
      runs,
      middle: middleOf(ms),
      slowest: Math.max(...ms),
      anyOver: runs.some((r) => r.over),
      ids,
      ...(kind === "passages" ? { parts, lists } : {}),
    };
    o.log(
      `  ${q.label}: middle ${show(t.middle, t.anyOver && t.middle >= o.cutMs, o.cutMs)}, slowest ${show(t.slowest, t.anyOver, o.cutMs)}`,
    );
    out.push(t);
  }
  return out;
}

export const show = (ms: number, over: boolean, cutMs: number) =>
  over
    ? `over ${cutMs / 1000} s`
    : ms < 1000
      ? `${ms.toFixed(0)} ms`
      : `${(ms / 1000).toFixed(2)} s`;

/** The rank (1 is best) of each planted fact among the first MAX_FACTS the Answerer keeps. */
export function plantedRanks(
  l: Loaded,
  big: Timing[],
): { rank: number | null; question: string }[] {
  return l.planted.map((_, i) => {
    const t = big[i];
    // The ids come in the fetch's order; the Answerer keeps the first MAX_FACTS (trimFacts does slice(0, MAX_FACTS)).
    const kept = (t?.ids ?? []).slice(0, MAX_FACTS);
    const at = kept.indexOf(l.plantedIds[i] as string);
    return { rank: at < 0 ? null : at + 1, question: `planted ${i + 1}` };
  });
}

export type Seal = {
  smallReturned: number;
  smallNotSmall: number;
  smallInBig: number;
  bigPlantedInSmall: number;
};

/** No question in the small Brain returns a fact of the big one; every id it returned is its own. */
export async function sealCheck(data: LoadTestData, l: Loaded, small: Timing[]): Promise<Seal> {
  const ids = [...new Set(small.flatMap((t) => t.ids))];
  const own = await data.countOf(l.smallId, ids);
  const inBig = await data.countOf(l.bigId, ids);
  const plantedInSmall = await data.countOf(l.smallId, l.plantedIds);
  return {
    smallReturned: ids.length,
    smallNotSmall: ids.length - own,
    smallInBig: inBig,
    bigPlantedInSmall: plantedInSmall,
  };
}

export const wordsToCount = (l: Loaded) => [
  ...l.planted.flatMap((p) => [...p.common, ...p.rare].map((w) => w.word)),
  ...[1, 10, 100, 1000, 10000, 60000].map(wordOfRank),
];

export { MAX_FACTS };
