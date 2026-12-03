// `pnpm engine:split` (task P11): does the question split put the right passage into the best 20 more often? Two stages.
//   sort   (paid, inside an open run): the small model sorts each question with the parts paragraph on (job "sort"),
//          and, for every 4th question, again with it off, for the seconds. Written to a file in an "exam" folder.
//   search (free): from that file, each question is searched at one Brain two ways: the whole question alone (off), and
//          the whole question with each part searched at the same moment, the 20 made by the fixed share (on). Only the
//          sort is shared, so only the split differs. The base is the D4 base (no rewrites), as the other measures.
// What is kept: ids, places and counts, never a question, a part or a passage text.

import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { CORE_SCHEMA, dump, load } from "js-yaml";
import type { PassageSearch } from "../data/passages.js";
import { MEANING_BATCH, type MeaningProvider, vectorText } from "../model/meaning.js";
import { passageWords, type Sorted } from "../work/answerer.js";
import { searchWithSplit, usableParts } from "../work/join-split.js";
import { PASSAGES_ANSWERED } from "../work/passages.js";
import type { LoopDeps } from "../work/run.js";
import { readSearchConfig } from "../work/search-config.js";
import { wordsOf } from "../work/search-prep.js";
import { readQuestions, refusedPath } from "./file.js";
import { readFlags, spread } from "./resort.js";
import { ownIds, type Parts, start } from "./run.js";

type Say = (line: string) => void;
export type SortRow = {
  id: string;
  sorted: Sorted;
  /** Milliseconds of the sort call with the parts paragraph on. */
  sort_on_ms: number;
  /** Milliseconds of the same question's sort with it off (every 4th question). */
  sort_off_ms?: number;
};

export async function splitSort(
  parts: Parts,
  loop: LoopDeps,
  input: { slug: string; file: string; out: string; go: boolean },
  say: Say,
): Promise<number> {
  const refused = refusedPath(input.out) ?? refusedPath(input.file);
  if (refused) {
    say(refused);
    return 1;
  }
  const file = readQuestions(input.file);
  say(
    `Sort stage: ${file.questions.length} questions, every 4th also with the split off (for the seconds).`,
  );
  if (!input.go) {
    say("No call was made. Add --go (it needs an open run).");
    return 0;
  }
  const base = readSearchConfig();
  const on = await start(
    parts,
    { ...loop, meaning: null, search: { ...base, questionSplit: true } },
    input.slug,
    say,
  );
  const off = await start(
    parts,
    { ...loop, meaning: null, search: { ...base, questionSplit: false } },
    input.slug,
    say,
  );
  if (!on || !off) return 1;
  const rows: SortRow[] = [];
  let stopped: string | null = null;
  for (const [i, q] of file.questions.entries()) {
    const a = await on.run({ kind: "sort", question: q.question, rewrites: false });
    if (a.result?.kind !== "sort") {
      stopped = a.why;
      break;
    }
    const row: SortRow = { id: q.id, sorted: a.result.sorted, sort_on_ms: a.result.sortMs ?? 0 };
    if (i % 4 === 0) {
      const b = await off.run({ kind: "sort", question: q.question, rewrites: false });
      if (b.result?.kind === "sort") row.sort_off_ms = b.result.sortMs ?? 0;
      else stopped = b.why;
    }
    rows.push(row);
    if (stopped) break;
    if ((i + 1) % 25 === 0) say(`  ${i + 1} of ${file.questions.length} sorted`);
  }
  const dollars = Number(await on.cost()) + Number(await off.cost());
  await mkdir(dirname(input.out), { recursive: true });
  await writeFile(
    input.out,
    dump(
      { sorted: rows.length, of: file.questions.length, stopped, dollars, rows },
      { lineWidth: -1 },
    ),
    { mode: 0o600, flag: "wx" },
  );
  say(
    `Sorted ${rows.length} of ${file.questions.length}${stopped ? `, stopped: ${stopped}` : ""}. Spent about $${dollars.toFixed(4)} (both counted). Written to ${input.out}.`,
  );
  return stopped ? 1 : 0;
}

type Row = {
  id: string;
  across: boolean;
  usable: boolean;
  off: boolean | null;
  on: boolean | null;
  changed: boolean;
  search_off_ms: number;
  search_on_ms: number;
  parts_meaning_ms: number;
};

