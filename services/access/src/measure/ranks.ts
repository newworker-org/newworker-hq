// `pnpm engine:measure found --no-rewrites` (task D4): where does the right passage sit, when it is missed?
// Free: no model is called. The search is the question's own words (the sort's fallback: passageWords(fallbackSort))
// and its own meaning vector from the meaning server, with the passage mix of config/search.yaml, so its counts are
// lower than found with rewrites. For each saved question the lists are made down to RANK_DEPTH, and the place of the
// source fact's own passage (found's rule: the passage of the source fact, by fact id) is read in
//   - the meaning list, the word list, and the mix as the Answerer makes it (each list cut to its usual depth, so the
//     mix holds at most 200 passages), and the mix of the deep lists (what a second sorting could reach);
// and, with a tag list, the kind of the top passage and the place of the best look-alike of the question's own source.
// The product's own depth and settings do not change: only this measure asks for depth (PassageSearch.depth).
// What is kept per question: ids and places, never a question or a passage text. One file for each run, never over
// an earlier one.

import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { isClosedLife } from "@hq/contracts";
import { dump } from "js-yaml";
import { fuse, MEANING_DEPTH, type Mix } from "../data/fuse.js";
import { PASSAGE_FETCH_CAP } from "../data/passages.js";
import { readWindow } from "../load/time-window.js";
import type { MeaningProvider } from "../model/meaning.js";
import { MEANING_BATCH, vectorText } from "../model/meaning.js";
import { fallbackSort, passageWords } from "../work/answerer.js";
import { chooseNeighbours } from "../work/neighbours.js";
import { PASSAGES_ANSWERED } from "../work/passages.js";
import { readSearchConfig } from "../work/search-config.js";
import { wordsOf } from "../work/search-prep.js";
import { type ExtrasSource, extrasTexts, type Use } from "./extras.js";
import { type Asker, readQuestions, refusedPath } from "./file.js";
import { askerOf, ownIds, type Parts } from "./run.js";
import { TAG_KINDS, type TagKind, type Tags, UNTAGGED } from "./tags.js";

type Say = (line: string) => void;

/** How deep each list is made, and where it is counted. */
export const RANK_DEPTH = 500;
export const RANK_AT = [5, 20, 50, 100, 200, 500] as const;
export const LISTS = ["meaning", "meaning_100", "words", "mix", "mix_deep"] as const;
export type ListName = (typeof LISTS)[number];
export type Kind = TagKind | typeof UNTAGGED;

/** The one-based place of an id in a list, or null (not in it). */
export const placeOf = (list: string[], id: string | null): number | null => {
  if (id === null) return null;
  const i = list.indexOf(id);
  return i < 0 ? null : i + 1;
};

export type QuestionRanks = {
  id: string;
  /** The source fact's own passage. Null: the source has none here, so the question cannot be scored. */
  source_passage: string | null;
  ranks: Record<ListName, number | null>;
  /** With a tag list. */
  top?: Record<ListName, { id: string | null; kind: Kind | null }>;
  /** With a tag list: the best place of a look-alike made from the question's own source file, in each list. */
  own_lookalike?: Record<ListName, number | null>;
  /** With a tag list (task S3): of the best 20 passages of each list, how many are of the question's own source file, how many of a look-alike of it, how many other. */
  best20?: Record<ListName, { own: number; lookalike_of_own: number; other: number }>;
  /** Task R19b, only in a time measure: look-alike papers (any) among the 20 sent, and how many were sent. */
  time?: { lookalikes_in_20: number; sent: number };
  /** Task S20 (m3), only with --neighbours: what the passages next to the best bring. Ids and counts, never text. */
  neighbours?: NeighbourRow;
  /** With --write-sent: the ids of the best 20 of the mix, in order (what the Answerer would send without rewrites). */
  sent?: string[];
  seconds: number;
};

