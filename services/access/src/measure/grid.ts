// The grid of `pnpm engine:measure grid` (task S2): one pass over the saved questions scores every cell of the
// search setting. For each question the sort, the three rewrites and the meaning of all four texts are asked once
// (the only model money); the rank lists (words, each rewrite's words, the words cut to 5 letters, four meaning
// lists) are kept in memory, and each cell mixes them its own way (data/fuse.ts) and scores the source.
// Counts only: no question, answer or source text is printed or written. Pure scoring is in `cellsOf`/`pick`.

import { type Fused, fuse } from "../data/fuse.js";
import { passageWords } from "../work/answerer.js";
import type { LoopDeps } from "../work/run.js";
import { readQuestions, readResults, refusedPath, resultsPathOf, writeYaml } from "./file.js";
import { askerOf, asSource, capStop, meaningStop, ownIds, type Parts, start } from "./run.js";
import { rankOf, type Source } from "./score.js";

type Say = (line: string) => void;

export const WORD_WEIGHTS = [0, 0.25, 0.5, 1] as const;
export const KS = [20, 60] as const;
/** none: the question only. meaning: its three rewrites by meaning too. meaning+words: and by their words. */
export const REWRITES = ["none", "meaning", "meaning+words"] as const;
export const CUTS = [false, true] as const;
/** Places that are counted for passages, and for facts (40 is what the Answerer sends today). */
export const PASSAGE_AT = [5, 20] as const;
export const FACT_AT = [5, 20, 40] as const;
/** The cut word list: each word's first 5 letters. */
export const CUT_TO = 5;
/** Own-words facts found in the packet by today's search with meaning on (batch 14 brief: 147 of 148). */
export const TODAY_OWN_FACTS = 147;

export type Cell = {
  wordWeight: number;
  k: number;
  rewrites: (typeof REWRITES)[number];
  cut: boolean;
};
export const cells = (): Cell[] =>
  WORD_WEIGHTS.flatMap((wordWeight) =>
    KS.flatMap((k) =>
      REWRITES.flatMap((rewrites) => CUTS.map((cut) => ({ wordWeight, k, rewrites, cut }))),
    ),
  );
export const nameOf = (c: Cell) =>
  `w${c.wordWeight} k${c.k} rewrites:${c.rewrites}${c.cut ? " +cut5" : ""}`;

/** Every list of one search, ids best first. */
export type Lists = { words: string[]; also: string[][]; cut: string[]; meanings: string[][] };

/** The mix of one cell. A rewrite that could not be read has no list, so a cell with rewrites then equals the plain one. */
export function mixCell(l: Lists, c: Cell): Fused[] {
  const words = [l.words];
  if (c.rewrites === "meaning+words") words.push(...l.also);
  if (c.cut) words.push(l.cut);
  const meanings = c.rewrites === "none" ? l.meanings.slice(0, 1) : l.meanings;
  return fuse(words, meanings, { wordWeight: c.wordWeight, k: c.k });
}

export type Mode = "own_words" | "reworded";
/** One question's place for the source: the fact (null: not in the list) and the passage (undefined: not scorable). */
export type Place = { fact: number | null; passage: number | null | undefined };
export type Scored = { mode: Mode; places: Place[] };

/** Counts for one cell: found within each place, by mode and together. */
export function count(rows: Scored[], cell: number, kind: "fact" | "passage", at: number) {
  const of = (pick: (r: Scored) => boolean) => {
    const scored = rows.filter((r) => pick(r) && r.places[cell]?.[kind] !== undefined);
    return {
      of: scored.length,
      hit: scored.filter((r) => {
        const p = r.places[cell]?.[kind];
        return p !== null && p !== undefined && p <= at;
      }).length,
    };
  };
  return {
    all: of(() => true),
    own_words: of((r) => r.mode === "own_words"),
    reworded: of((r) => r.mode === "reworded"),
  };
}