export async function splitSearch(
  parts: Parts,
  meaning: MeaningProvider,
  input: { slug: string; file: string; sorts: string; out: string; flags?: string },
  say: Say,
): Promise<number> {
  const refused = refusedPath(input.out);
  if (refused) {
    say(refused);
    return 1;
  }
  const file = readQuestions(input.file);
  const saved = load(readFileSync(input.sorts, "utf8"), { schema: CORE_SCHEMA }) as {
    rows: SortRow[];
  };
  const sortOf = new Map(saved.rows.map((r) => [r.id, r]));
  const brain = await parts.data.brainBySlug(input.slug);
  if (!brain) {
    say(`There is no Brain "${input.slug}".`);
    return 1;
  }
  const own = await ownIds(parts, brain.id, file);
  const asker = file.asker;
  const mix = readSearchConfig().passages;
  const embed = async (texts: string[]) => {
    const out: string[] = [];
    for (let i = 0; i < texts.length; i += MEANING_BATCH) {
      const got = await meaning.embed(
        texts.slice(i, i + MEANING_BATCH).map((t) => t.slice(0, 4000)),
      );
      out.push(...got.vectors.map(vectorText));
    }
    return out;
  };
  const flags = input.flags ? readFlags(input.flags) : null;
  const rows: Row[] = [];
  for (const q of file.questions) {
    const s = sortOf.get(q.id);
    if (!s) continue;
    const source = own.get(q.fact) ?? null;
    const [qv] = await embed([q.question]);
    const texts = usableParts(s.sorted);
    const words = passageWords(s.sorted);
    const find = (search: PassageSearch) =>
      parts.data.findPassages(brain.id, asker, { mix, ...search });
    // Off: exactly main's search. On: the Answerer's own function (work/join-split.ts), with the parts' vectors.
    const off = await searchWithSplit(find, {
      question: q.question,
      words,
      vectors: qv as string,
      alsoWords: [],
      parts: [],
      secondSortOn: false,
    });
    const offIds = off.whole.passages.slice(0, PASSAGES_ANSWERED).map((p) => p.id);
    let onIds = offIds;
    let onMs = off.allMs;
    let pm = 0;
    if (texts) {
      const m0 = Date.now();
      const vecs = await embed(texts);
      pm = Date.now() - m0;
      const on = await searchWithSplit(find, {
        question: q.question,
        words,
        vectors: qv as string,
        alsoWords: [],
        parts: texts.map((text, i) => ({ text, words: wordsOf(text), vector: vecs[i] as string })),
        secondSortOn: false,
      });
      onMs = on.allMs;
      onIds = (on.split ?? on.whole.passages).slice(0, PASSAGES_ANSWERED).map((p) => p.id);
    }
    const offMs = off.allMs;
    rows.push({
      id: q.id,
      across: s.sorted.kind === "across",
      usable: texts !== null,
      off: source === null ? null : offIds.includes(source),
      on: source === null ? null : onIds.includes(source),
      changed: JSON.stringify(offIds) !== JSON.stringify(onIds),
      search_off_ms: offMs,
      search_on_ms: onMs,
      parts_meaning_ms: pm,
    });
  }
  const scorable = rows.filter((r) => r.off !== null);
  const usable = rows.filter((r) => r.usable);
  const by = (want: boolean) => rows.filter((r) => flags?.get(r.id) === want);
  const group = (rs: Row[]) => ({
    questions: rs.length,
    across: rs.filter((r) => r.across).length,
    usable: rs.filter((r) => r.usable).length,
  });
  const summary = {
    questions: rows.length,
    scorable: scorable.length,
    best20_off: scorable.filter((r) => r.off === true).length,
    best20_on: scorable.filter((r) => r.on === true).length,
    marked_across: rows.filter((r) => r.across).length,
    usable_split: usable.length,
    list_changed: rows.filter((r) => r.changed).length,
    gained: scorable.filter((r) => r.off === false && r.on === true).length,
    lost: scorable.filter((r) => r.off === true && r.on === false).length,
    ...(flags ? { flags_name_a_thing: group(by(true)), flags_name_none: group(by(false)) } : {}),
    search_seconds_added_on_split_questions: spread(
      usable.map((r) => (r.search_on_ms - r.search_off_ms) / 1000),
    ),
    parts_meaning_seconds: spread(usable.map((r) => r.parts_meaning_ms / 1000)),
    sort_seconds_on: spread(saved.rows.map((r) => r.sort_on_ms / 1000)),
    sort_seconds_on_sample: spread(
      saved.rows.flatMap((r) => (r.sort_off_ms === undefined ? [] : [r.sort_on_ms / 1000])),
    ),
    sort_seconds_off_sample: spread(
      saved.rows.flatMap((r) => (r.sort_off_ms === undefined ? [] : [r.sort_off_ms / 1000])),
    ),
  };
  await mkdir(dirname(input.out), { recursive: true });
  await writeFile(input.out, dump({ brain: input.slug, summary, rows }, { lineWidth: -1 }), {
    mode: 0o600,
    flag: "wx",
  });
  say(JSON.stringify(summary));
  return 0;
}