/** Task S20 (m3): what the neighbours of one question's best passages do. */
export type NeighbourRow = {
  /** The ids added after the 20 (neighbours of the best n, not already among the 20), in order. */
  added: string[];
  /** Characters added. */
  chars: number;
  /** The right passage is in (best 5 and their neighbours) / (best 20 and the neighbours of the best n). */
  right_in_5_with_nb: boolean | null;
  right_in_20_with_nb: boolean | null;
  /** The right passage or one of its own two neighbours is in the best 5 / best 20. */
  right_or_nb_in_5: boolean | null;
  right_or_nb_in_20: boolean | null;
  /** With a tag list: look-alikes of the own source among the enlarged set, and how many passages that set holds. */
  enlarged?: { lookalike_of_own: number; sent: number };
};

/** The lists of one question, ids best first. With extras (task S20): the more word lists and meaning lists of the extra texts. */
export type DeepLists = {
  meaning: string[];
  words: string[];
  moreWords?: string[][];
  moreMeanings?: string[][];
};

/**
 * The lists: "meaning", "words" and "mix_deep" from the deep search; "meaning_100" and "mix" from the search as the
 * Answerer asks it (its own depth). With an index the two meaning lists differ: the deep search reads the index
 * further (a larger "ef_search"), so it finds more of the true nearest. "product" left out: the deep lists cut to the
 * usual depths (exact search, where the two are the same).
 */
export function listsOf(
  deep: DeepLists,
  mix: Mix,
  product?: DeepLists,
): Record<ListName, string[]> {
  const ids = (f: { id: string }[]) => f.map((x) => x.id);
  const usual = product ?? {
    words: deep.words.slice(0, PASSAGE_FETCH_CAP),
    meaning: deep.meaning.slice(0, MEANING_DEPTH),
    moreWords: deep.moreWords?.map((l) => l.slice(0, PASSAGE_FETCH_CAP)),
    moreMeanings: deep.moreMeanings?.map((l) => l.slice(0, MEANING_DEPTH)),
  };
  // With no extra text the call is exactly the old one (single lists): nothing changes.
  const mixOf = (l: DeepLists) =>
    l.moreWords || l.moreMeanings
      ? ids(fuse([l.words, ...(l.moreWords ?? [])], [l.meaning, ...(l.moreMeanings ?? [])], mix))
      : ids(fuse(l.words, l.meaning, mix));
  return {
    meaning: deep.meaning,
    meaning_100: usual.meaning,
    words: deep.words,
    mix: mixOf(usual),
    mix_deep: mixOf(deep),
  };
}

export type KindContext = {
  tags: Tags;
  madeFrom: Map<string, string>;
  /** Record of each passage id in the lists. */
  recordOf: Map<string, string>;
  /** The record the source passage belongs to. */
  sourceRecord: string | null;
};

/** Kind of the top passage, and the best place of a look-alike of the own source, in each list. */
export function kindsOf(lists: Record<ListName, string[]>, ctx: KindContext) {
  const top = {} as NonNullable<QuestionRanks["top"]>;
  const own = {} as NonNullable<QuestionRanks["own_lookalike"]>;
  const best20 = {} as NonNullable<QuestionRanks["best20"]>;
  for (const name of LISTS) {
    const list = lists[name];
    const first = list[0] ?? null;
    const rec = first === null ? undefined : ctx.recordOf.get(first);
    top[name] = {
      id: first,
      kind:
        first === null ? null : ((rec === undefined ? undefined : ctx.tags.get(rec)) ?? UNTAGGED),
    };
    const i = list.findIndex((p) => {
      const r = ctx.recordOf.get(p);
      return (
        r !== undefined &&
        ctx.sourceRecord !== null &&
        ctx.tags.get(r) === "look-alike" &&
        ctx.madeFrom.get(r) === ctx.sourceRecord
      );
    });
    own[name] = i < 0 ? null : i + 1;
    const c = { own: 0, lookalike_of_own: 0, other: 0 };
    for (const p of list.slice(0, 20)) {
      const r = ctx.recordOf.get(p);
      if (r !== undefined && r === ctx.sourceRecord) c.own++;
      else if (
        r !== undefined &&
        ctx.tags.get(r) === "look-alike" &&
        ctx.madeFrom.get(r) === ctx.sourceRecord
      )
        c.lookalike_of_own++;
      else c.other++;
    }
    best20[name] = c;
  }
  return { top, own, best20 };
}

/** A look-alike of the own source is above the right passage: it is placed, and the right one is lower or missing. */
export const lookalikeAbove = (right: number | null, look: number | null) =>
  look !== null && (right === null || look < right);