/** Fewer lists first, then the weight nearer 0.25, then k 60 (the brief's rule for a tie: the simpler setting). */
const simplicity = (c: Cell) =>
  [
    (c.rewrites === "none" ? 0 : c.rewrites === "meaning" ? 1 : 2) + (c.cut ? 1 : 0),
    Math.abs(c.wordWeight - 0.25),
    c.k === 60 ? 0 : 1,
  ] as const;

/**
 * The cell with the most passages in the best 20 on all questions, provided own-words facts found in the packet
 * (best 40) and own-words passages found in the best 20 do not fall below the plain cell (weight 1, k 60, no
 * rewrites, no cut: today's search). A tie goes to the simpler cell.
 */
export function pick(rows: Scored[], all: Cell[] = cells()) {
  const plain = all.findIndex(
    (c) => c.wordWeight === 1 && c.k === 60 && c.rewrites === "none" && !c.cut,
  );
  const line = {
    // The line the brief names for today's search with meaning on: 147 of 148 own-words facts. The plain cell of
    // this pass is held to it, or to its own count when that is lower.
    fact: Math.min(count(rows, plain, "fact", 40).own_words.hit, TODAY_OWN_FACTS),
    passage: count(rows, plain, "passage", 20).own_words.hit,
  };
  const ok = all
    .map((cell, i) => ({ cell, i }))
    .filter(
      ({ i }) =>
        count(rows, i, "fact", 40).own_words.hit >= line.fact &&
        count(rows, i, "passage", 20).own_words.hit >= line.passage,
    );
  const best = ok
    .map((o) => ({ ...o, top: count(rows, o.i, "passage", 20).all.hit }))
    .sort((a, b) => {
      if (b.top !== a.top) return b.top - a.top;
      const x = simplicity(a.cell);
      const y = simplicity(b.cell);
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    })[0];
  return { plain, line, picked: best?.i ?? null };
}

const quartile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
};

