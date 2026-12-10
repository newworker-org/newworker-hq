// `pnpm engine:measure index` (task I1): how well does the meaning index read, and what does it cost? Free: no model.
// For each saved question (its own words, its own meaning vector, no rewrites) the search is made for each setting of
// the index read (ef_search) and each list length (depth), and the place of the source fact's own passage is read in
// the meaning list and in the mix, at several word weights. Beside them the exact list (no index) is the ceiling, and
// each index list is held against it (how many of its first `depth` the exact list also has). Seconds are those of the
// whole passage search (visible ids, word lists, meaning list), middle and 19 in 20. What is kept per question:
// places and seconds, never a question or a passage text. One file for each run, never over an earlier one.

import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { isClosedLife } from "@hq/contracts";
import { CORE_SCHEMA, dump, load } from "js-yaml";
import { fuse } from "../data/fuse.js";
import { INDEX_EF_SEARCH } from "../data/passages.js";
import type { MeaningProvider } from "../model/meaning.js";
import { MEANING_BATCH, vectorText } from "../model/meaning.js";
import { fallbackSort, passageWords } from "../work/answerer.js";
import { readSearchConfig } from "../work/search-config.js";
import { type Asker, readQuestions, refusedPath } from "./file.js";
import {
  changedWords,
  holdsAny,
  mixRow,
  nameWords,
  type SplitRow,
  splitCounts,
  splitLines,
} from "./index-split.js";
import { labelOf, placeOf } from "./ranks.js";
import { askerOf, ownIds, type Parts } from "./run.js";
import type { Tags } from "./tags.js";

type Say = (line: string) => void;

export const INDEX_AT = [5, 20, 100] as const;
export const EXACT_DEPTH = 500;

/** One way to read: "exact" (no index) or the index at this ef_search, with lists this long. */
export type Setting = { ef: number | "exact"; depth: number };
export const nameOf = (s: Setting) => `${s.ef === "exact" ? "exact" : `ef${s.ef}`}/len${s.depth}`;

/**
 * The settings to run. The index reads at least as far as the list is long (the product's own rule), so an ef_search
 * below the length is the same read as an ef_search at the length: that one is run once. "exact" is run at the first
 * length only (its lists at a longer length are a cut of the 500 long exact list, which every run makes anyway).
 */
export function settingsOf(efs: number[], depths: number[], exact: boolean): Setting[] {
  const out: Setting[] = [];
  const seen = new Set<string>();
  for (const depth of depths) {
    for (const ef of efs) {
      const eff = Math.max(ef, depth);
      const s: Setting = { ef: eff, depth };
      if (!seen.has(nameOf(s))) {
        seen.add(nameOf(s));
        out.push(s);
      }
    }
  }
  if (exact) out.push({ ef: "exact", depth: depths[0] ?? 100 });
  return out;
}

export const middle = (xs: number[]) =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
/** The time 19 in 20 of the questions stay under (nearest rank). */
export const p95 = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? 0 : (s[Math.max(0, Math.ceil(s.length * 0.95) - 1)] as number);
};
const mean = (xs: number[]) => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);

export type Row = {
  /** The source fact's own passage; null: no passage here, the question is not scored. */
  scored: boolean;
  meaning: number | null;
  words: number | null;
  /** The place in the mix at each word weight (key: the weight). */
  mix: Record<string, number | null>;
  /** How many of the index list's first `depth` the exact list also holds. */
  overlap: number | null;
  seconds: number;
};

export type Summary = {
  setting: string;
  /** Of the scored questions: the right passage in the best N. */
  meaning: Record<string, number>;
  mix: Record<string, Record<string, number>>;
  overlap_mean: number | null;
  seconds: { middle: number; p95: number; slowest: number };
  path: string;
};

const within = (xs: (number | null)[], n: number) => xs.filter((x) => x !== null && x <= n).length;