export type Counts = {
  scorable: number;
  /** Right passage in the best N, for each list. */
  within: Record<ListName, Record<string, number>>;
  not_in_500: Record<ListName, number>;
  top_kinds?: Record<ListName, Record<string, number>>;
  own_lookalike_above?: Record<ListName, number>;
  /** Passage places of all questions' best 20, summed: own source file / look-alikes of it / other. */
  best20_kinds?: Record<ListName, { own: number; lookalike_of_own: number; other: number }>;
};

export function countsOf(rows: QuestionRanks[]): Counts {
  const sc = rows.filter((r) => r.source_passage !== null);
  const within = {} as Counts["within"];
  const none = {} as Counts["not_in_500"];
  for (const l of LISTS) {
    within[l] = Object.fromEntries(
      RANK_AT.map((n) => [n, sc.filter((r) => (r.ranks[l] ?? Infinity) <= n).length]),
    );
    none[l] = sc.filter((r) => r.ranks[l] === null || (r.ranks[l] as number) > RANK_DEPTH).length;
  }
  const out: Counts = { scorable: sc.length, within, not_in_500: none };
  if (rows.some((r) => r.top)) {
    const kinds = {} as NonNullable<Counts["top_kinds"]>;
    const above = {} as NonNullable<Counts["own_lookalike_above"]>;
    for (const l of LISTS) {
      kinds[l] = Object.fromEntries([...TAG_KINDS, UNTAGGED].map((k) => [k, 0]));
      above[l] = 0;
      for (const r of rows) {
        const k = r.top?.[l].kind;
        if (k) kinds[l][k] = (kinds[l][k] ?? 0) + 1;
        if (r.source_passage !== null && lookalikeAbove(r.ranks[l], r.own_lookalike?.[l] ?? null))
          above[l] += 1;
      }
    }
    out.top_kinds = kinds;
    out.own_lookalike_above = above;
    const sums = {} as NonNullable<Counts["best20_kinds"]>;
    for (const l of LISTS) {
      sums[l] = { own: 0, lookalike_of_own: 0, other: 0 };
      for (const r of rows) {
        const b = r.best20?.[l];
        if (b) {
          sums[l].own += b.own;
          sums[l].lookalike_of_own += b.lookalike_of_own;
          sums[l].other += b.other;
        }
      }
    }
    out.best20_kinds = sums;
  }
  return out;
}

export const sayCounts = (c: Counts, say: Say) => {
  say(`Right passage (of ${c.scorable} scorable questions), best N:`);
  say(`list | ${RANK_AT.join(" | ")} | not in ${RANK_DEPTH}`);
  for (const l of LISTS)
    say(`${l} | ${RANK_AT.map((n) => c.within[l][n]).join(" | ")} | ${c.not_in_500[l]}`);
  if (c.top_kinds) {
    say("Kind of the top passage (original / look-alike / legislation / untagged):");
    for (const l of LISTS) {
      const k = c.top_kinds[l];
      say(`${l} | ${[...TAG_KINDS, UNTAGGED].map((x) => k[x]).join(" / ")}`);
    }
  }
  if (c.own_lookalike_above) {
    say("A look-alike of the question's own source above the right passage (count):");
    for (const l of LISTS) say(`${l} | ${c.own_lookalike_above[l]}`);
  }
  if (c.best20_kinds) {
    say("The best 20 of every question, summed: own source file / look-alikes of it / other:");
    for (const l of LISTS) {
      const b = c.best20_kinds[l];
      say(`${l} | ${b.own} / ${b.lookalike_of_own} / ${b.other}`);
    }
  }
};

/** Task R19b: the look-alike share of the 20 sent, over the questions with a time word, and the right passage in the 20. */
export function timeSummary(rows: QuestionRanks[]) {
  const t = rows.filter((r) => r.time);
  const sent = t.reduce((n, r) => n + (r.time?.sent ?? 0), 0);
  const look = t.reduce((n, r) => n + (r.time?.lookalikes_in_20 ?? 0), 0);
  const sc = rows.filter((r) => r.source_passage !== null);
  return {
    questions: rows.length,
    scorable: sc.length,
    sent,
    lookalikes_in_20: look,
    lookalike_share_percent: sent === 0 ? null : Math.round((look / sent) * 10000) / 100,
    right_in_20: sc.filter((r) => (r.ranks.mix ?? Infinity) <= PASSAGES_ANSWERED).length,
  };
}