export async function grid(
  parts: Parts,
  loop: LoopDeps,
  input: {
    slug: string;
    file: string;
    level?: number;
    sections?: string[];
    /** False: the question's passage word list is empty (task P2: are the sort's search words still needed?). */
    sortWords?: boolean;
  },
  say: Say,
): Promise<number> {
  const out = resultsPathOf(input.file);
  const refused = refusedPath(out);
  if (refused) {
    say(refused);
    return 1;
  }
  if (!loop.meaning) {
    say(
      "The grid needs search by meaning: set HQ_MEANING_URL and meaning: true in config/search.yaml.",
    );
    return 1;
  }
  const file = readQuestions(input.file);
  const s = await start(parts, loop, input.slug, say);
  if (!s) return 1;
  const asker =
    input.level !== undefined || input.sections
      ? await askerOf(parts, s.brain.id, input.level ?? file.asker.level, input.sections)
      : file.asker;
  const own = await ownIds(parts, s.brain.id, file);
  const all = cells();
  const rows: Scored[] = [];
  const seconds: number[] = [];
  let unread = 0;
  for (const [i, q] of file.questions.entries()) {
    if (s.state.stopped || s.state.meaning) break;
    const began = Date.now();
    const { result } = await s.run({ kind: "sort", question: q.question, rewrites: true });
    if (result?.kind !== "sort" || result.vectors === null) continue;
    seconds.push((Date.now() - began) / 1000);
    if (result.rewrites === 0) unread += 1;
    const facts = await parts.data.factLists(s.brain.id, asker, {
      names: result.sorted.names,
      words: result.sorted.words,
      meaning: result.vectors,
      alsoWords: result.alsoWords,
      cutTo: CUT_TO,
    });
    const passages = await parts.data.passageLists(s.brain.id, asker, {
      words: input.sortWords === false ? [] : passageWords(result.sorted),
      meaning: result.vectors,
      alsoWords: result.alsoWords,
      cutTo: CUT_TO,
    });
    const ids = (l: { id: string }[]) => l.map((x) => x.id);
    const factIds = {
      words: ids(facts.words),
      also: facts.also.map(ids),
      cut: ids(facts.cut),
      meanings: facts.meanings,
    };
    const passageIds = {
      words: ids(passages.words),
      also: passages.also.map(ids),
      cut: ids(passages.cut),
      meanings: passages.meanings,
    };
    const mixedFacts = all.map((c) => mixCell(factIds, c).map((m) => m.id));
    const detail = new Map(
      (await parts.measure.details(s.brain.id, [...new Set(mixedFacts.flat())])).map(
        (d) => [d.id, d] as const,
      ),
    );
    const source = asSource(q);
    const sourcePassage = own.get(q.fact) ?? null;
    const places = all.map<Place>((c, n) => {
      const ranked = (mixedFacts[n] ?? []).map(
        (id): Source => detail.get(id) ?? { id, quote: "", file: "", hash: null },
      );
      const passageOrder = mixCell(passageIds, c).map((m) => m.id);
      const at = sourcePassage === null ? -1 : passageOrder.indexOf(sourcePassage);
      return {
        fact: rankOf(source, ranked, own.has(q.fact))?.rank ?? null,
        passage: sourcePassage === null ? undefined : at < 0 ? null : at + 1,
      };
    });
    rows.push({ mode: q.mode, places });
    if ((i + 1) % 25 === 0) say(`  ${i + 1} of ${file.questions.length} questions scored`);
  }
  const chosen = pick(rows, all);
  const table = all.map((c, n) => ({
    cell: nameOf(c),
    ...c,
    passage: Object.fromEntries(PASSAGE_AT.map((a) => [`best_${a}`, count(rows, n, "passage", a)])),
    fact: Object.fromEntries(FACT_AT.map((a) => [`best_${a}`, count(rows, n, "fact", a)])),
  }));
  const cost = await s.cost();
  const picked = chosen.picked === null ? null : all[chosen.picked];
  await writeYaml(out, {
    ...readResults(out),
    questions_file: input.file,
    grid: {
      asker,
      sort_words: input.sortWords === false ? "off" : "on",
      questions_scored: rows.length,
      rewrites_unreadable: unread,
      plain_cell: nameOf(all[chosen.plain] as Cell),
      plain_own_words_line: chosen.line,
      picked: picked ? nameOf(picked) : null,
      seconds_per_question: {
        middle: quartile(seconds, 0.5),
        slowest: Math.max(0, ...seconds),
      },
      cost_usd: cost,
      ...(s.state.stopped ? { stopped_at_cap: { answered: rows.length } } : {}),
      cells: table,
    },
  });
  const pct = (t: { of: number; hit: number }) => `${t.hit}/${t.of}`;
  say(
    `Grid over ${rows.length} of ${file.questions.length} questions (counts only), sort words ${input.sortWords === false ? "off" : "on"}:`,
  );
  say(
    "cell | passage best 20 all, own, reworded | passage best 5 all | fact best 40 own, reworded",
  );
  for (const [n, c] of all.entries()) {
    const p20 = count(rows, n, "passage", 20);
    const p5 = count(rows, n, "passage", 5);
    const f40 = count(rows, n, "fact", 40);
    say(
      `${n === chosen.picked ? "*" : " "} ${nameOf(c)} | ${pct(p20.all)}, ${pct(p20.own_words)}, ${pct(p20.reworded)} | ${pct(p5.all)} | ${pct(f40.own_words)}, ${pct(f40.reworded)}`,
    );
  }
  say(
    `Plain cell own-words line: facts ${chosen.line.fact}, passages ${chosen.line.passage}. Picked: ${picked ? nameOf(picked) : "none"}. Rewrites unreadable: ${unread}.`,
  );
  say(
    `Seconds a question (sort, rewrites, meaning): middle ${quartile(seconds, 0.5).toFixed(2)}, slowest ${Math.max(0, ...seconds).toFixed(2)}. Money spent: $${cost}. Results: ${out}`,
  );
  if (s.state.meaning) return meaningStop(say, s.state.meaning, rows.length, file.questions.length);
  return s.state.stopped ? capStop(say, s.state.stopped, rows.length, file.questions.length) : 0;
}