export function summarise(name: string, rows: Row[], weights: number[], path: string): Summary {
  const sc = rows.filter((r) => r.scored);
  const at = (f: (r: Row) => number | null) =>
    Object.fromEntries(INDEX_AT.map((n) => [n, within(sc.map(f), n)]));
  const ov = rows.map((r) => r.overlap).filter((x): x is number => x !== null);
  const secs = rows.map((r) => r.seconds);
  return {
    setting: name,
    meaning: at((r) => r.meaning),
    mix: Object.fromEntries(weights.map((w) => [String(w), at((r) => r.mix[String(w)] ?? null)])),
    overlap_mean: ov.length === 0 ? null : Number(mean(ov).toFixed(4)),
    seconds: {
      middle: Number(middle(secs).toFixed(3)),
      p95: Number(p95(secs).toFixed(3)),
      slowest: Number(Math.max(0, ...secs).toFixed(3)),
    },
    path,
  };
}

export const indexPathOf = (questions: string, label: string) =>
  `${questions.replace(/\.ya?ml$/i, "")}.index.${label}.yaml`;

export async function indexRead(
  parts: Parts,
  meaning: MeaningProvider,
  input: {
    slug: string;
    file: string;
    level?: number;
    sections?: string[];
    label?: string;
    efs: number[];
    depths: number[];
    weights: number[];
    exact: boolean;
  },
  say: Say,
): Promise<number> {
  const label = labelOf(input.label);
  const out = indexPathOf(input.file, label);
  const refused = refusedPath(out);
  if (refused) {
    say(refused);
    return 1;
  }
  const brain = await parts.data.brainBySlug(input.slug);
  if (!brain || isClosedLife(brain.life)) {
    say(`There is no open Brain "${input.slug}".`);
    return 1;
  }
  const file = readQuestions(input.file);
  const asker: Asker =
    input.level !== undefined || input.sections
      ? await askerOf(parts, brain.id, input.level ?? file.asker.level, input.sections)
      : file.asker;
  const own = await ownIds(parts, brain.id, file);
  const k = readSearchConfig().passages.k;
  const vectors: string[] = [];
  const texts = file.questions.map((q) => q.question.slice(0, 4000));
  for (let i = 0; i < texts.length; i += MEANING_BATCH) {
    const got = await meaning.embed(texts.slice(i, i + MEANING_BATCH));
    vectors.push(...got.vectors.map(vectorText));
  }
  const words = file.questions.map((q) => passageWords(fallbackSort(q.question)));
  const sources = file.questions.map((q) => own.get(q.fact) ?? null);
  const many = file.questions.length;
  // The ceiling: the exact meaning list, 500 deep, for every question. Also its seconds.
  const exactLists: string[][] = [];
  const exactSecs: number[] = [];
  for (let i = 0; i < many; i++) {
    const t0 = Date.now();
    const l = await parts.data.passageLists(brain.id, asker, {
      words: [],
      meaning: vectors[i] as string,
      depth: EXACT_DEPTH,
      scan: { exactUnder: Number.POSITIVE_INFINITY },
    });
    exactSecs.push((Date.now() - t0) / 1000);
    exactLists.push(l.meanings[0] ?? []);
  }
  say(
    `Exact lists made for ${many} questions (${Math.round(exactSecs.reduce((a, b) => a + b, 0))} s in all).`,
  );
  const settings = settingsOf(input.efs, input.depths, input.exact);
  const summaries: Summary[] = [];
  const perQuestion: Record<string, Row[]> = {};
  let exactFor: Summary | null = null;
  const ceilingRows: Row[] = exactLists.map((l, i) => ({
    scored: sources[i] !== null,
    meaning: placeOf(l, sources[i] ?? null),
    words: null,
    mix: {},
    overlap: 1,
    seconds: exactSecs[i] as number,
  }));
  exactFor = summarise("exact-ceiling/len500", ceilingRows, [], "exact");
  // Meaning of the exact list alone at lengths 5/20/100 is read from the ceiling rows above.
  summaries.push(exactFor);
  const overlapAt = (idx: string[], exact: string[], depth: number) => {
    const e = new Set(exact.slice(0, depth));
    return e.size === 0 ? 1 : idx.slice(0, depth).filter((id) => e.has(id)).length / e.size;
  };
  for (const s of settings) {
    const rows: Row[] = [];
    const paths: Record<string, number> = {};
    for (let i = 0; i < many; i++) {
      const t0 = Date.now();
      const lists = await parts.data.passageLists(brain.id, asker, {
        words: words[i] as string[],
        meaning: vectors[i] as string,
        depth: s.depth,
        scan: s.ef === "exact" ? { exactUnder: Number.POSITIVE_INFINITY } : { efSearch: s.ef },
      });
      const seconds = (Date.now() - t0) / 1000;
      paths[lists.meaningPath] = (paths[lists.meaningPath] ?? 0) + 1;
      const m = lists.meanings[0] ?? [];
      const w = lists.words.map((p) => p.id);
      const src = sources[i] ?? null;
      const mix: Record<string, number | null> = {};
      for (const wt of input.weights)
        mix[String(wt)] = placeOf(
          fuse(w, m, { wordWeight: wt, k }).map((x) => x.id),
          src,
        );
      rows.push({
        scored: src !== null,
        meaning: placeOf(m, src),
        words: placeOf(w, src),
        mix,
        overlap: overlapAt(m, exactLists[i] as string[], s.depth),
        seconds,
      });
      if ((i + 1) % 50 === 0) say(`  ${nameOf(s)}: ${i + 1} of ${many}`);
    }
    perQuestion[nameOf(s)] = rows;
    const sum = summarise(nameOf(s), rows, input.weights, JSON.stringify(paths));
    summaries.push(sum);
    say(
      `${nameOf(s)} | meaning ${INDEX_AT.map((n) => sum.meaning[n]).join("/")} | mix(w=1) ${INDEX_AT.map((n) => sum.mix["1"]?.[n] ?? "-").join("/")} | overlap ${sum.overlap_mean} | s ${sum.seconds.middle}/${sum.seconds.p95} | ${sum.path}`,
    );
  }
  // The index's mean overlap with the exact list at the product's own setting: a fall at a larger size shows here.
  const product = summaries.find((x) => x.setting === nameOf({ ef: INDEX_EF_SEARCH, depth: 100 }));
  if (product?.overlap_mean != null)
    say(
      `Index overlap with the exact list at ef_search ${INDEX_EF_SEARCH}, length 100: mean ${product.overlap_mean}.`,
    );
  await mkdir(dirname(out), { recursive: true });
  await writeFile(
    out,
    dump(
      {
        label,
        questions_file: input.file,
        brain: input.slug,
        asker,
        mix_k: k,
        product_ef_search: INDEX_EF_SEARCH,
        scored: ceilingRows.filter((r) => r.scored).length,
        summaries,
        per_question: perQuestion,
        exact_ceiling: ceilingRows,
      },
      { lineWidth: -1, noRefs: true },
    ),
    { mode: 0o600, flag: "wx" },
  );
  say(
    `Exact (ceiling), meaning list alone: best ${INDEX_AT.join("/")} = ${INDEX_AT.map((n) => exactFor?.meaning[n]).join("/")} of ${ceilingRows.filter((r) => r.scored).length}`,
  );
  say(`Results kept in ${out}`);
  return 0;
}