/** Middle and 19 in 20 of the numbers (nearest rank). */
export const quantiles = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  const at = (q: number) =>
    v[Math.min(v.length - 1, Math.max(0, Math.ceil(q * v.length) - 1))] ?? 0;
  return { middle: at(0.5), p95: at(0.95) };
};

/**
 * Task S20: the counts of one run in the form the page asks for: the right passage in the best 5 and 20, the near-copy share
 * of the passages sent (look-alikes of the question's own source; needs a tag list), seconds a question (middle, 19 in 20),
 * and, when the neighbours were asked, what they add. Counts only.
 */
export function summaryOf(rows: QuestionRanks[]) {
  const sc = rows.filter((r) => r.source_passage !== null);
  const within = (n: number) => sc.filter((r) => (r.ranks.mix ?? Infinity) <= n).length;
  const tagged = rows.filter((r) => r.best20);
  const look = tagged.reduce((a, r) => a + (r.best20?.mix.lookalike_of_own ?? 0), 0);
  const sent = tagged.reduce(
    (a, r) =>
      a + (r.best20 ? r.best20.mix.own + r.best20.mix.lookalike_of_own + r.best20.mix.other : 0),
    0,
  );
  const pct = (a: number, b: number) => (b === 0 ? null : Math.round((a / b) * 10000) / 100);
  const out: Record<string, unknown> = {
    scorable: sc.length,
    right_in_5: within(5),
    right_in_20: within(20),
    near_copy_share: tagged.length
      ? { lookalike_of_own: look, sent, percent: pct(look, sent) }
      : null,
    seconds_a_question: quantiles(rows.map((r) => r.seconds)),
  };
  const nb = rows.filter((r) => r.neighbours);
  if (nb.length > 0) {
    const count = (f: (n: NeighbourRow) => boolean | null) =>
      sc.filter((r) => r.neighbours && f(r.neighbours) === true).length;
    const chars = nb.map((r) => (r.neighbours as NeighbourRow).chars);
    const enlarged = nb.filter((r) => r.neighbours?.enlarged);
    const eLook = enlarged.reduce((a, r) => a + (r.neighbours?.enlarged?.lookalike_of_own ?? 0), 0);
    const eSent = enlarged.reduce((a, r) => a + (r.neighbours?.enlarged?.sent ?? 0), 0);
    out.neighbours = {
      right_in_5_with_nb: count((x) => x.right_in_5_with_nb),
      right_in_20_with_nb: count((x) => x.right_in_20_with_nb),
      right_or_nb_in_5: count((x) => x.right_or_nb_in_5),
      right_or_nb_in_20: count((x) => x.right_or_nb_in_20),
      chars_added: {
        middle: quantiles(chars).middle,
        mean: Math.round(chars.reduce((a, c) => a + c, 0) / chars.length),
      },
      near_copy_share_enlarged: enlarged.length
        ? { lookalike_of_own: eLook, sent: eSent, percent: pct(eLook, eSent) }
        : null,
    };
  }
  return out;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

/** A label fit for a file name. Left out: the time. */
export const labelOf = (label: string | undefined, now: Date = new Date()) => {
  const l = label ?? now.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "");
  if (!/^[A-Za-z0-9_.-]{1,60}$/.test(l))
    throw new Error("the label may hold letters, digits, _ . - only");
  return l;
};
export const ranksPathOf = (questions: string, label: string) =>
  `${questions.replace(/\.ya?ml$/i, "")}.ranks.${label}.yaml`;

export async function ranks(
  parts: Parts,
  meaning: MeaningProvider,
  input: {
    slug: string;
    file: string;
    level?: number;
    sections?: string[];
    tags?: { kinds: Tags; madeFrom: Map<string, string> } | null;
    label?: string;
    mix?: Mix;
    /** Task O1: the lift strength b (0 = off). */
    ownerB?: number;
    /**
     * Task R19b: a time measure. Defined (0 = off arm): only the questions with a time word are ranked (chosen by code, no
     * paid label), the date lift of this strength is put on the mix, and each row says how many look-alikes are in the 20.
     */
    timeB?: number;
    /** Task R19b, a stress test: every question is ranked, and read as if it said "en son" (newest first). */
    timeAll?: boolean;
    /** Task P11: write each question's best 20 ids (`sent`) into its row. Off: the file is as it was. */
    writeSent?: boolean;
    /** Task S20 (m3): the n best bring their neighbours (0 = measure the base with the same summary). Undefined: not asked. */
    neighbours?: number;
    /** Task S20 (m1): the saved rewrites and made-up answers of the questions, and which of them are searched. */
    extras?: { source: ExtrasSource; use: Use };
  },
  say: Say,
): Promise<number> {
  const label = labelOf(input.label);
  const out = ranksPathOf(input.file, label);
  const refused = refusedPath(out);
  if (refused) {
    say(refused);
    return 1;
  }
  // Before any search: a file of an earlier run is never written over, and a run must not end after minutes on that.
  if (existsSync(out)) {
    say(
      `${out} is there already, from an earlier run. Pass another --label. Nothing was searched.`,
    );
    return 1;
  }
  const brain = await parts.data.brainBySlug(input.slug);
  if (!brain || isClosedLife(brain.life)) {
    say(`There is no open Brain "${input.slug}".`);
    return 1;
  }
  const file = readQuestions(input.file);
  if (input.timeB !== undefined && !input.timeAll)
    file.questions = file.questions.filter((q) => readWindow(q.question) !== null);
  const asker: Asker =
    input.level !== undefined || input.sections
      ? await askerOf(parts, brain.id, input.level ?? file.asker.level, input.sections)
      : file.asker;
  const own = await ownIds(parts, brain.id, file);
  const mix = input.mix ?? readSearchConfig().passages;
  // The question's own meaning, for all questions, a few at a time. Nothing but the numbers is kept.
  const vectors: string[] = [];
  const texts = file.questions.map((q) => q.question.slice(0, 4000));
  for (let i = 0; i < texts.length; i += MEANING_BATCH) {
    const got = await meaning.embed(texts.slice(i, i + MEANING_BATCH));
    vectors.push(...got.vectors.map(vectorText));
  }
  // Task S20: the extra texts of each question (saved rewrites and/or made-up answer) and their numbers. Free (meaning server).
  const extraTexts = file.questions.map((q) =>
    input.extras ? extrasTexts(input.extras.source, q.id, input.extras.use) : [],
  );
  const extraVectors: string[][] = extraTexts.map(() => []);
  if (input.extras) {
    const flat = extraTexts.flatMap((t, qi) => t.map((text) => ({ qi, text })));
    for (let i = 0; i < flat.length; i += MEANING_BATCH) {
      const chunk = flat.slice(i, i + MEANING_BATCH);
      const got = await meaning.embed(chunk.map((c) => c.text.slice(0, 4000)));
      for (const [j, v] of got.vectors.entries())
        extraVectors[(chunk[j] as { qi: number }).qi]?.push(vectorText(v));
    }
  }
  const rows: QuestionRanks[] = [];
  const seconds: number[] = [];
  let shortest = Number.POSITIVE_INFINITY;
  let fallbacks = 0;
  const paths: Record<string, number> = {};
  let exactCheck: { overlap: number; of: number } | null = null;
  for (const [i, q] of file.questions.entries()) {
    const began = Date.now();
    const more = extraVectors[i] ?? [];
    const search = {
      words: passageWords(fallbackSort(q.question)),
      meaning: more.length > 0 ? [vectors[i] as string, ...more] : (vectors[i] as string),
      ...(more.length > 0 ? { alsoWords: (extraTexts[i] ?? []).map((t) => wordsOf(t)) } : {}),
      depth: RANK_DEPTH,
    };
    const lists = await parts.data.passageLists(brain.id, asker, search);
    const deep: DeepLists = {
      meaning: lists.meanings[0] ?? [],
      words: lists.words.map((p) => p.id),
      ...(more.length > 0
        ? {
            moreWords: lists.also.map((l) => l.map((p) => p.id)),
            moreMeanings: lists.meanings.slice(1),
          }
        : {}),
    };
    shortest = Math.min(shortest, deep.meaning.length);
    fallbacks += lists.fallbacks;
    paths[lists.meaningPath] = (paths[lists.meaningPath] ?? 0) + 1;
    // One question, once: the index list against the exact list, same depth.
    if (exactCheck === null && lists.meaningPath === "index") {
      const exact = await parts.data.passageLists(brain.id, asker, {
        ...search,
        words: [],
        scan: { exactUnder: Number.POSITIVE_INFINITY },
      });
      const e = new Set(exact.meanings[0] ?? []);
      exactCheck = { overlap: deep.meaning.filter((id) => e.has(id)).length, of: e.size };
    }
    // As the Answerer asks it (no depth): with an index its lists are not the deep search's first 100.
    const usual =
      lists.meaningPath === "index"
        ? await parts.data.passageLists(brain.id, asker, { ...search, depth: undefined })
        : null;
    const four = listsOf(
      deep,
      mix,
      usual
        ? {
            meaning: usual.meanings[0] ?? [],
            words: usual.words.map((p) => p.id),
            ...(more.length > 0
              ? {
                  moreWords: usual.also.map((l) => l.map((p) => p.id)),
                  moreMeanings: usual.meanings.slice(1),
                }
              : {}),
          }
        : undefined,
    );
    if ((input.ownerB ?? 0) > 0 || (input.timeB ?? 0) > 0) {
      const ownerSearch = { question: q.question, b: input.ownerB as number };
      const usualLists = usual
        ? { meaning: usual.meanings[0] ?? [], words: usual.words.map((p) => p.id) }
        : {
            words: deep.words.slice(0, PASSAGE_FETCH_CAP),
            meaning: deep.meaning.slice(0, MEANING_DEPTH),
          };
      const timeSearch = {
        question: input.timeAll ? `en son ${q.question}` : q.question,
        b: input.timeB ?? 0,
      };
      const lift = async (l: DeepLists) => {
        const owned = await parts.data.ownerLifted(
          brain.id,
          fuse(l.words, l.meaning, mix),
          (input.ownerB ?? 0) > 0 ? ownerSearch : undefined,
        );
        return (await parts.data.timeLifted(brain.id, owned, timeSearch)).list.map((x) => x.id);
      };
      four.mix = await lift(usualLists);
      four.mix_deep = await lift(deep);
    }
    const source = own.get(q.fact) ?? null;
    const row: QuestionRanks = {
      id: q.id,
      source_passage: source,
      ranks: {
        meaning: placeOf(four.meaning, source),
        meaning_100: placeOf(four.meaning_100, source),
        words: placeOf(four.words, source),
        mix: placeOf(four.mix, source),
        mix_deep: placeOf(four.mix_deep, source),
      },
      seconds: 0,
    };
    if (input.writeSent) row.sent = four.mix.slice(0, PASSAGES_ANSWERED);
    if (input.tags) {
      const ids = [...new Set([...LISTS.flatMap((l) => four[l]), ...(source ? [source] : [])])];
      const recordOf = await parts.measure.recordsOfPassages(brain.id, ids);
      const k = kindsOf(four, {
        tags: input.tags.kinds,
        madeFrom: input.tags.madeFrom,
        recordOf,
        sourceRecord: source === null ? null : (recordOf.get(source) ?? null),
      });
      row.top = k.top;
      row.own_lookalike = k.own;
      row.best20 = k.best20;
    }
    if (input.timeB !== undefined && input.tags) {
      const sent = four.mix.slice(0, PASSAGES_ANSWERED);
      const recs = await parts.measure.recordsOfPassages(brain.id, sent);
      row.time = {
        sent: sent.length,
        lookalikes_in_20: sent.filter((id) => {
          const r = recs.get(id);
          return r !== undefined && input.tags?.kinds.get(r) === "look-alike";
        }).length,
      };
    }
    if (input.neighbours !== undefined) {
      const best = four.mix.slice(0, PASSAGES_ANSWERED);
      const n = input.neighbours;
      const found = await parts.data.passageNeighbours(brain.id, asker, [
        ...best,
        ...(source !== null && !best.includes(source) ? [source] : []),
      ]);
      const asNb = (xs: { passage: { id: string } }[]) => xs.map((x) => x.passage.id);
      const added = n > 0 ? chooseNeighbours(found, best, n, new Set(best)) : [];
      const around5 = new Set([
        ...best.slice(0, 5),
        ...asNb(chooseNeighbours(found, best, 5, new Set())),
      ]);
      const around20 = new Set([...best, ...asNb(added)]);
      const own2 = new Set(found.filter((f) => f.of === source).map((f) => f.passage.id));
      const nearRight = (k: number) =>
        source === null ? null : best.slice(0, k).some((id) => id === source || own2.has(id));
      row.neighbours = {
        added: asNb(added),
        chars: added.reduce((a, x) => a + x.passage.body.length, 0),
        right_in_5_with_nb: source === null ? null : around5.has(source),
        right_in_20_with_nb: source === null ? null : around20.has(source),
        right_or_nb_in_5: nearRight(5),
        right_or_nb_in_20: nearRight(20),
      };
      if (input.tags && source !== null) {
        const tagRecs = await parts.measure.recordsOfPassages(brain.id, [source]);
        const srcRec = tagRecs.get(source) ?? null;
        const isOwnLook = (rec: string) =>
          srcRec !== null &&
          input.tags?.kinds.get(rec) === "look-alike" &&
          input.tags.madeFrom.get(rec) === srcRec;
        row.neighbours.enlarged = {
          lookalike_of_own:
            (row.best20?.mix.lookalike_of_own ?? 0) +
            added.filter((x) => isOwnLook(x.passage.recordId)).length,
          sent: best.length + added.length,
        };
      }
    }
    row.seconds = (Date.now() - began) / 1000;
    seconds.push(row.seconds);
    rows.push(row);
    if ((i + 1) % 25 === 0) say(`  ${i + 1} of ${file.questions.length} questions ranked`);
  }
  const counts = countsOf(rows);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(
    out,
    dump(
      {
        label,
        questions_file: input.file,
        brain: input.slug,
        asker,
        rewrites: "off",
        depth: RANK_DEPTH,
        mix,
        owner_lift: input.ownerB ?? 0,
        ...(input.timeB === undefined
          ? {}
          : { time_lift: input.timeB, time_summary: timeSummary(rows) }),
        meaning_path: paths,
        shortest_meaning_list: Number.isFinite(shortest) ? shortest : null,
        index_fallbacks: fallbacks,
        index_vs_exact_first_question: exactCheck,
        seconds_a_question: { middle: median(seconds), slowest: Math.max(0, ...seconds) },
        counts,
        ...(input.neighbours !== undefined || input.extras
          ? {
              neighbours: input.neighbours ?? null,
              extras: input.extras
                ? {
                    use: input.extras.use,
                    questions_without_extras: extraTexts.filter((t) => t.length === 0).length,
                  }
                : null,
              summary: summaryOf(rows),
            }
          : {}),
        results: rows,
      },
      { lineWidth: -1, noRefs: true },
    ),
    // "wx": a file of an earlier run is never written over.
    { mode: 0o600, flag: "wx" },
  );
  say(
    `Ranks, no rewrites (free, lower than found with rewrites), ${rows.length} questions, depth ${RANK_DEPTH}:`,
  );
  sayCounts(counts, say);
  if (input.timeB !== undefined)
    say(`Time measure, time_lift ${input.timeB}: ${JSON.stringify(timeSummary(rows))}`);
  say(
    `Meaning list: ${JSON.stringify(paths)}, shortest list ${Number.isFinite(shortest) ? shortest : "none"}, made again exactly ${fallbacks}.`,
  );
  if (exactCheck)
    say(
      `First question, index list against the exact list: ${exactCheck.overlap} of ${exactCheck.of} the same.`,
    );
  say(
    `Seconds a question: middle ${median(seconds).toFixed(2)}, slowest ${Math.max(0, ...seconds).toFixed(2)}.`,
  );
  if (input.neighbours !== undefined || input.extras)
    say(`Summary (task S20): ${JSON.stringify(summaryOf(rows))}`);
  say(`Results kept in ${out}`);
  return 0;
}