/** The split by code (point 5 of the task): see index-split.ts. One mix, one setting, counts only. */
export async function indexSplit(
  parts: Parts,
  meaning: MeaningProvider,
  input: {
    slug: string;
    file: string;
    level?: number;
    sections?: string[];
    tags: { kinds: Tags; madeFrom: Map<string, string> };
    settings: Setting[];
    weight: number;
    /** A flags file written by an earlier split on the big Brain (its look-alikes are the ones that say what changed). */
    flagsFrom?: string;
    /** Where to write the flags (question id, changed, names file). Counts only. */
    flagsOut?: string;
  },
  say: Say,
): Promise<number> {
  const brain = await parts.data.brainBySlug(input.slug);
  if (!brain || isClosedLife(brain.life)) {
    say(`There is no open Brain "${input.slug}".`);
    return 1;
  }
  const file = readQuestions(input.file);
  const asker: Asker =
    input.level !== undefined || input.sections
      ? await askerOf(parts, brain.id, input.level ?? file.asker.level, input.sections)
      : file.asker;
  const own = await ownIds(parts, brain.id, file);
  const k = readSearchConfig().passages.k;
  const vectors: string[] = [];
  const texts = file.questions.map((q) => q.question.slice(0, 4000));
  for (let i = 0; i < texts.length; i += MEANING_BATCH) {
    const got = await meaning.embed(texts.slice(i, i + MEANING_BATCH));
    vectors.push(...got.vectors.map(vectorText));
  }
  // Refused or already there: say so before the run, not after it.
  if (input.flagsOut) {
    const refused = refusedPath(input.flagsOut);
    if (refused) {
      say(refused);
      return 1;
    }
    if (existsSync(input.flagsOut)) {
      say(`${input.flagsOut} is there already; nothing was run. Give another name.`);
      return 1;
    }
  }
  const flagsIn = input.flagsFrom
    ? (load(readFileSync(input.flagsFrom, "utf8"), { schema: CORE_SCHEMA }) as Record<
        string,
        { changed: boolean; namesFile: boolean }
      >)
    : null;
  if (flagsIn) {
    const missing = file.questions.filter((q) => flagsIn[q.id] === undefined).length;
    say(
      `Flags read for ${file.questions.length - missing} of ${file.questions.length} questions; ${missing} missing (counted as naming nothing).`,
    );
  }
  const flagsKept: Record<string, { changed: boolean; namesFile: boolean }> = {};
  const sourceIds = [...own.values()].filter((x): x is string => x !== null);
  const recOfSource = await parts.measure.recordsOfPassages(brain.id, sourceIds);
  // The words each source record's look-alikes changed.
  const sourceRecords = [...new Set(recOfSource.values())];
  const lookOf = new Map<string, string[]>();
  for (const [lr, orig] of input.tags.madeFrom) lookOf.set(orig, [...(lookOf.get(orig) ?? []), lr]);
  const need = [
    ...new Set([...sourceRecords, ...sourceRecords.flatMap((r) => lookOf.get(r) ?? [])]),
  ];
  const text = await parts.measure.textsOfRecords(brain.id, need);
  const changedOf = new Map(
    sourceRecords.map((r) => [
      r,
      changedWords(
        text.get(r) ?? "",
        (lookOf.get(r) ?? []).map((l) => text.get(l) ?? ""),
      ),
    ]),
  );
  const withLook = sourceRecords.filter((r) => (lookOf.get(r) ?? []).length > 0).length;
  say(`Source records ${sourceRecords.length}, of them with a look-alike ${withLook}.`);
  for (const s of input.settings) {
    const rows: SplitRow[] = [];
    for (const [i, q] of file.questions.entries()) {
      const lists = await parts.data.passageLists(brain.id, asker, {
        words: passageWords(fallbackSort(q.question)),
        meaning: vectors[i] as string,
        depth: s.depth,
        scan: s.ef === "exact" ? { exactUnder: Number.POSITIVE_INFINITY } : { efSearch: s.ef },
      });
      const w = lists.words.map((p) => p.id);
      const m = lists.meanings[0] ?? [];
      const src = own.get(q.fact) ?? null;
      const ids = [...new Set([...w, ...m, ...(src ? [src] : [])])];
      const recordOf = await parts.measure.recordsOfPassages(brain.id, ids);
      const srcRecord = src === null ? null : (recordOf.get(src) ?? null);
      const row = mixRow(
        w,
        m,
        { wordWeight: input.weight, k },
        src,
        srcRecord,
        recordOf,
        input.tags,
      );
      const flag = {
        changed: flagsIn
          ? (flagsIn[q.id]?.changed ?? false)
          : srcRecord !== null && holdsAny(q.question, changedOf.get(srcRecord) ?? new Set()),
        namesFile: flagsIn
          ? (flagsIn[q.id]?.namesFile ?? false)
          : holdsAny(q.question, nameWords(q.file)),
      };
      flagsKept[q.id] = flag;
      rows.push({
        mix: row.place,
        scored: src !== null,
        ...flag,
        lookalikeAbove: row.lookalikeAbove,
      });
    }
    const c = splitCounts(rows);
    say(`Split at ${nameOf(s)}, word weight ${input.weight}:`);
    for (const l of splitLines(c)) say(l);
    say(JSON.stringify(c));
  }
  if (input.flagsOut) {
    await writeFile(input.flagsOut, dump(flagsKept, { lineWidth: -1 }), {
      mode: 0o600,
      flag: "wx",
    });
    say(`Flags (a true or false for each question id, no text) kept in ${input.flagsOut}`);
  }
  return 0;
}
