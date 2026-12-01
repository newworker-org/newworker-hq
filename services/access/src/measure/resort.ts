// `pnpm engine:measure resort` (task S4): does a second sorting by the small model put the right passage into the
// Answerer's best 20 more often? The base is the D4 base: the question's own words and own meaning, the passage mix
// of config/search.yaml (no rewrites), as the Answerer's search makes it. The first `depth` of the mix go to the small
// model (job "sort", target "resort", through the money wrapper, in a task of the measurer). Before and after places
// of the source fact's own passage are read, and the count of right passages the sorting pushed out of the best 20.
//
// Money: it prints an estimate first and asks nothing of the model without --go. It needs an open run
// (pnpm engine:run start s4-stage1 | s4-stage2, caps in config/runs.yaml), and it has its own cap too: it stops after the
// question that takes the spent money past --cap. Stage 1 is a fixed sample of 100 questions at one Brain (its ids are
// written to a file before any result and never drawn again) and passes only if the best 20 rises by at least 5 of
// 100. Stage 2 (all questions) refuses to start without that passed stage-1 file.
// What is kept per question: ids and places, never a question or a passage text. One file per run, never over another.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { CORE_SCHEMA, dump, load } from "js-yaml";
import { rngOf, shuffled, sortedBy } from "../exam/random.js";
import { passageLine } from "../load/line.js";
import { MEANING_BATCH, type MeaningProvider, vectorText } from "../model/meaning.js";
import { fallbackSort, passageWords } from "../work/answerer.js";
import type { MeasureJob } from "../work/measurer.js";
import { PASSAGES_ANSWERED } from "../work/passages.js";
import { RESORT_INSTRUCTIONS, RESORT_LINE_NOTE, reorder, resortPrompt } from "../work/resort.js";
import type { LoopDeps } from "../work/run.js";
import { readSearchConfig } from "../work/search-config.js";
import { type Asker, type Question, readQuestions, refusedPath } from "./file.js";
import { labelOf, placeOf } from "./ranks.js";
import { capStop, ownIds, type Parts, start } from "./run.js";

type Say = (line: string) => void;

/** The seed of the stage-1 sample, written here before any result. The sample is the same every time. */
export const S4_SEED = 20261201;
export const STAGE1_COUNT = 100;
/** Stage 1 passes only if the right passage in the best 20 rises by at least this many of its questions. */
export const STAGE1_MIN_RISE = 5;
/**
 * Characters a token holds in these prompts (Turkish text in a JSON block), read from the paid stage-1 run (paid1): its
 * 100 prompts held about 8.4 million characters and were billed 4.17 million input tokens, so about 2 characters a token.
 * The first guess was 3, and the estimate was 30% low.
 */
export const CHARS_PER_TOKEN = 2;
/** The call's own words and the question, in tokens. */
export const FIXED_IN_TOKENS = 500;
/** A reply's tokens a call: paid1 billed 54,914 output tokens for 101 calls (the model thinks a little before twenty numbers). */
export const OUT_TOKENS = 550;

/** The sample: `n` question ids drawn from the sorted ids by the seed. The same ids and seed always give the same list. */
export const sampleIds = (ids: readonly string[], n: number, seed: number): string[] =>
  sortedBy(
    shuffled(
      sortedBy(ids, (x) => x),
      rngOf(seed),
    ).slice(0, n),
    (x) => x,
  );

/** Of the 20 the Answerer would send: from the question's own source file, from look-alikes of it, from others. */
export type SourceMix = {
  own: number;
  lookalike_of_own: number;
  other: number;
  other_lookalike: number;
};

/**
 * Counts of the first `PASSAGES_ANSWERED` ids by where they come from. "other_lookalike" is the part of "other" that is a
 * look-alike of some other file. A passage whose record is unknown counts as other.
 */
export function sourceMixOf(
  list: readonly string[],
  recordOf: ReadonlyMap<string, string>,
  tags: { kinds: Map<string, string>; madeFrom: Map<string, string> },
  sourceRecord: string | null,
): SourceMix {
  const out: SourceMix = { own: 0, lookalike_of_own: 0, other: 0, other_lookalike: 0 };
  for (const id of list.slice(0, PASSAGES_ANSWERED)) {
    const rec = recordOf.get(id);
    if (rec !== undefined && sourceRecord !== null && rec === sourceRecord) out.own += 1;
    else if (
      rec !== undefined &&
      sourceRecord !== null &&
      tags.kinds.get(rec) === "look-alike" &&
      tags.madeFrom.get(rec) === sourceRecord
    )
      out.lookalike_of_own += 1;
    else {
      out.other += 1;
      if (rec !== undefined && tags.kinds.get(rec) === "look-alike") out.other_lookalike += 1;
    }
  }
  return out;
}

export const addMix = (a: SourceMix, b: SourceMix): SourceMix => ({
  own: a.own + b.own,
  lookalike_of_own: a.lookalike_of_own + b.lookalike_of_own,
  other: a.other + b.other,
  other_lookalike: a.other_lookalike + b.other_lookalike,
});

export type ResortRow = {
  id: string;
  /** The source fact's own passage; null: the question cannot be scored here. */
  source_passage: string | null;
  /** One-based places in the mix before and after the sorting; null: not in the list. */
  before: number | null;
  after: number | null;
  /** The sorter's call was used (false: the mix's order was kept). */
  sorted: boolean;
  /** Seconds the sorting added (the call, nothing else). */
  seconds: number;
  /** Passages sent to the sorter. */
  sent: number;
  /** With a tag list: where the 20 sent come from, before and after the sorting. */
  mix20?: { before: SourceMix; after: SourceMix };
};

export type ResortCounts = {
  scorable: number;
  /** Right passage in the best 5 and 20, before and after. */
  best5: { before: number; after: number };
  best20: { before: number; after: number };
  /** In the best 20 before and not after: the harm. In the best 20 after and not before: the gain. */
  pushed_out_20: number;
  brought_in_20: number;
  pushed_out_5: number;
  brought_in_5: number;
  /** Questions whose sorting was not used (the mix's order kept). */
  not_sorted: number;
};

export function countsOf(rows: readonly ResortRow[]): ResortCounts {
  const sc = rows.filter((r) => r.source_passage !== null);
  const within = (p: number | null, n: number) => p !== null && p <= n;
  const n = (f: (r: ResortRow) => boolean) => sc.filter(f).length;
  return {
    scorable: sc.length,
    best5: { before: n((r) => within(r.before, 5)), after: n((r) => within(r.after, 5)) },
    best20: { before: n((r) => within(r.before, 20)), after: n((r) => within(r.after, 20)) },
    pushed_out_20: n((r) => within(r.before, 20) && !within(r.after, 20)),
    brought_in_20: n((r) => !within(r.before, 20) && within(r.after, 20)),
    pushed_out_5: n((r) => within(r.before, 5) && !within(r.after, 5)),
    brought_in_5: n((r) => !within(r.before, 5) && within(r.after, 5)),
    not_sorted: rows.filter((r) => !r.sorted).length,
  };
}

/** Middle and 19 in 20 of the numbers (nearest rank). */
export const spread = (xs: readonly number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const at = (q: number) =>
    s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))] ?? 0;
  return { middle: at(0.5), p95: at(0.95) };
};

/**
 * I1's flags file (YAML, question id: {changed, namesFile}): whether the question holds a word the look-alike maker changed.
 * Returns id to "changed". Only the flags are read: no question text.
 */
export function readFlags(path: string): Map<string, boolean> {
  const raw = load(readFileSync(path, "utf8"), { schema: CORE_SCHEMA }) as Record<
    string,
    { changed?: unknown }
  > | null;
  const flags = new Map<string, boolean>();
  for (const [id, v] of Object.entries(raw ?? {})) {
    if (typeof v?.changed !== "boolean")
      throw new Error(`${path}: the "changed" value of ${id} must be true or false.`);
    flags.set(id, v.changed);
  }
  return flags;
}

/** A plain message when the flags file lacks any id that will be run; null when every id has a flag. */
export function flagsRefusal(flags: ReadonlyMap<string, boolean>, ids: readonly string[]) {
  const missing = ids.filter((id) => !flags.has(id)).length;
  return missing === 0
    ? null
    : `The flags file has no flag for ${missing} of the ${ids.length} questions that would be run. Every question needs one. No call was made.`;
}

/** The counts of the rows whose question is flagged changed, and of those that are not (rows with no flag are left out). */
export function splitCounts(rows: readonly ResortRow[], flags: ReadonlyMap<string, boolean>) {
  const pick = (want: boolean) => countsOf(rows.filter((r) => flags.get(r.id) === want));
  return { holds_changed: pick(true), holds_none: pick(false) };
}

/** The own cap stops BEFORE a call that would take the spending past it: spent so far plus this call's estimate. */
export const wouldPassCap = (spent: number, nextEstimate: number, cap: number) =>
  spent + nextEstimate > cap;

/** What a stage-1 results file says it ran with (depth, cut, file), to record beside a later run; null if unreadable. */
export function stageOneSetting(path: string | undefined) {
  if (!path || !existsSync(path)) return null;
  const r = load(readFileSync(path, "utf8"), { schema: CORE_SCHEMA }) as Record<
    string,
    unknown
  > | null;
  return r
    ? {
        file: path,
        depth: r.depth ?? null,
        cut_chars: r.cut_chars ?? null,
        questions_file: r.questions_file ?? null,
      }
    : null;
}

/** The route "sort": its model and the dollars per million tokens the price table gives, newest entry first. */
export function sortPrice(
  file = join(import.meta.dirname, "..", "..", "..", "..", "config", "models.yaml"),
) {
  const c = load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }) as {
    routes: Record<string, string>;
    prices: { model: string; valid_from: string; usd_in: number; usd_out: number }[];
  };
  const model = c.routes.sort;
  const row = c.prices
    .filter((p) => p.model === model)
    .sort((a, b) => (a.valid_from < b.valid_from ? 1 : -1))[0];
  if (!model || !row)
    throw new Error("no price for the model of the job sort in config/models.yaml");
  return { model, valid_from: row.valid_from, usdIn: row.usd_in, usdOut: row.usd_out };
}

/** The estimate for prompts of these character lengths: tokens in and out, and dollars. */
export function estimateOf(chars: readonly number[], price: { usdIn: number; usdOut: number }) {
  const tokensIn = chars.reduce((a, c) => a + Math.ceil(c / CHARS_PER_TOKEN) + FIXED_IN_TOKENS, 0);
  const tokensOut = chars.length * OUT_TOKENS;
  const usd = (tokensIn * price.usdIn + tokensOut * price.usdOut) / 1e6;
  return { calls: chars.length, tokensIn, tokensOut, usd };
}

export type ResortInput = {
  slug: string;
  file: string;
  stage: 1 | 2;
  depth: number;
  cutChars: number;
  /** The command's own cap, in dollars. */
  cap: number;
  /** Make the calls. Without it the estimate is printed and nothing more. */
  go: boolean;
  level?: number;
  sections?: string[];
  label?: string;
  /** Stage 2: the stage-1 results file that passed. */
  after?: string;
  /** Give the sorter each passage's line of context (S3's line builder) with its text. */
  line?: boolean;
  /** I1's flags file (question id: changed, namesFile): the counts are also split by "holds a changed word". */
  flags?: Map<string, boolean> | null;
  /** The tag table (record_id, kind, original_record_id): counts of own source, look-alikes and others among the 20. */
  tags?: { kinds: Map<string, string>; madeFrom: Map<string, string> } | null;
};

const pathOf = (file: string, kind: string, label: string) =>
  `${file.replace(/\.ya?ml$/i, "")}.${kind}.${label}.yaml`;
export const samplePathOf = (file: string) => `${file.replace(/\.ya?ml$/i, "")}.s4-sample.yaml`;

/** Stage 2 may start only when this stage-1 results file says it passed. Null when it did; else the reason. */
export function stageOneRefusal(path: string | undefined): string | null {
  if (!path) return "Stage 2 needs --after <the stage-1 results file>.";
  if (!existsSync(path)) return `nothing at ${path}`;
  const r = load(readFileSync(path, "utf8"), { schema: CORE_SCHEMA }) as {
    stage?: number;
    verdict?: string;
  } | null;
  if (r?.stage !== 1) return `${path} is not a stage-1 results file.`;
  return r.verdict === "pass" ? null : "Stage 1 did not pass, so stage 2 is not run.";
}

export async function resort(
  parts: Parts,
  loop: LoopDeps,
  meaning: MeaningProvider,
  input: ResortInput,
  say: Say,
): Promise<number> {
  const label = labelOf(input.label);
  const out = pathOf(input.file, `resort-s${input.stage}`, label);
  for (const p of [out, samplePathOf(input.file)]) {
    const refused = refusedPath(p);
    if (refused) {
      say(refused);
      return 1;
    }
  }
  if (input.stage === 2) {
    const why = stageOneRefusal(input.after);
    if (why) {
      say(why);
      return 1;
    }
  }
  const ctx = await start(parts, { ...loop, meaning: null }, input.slug, say);
  if (!ctx) return 1;
  const file = readQuestions(input.file);
  const runIds =
    input.stage === 1
      ? sampleIds(
          file.questions.map((q) => q.id),
          STAGE1_COUNT,
          S4_SEED,
        )
      : file.questions.map((q) => q.id);
  const noFlags = input.flags ? flagsRefusal(input.flags, runIds) : null;
  if (noFlags) {
    say(noFlags);
    return 1;
  }
  const asker: Asker =
    input.level !== undefined || input.sections
      ? { level: input.level ?? file.asker.level, sections: input.sections ?? file.asker.sections }
      : file.asker;
  // Stage 1's sample: fixed by seed, its ids written before any result. A sample file that exists must hold the same ids.
  let questions: Question[] = file.questions;
  if (input.stage === 1) {
    const ids = sampleIds(
      file.questions.map((q) => q.id),
      STAGE1_COUNT,
      S4_SEED,
    );
    const sp = samplePathOf(input.file);
    if (existsSync(sp)) {
      const held =
        (load(readFileSync(sp, "utf8"), { schema: CORE_SCHEMA }) as { ids?: string[] }).ids ?? [];
      if (JSON.stringify(held) !== JSON.stringify(ids)) {
        say(`${sp} holds other ids than the seed gives. The sample is never changed; stopping.`);
        return 1;
      }
    } else {
      await mkdir(dirname(sp), { recursive: true });
      await writeFile(sp, dump({ seed: S4_SEED, count: ids.length, ids }, { lineWidth: -1 }), {
        mode: 0o600,
        flag: "wx",
      });
      say(
        `Sample of ${ids.length} question ids written to ${sp} (seed ${S4_SEED}) before any result.`,
      );
    }
    const keep = new Set(ids);
    questions = file.questions.filter((q) => keep.has(q.id));
  }
  const own = await ownIds(parts, ctx.brain.id, file);
  const base = readSearchConfig();
  // Free: each question's mix, as the Answerer's search makes it (own words, own meaning, no rewrites).
  const vectors: string[] = [];
  for (let i = 0; i < questions.length; i += MEANING_BATCH) {
    const got = await meaning.embed(
      questions.slice(i, i + MEANING_BATCH).map((q) => q.question.slice(0, 4000)),
    );
    vectors.push(...got.vectors.map(vectorText));
  }
  const mixes = [] as {
    q: Question;
    passages: Awaited<ReturnType<Parts["data"]["findPassages"]>>["passages"];
  }[];
  for (const [i, q] of questions.entries()) {
    const found = await parts.data.findPassages(ctx.brain.id, asker, {
      words: passageWords(fallbackSort(q.question)),
      meaning: vectors[i] as string,
      mix: base.passages,
    });
    mixes.push({ q, passages: found.passages });
  }
  // With --line: the line of each passage sent to the sorter, built by code from what is stored (no model call).
  const lineMaps: (Map<string, string> | undefined)[] = [];
  for (const m of mixes) {
    if (!input.line) {
      lineMaps.push(undefined);
      continue;
    }
    const head = m.passages.slice(0, input.depth).map((p) => p.id);
    const rows = await parts.data.passagesForLine(ctx.brain.id, {
      after: null,
      limit: head.length,
      recordIds: null,
      ids: head,
    });
    const map = new Map<string, string>();
    for (const r of rows) {
      const line = passageLine({
        title: r.title,
        context: r.context,
        firstBody: r.firstBody,
        docDate: r.docDate,
        dateBasis: r.dateBasis,
      });
      if (line) map.set(r.id, line);
    }
    lineMaps.push(map);
  }
  const price = sortPrice();
  const chars = mixes.map(
    (m, mi) =>
      resortPrompt(m.q.question, m.passages.slice(0, input.depth), input.cutChars, lineMaps[mi])
        .length +
      RESORT_INSTRUCTIONS.length +
      (input.line ? RESORT_LINE_NOTE.length : 0),
  );
  const est = estimateOf(chars, price);
  say(
    `Second sorting, stage ${input.stage}, Brain ${input.slug}: ${est.calls} questions, depth ${input.depth}, cut ${input.cutChars || "none"}, line of context ${input.line ? "on" : "off"}.`,
  );
  say(
    `Estimate (before any call): about ${est.tokensIn} tokens in, ${est.tokensOut} out, ${price.model} at $${price.usdIn} / $${price.usdOut} per million (config/models.yaml, from ${price.valid_from}): about $${est.usd.toFixed(2)}, $${(est.usd / Math.max(1, est.calls)).toFixed(4)} a question. Own cap $${input.cap}.`,
  );
  if (est.usd > input.cap) {
    say(`The estimate is over the cap of $${input.cap}. Nothing was called.`);
    return 1;
  }
  if (!input.go) {
    say(
      "No call was made. Add --go to make them (it needs an open run: pnpm engine:run start <name>).",
    );
    return 0;
  }
  const rows: ResortRow[] = [];
  let stopped: string | null = null;
  let spent = 0;
  for (const [mi, m] of mixes.entries()) {
    const next = estimateOf([chars[mi] ?? 0], price).usd;
    if (wouldPassCap(spent, next, input.cap)) {
      stopped = `own cap of $${input.cap} reached (spent $${spent.toFixed(4)}, the next call about $${next.toFixed(4)})`;
      break;
    }
    const head = m.passages.slice(0, input.depth);
    const job: MeasureJob = {
      kind: "resort",
      question: m.q.question,
      passages: head,
      cutChars: input.cutChars,
      ...(lineMaps[mi] ? { lines: lineMaps[mi] } : {}),
    };
    const { result, why } = await ctx.run(job);
    if (!result || result.kind !== "resort") {
      stopped = why;
      break;
    }
    const source = own.get(m.q.fact) ?? null;
    const ids = m.passages.map((p) => p.id);
    const after = result.order ? reorder(ids, result.order, input.depth) : ids;
    let mix20: ResortRow["mix20"];
    if (input.tags && source !== null) {
      const want = [
        ...new Set([
          ...ids.slice(0, PASSAGES_ANSWERED),
          ...after.slice(0, PASSAGES_ANSWERED),
          source,
        ]),
      ];
      const recordOf = await parts.measure.recordsOfPassages(ctx.brain.id, want);
      const src = recordOf.get(source) ?? null;
      mix20 = {
        before: sourceMixOf(ids, recordOf, input.tags, src),
        after: sourceMixOf(after, recordOf, input.tags, src),
      };
    }
    rows.push({
      id: m.q.id,
      source_passage: source,
      before: placeOf(ids, source),
      after: placeOf(after, source),
      sorted: result.order !== null,
      seconds: result.ms / 1000,
      sent: head.length,
      ...(mix20 ? { mix20 } : {}),
    });
    spent = Number(await ctx.cost());
  }
  const counts = countsOf(rows);
  const zero: SourceMix = { own: 0, lookalike_of_own: 0, other: 0, other_lookalike: 0 };
  const withMix = rows.filter((r) => r.mix20);
  const mixSum = input.tags
    ? {
        questions: withMix.length,
        before: withMix.reduce(
          (a, r) => addMix(a, (r.mix20 as NonNullable<ResortRow["mix20"]>).before),
          zero,
        ),
        after: withMix.reduce(
          (a, r) => addMix(a, (r.mix20 as NonNullable<ResortRow["mix20"]>).after),
          zero,
        ),
      }
    : null;
  const split = input.flags ? splitCounts(rows, input.flags) : null;
  const seconds = spread(rows.map((r) => r.seconds));
  const dollars = Number(await ctx.cost());
  const rise = counts.best20.after - counts.best20.before;
  const verdict = stopped
    ? "incomplete"
    : input.stage === 1
      ? rise >= STAGE1_MIN_RISE
        ? "pass"
        : "stop"
      : "done";
  await mkdir(dirname(out), { recursive: true });
  await writeFile(
    out,
    dump(
      {
        label,
        stage: input.stage,
        brain: input.slug,
        questions_file: input.file,
        depth: input.depth,
        cut_chars: input.cutChars,
        mix: base.passages,
        model: price.model,
        price,
        estimate: est,
        dollars,
        dollars_a_question: rows.length ? dollars / rows.length : null,
        seconds_added: seconds,
        counts,
        source_of_the_20: mixSum,
        line: input.line === true,
        split_by_changed_word: split,
        stage_one: stageOneSetting(input.after),
        stopped,
        verdict,
        results: rows,
      },
      { lineWidth: -1, noRefs: true },
    ),
    { mode: 0o600, flag: "wx" },
  );
  say(`Right passage (of ${counts.scorable} scorable), before -> after:`);
  say(
    `best 5: ${counts.best5.before} -> ${counts.best5.after}; best ${PASSAGES_ANSWERED}: ${counts.best20.before} -> ${counts.best20.after}`,
  );
  say(
    `pushed out of the best 20: ${counts.pushed_out_20}; brought in: ${counts.brought_in_20}; pushed out of the best 5: ${counts.pushed_out_5}; not sorted (mix kept): ${counts.not_sorted}`,
  );
  if (mixSum) {
    const line = (n: string, m: SourceMix) =>
      `${n}: own source ${m.own}, look-alikes of it ${m.lookalike_of_own}, other ${m.other} (of which look-alikes of other files ${m.other_lookalike})`;
    say(
      `The ${PASSAGES_ANSWERED} the Answerer would send, summed over ${mixSum.questions} questions:`,
    );
    say(line("before", mixSum.before));
    say(line("after ", mixSum.after));
  }
  if (split) {
    for (const [name, c] of Object.entries(split))
      say(
        `${name} (${c.scorable} questions): best 5 ${c.best5.before} -> ${c.best5.after}; best 20 ${c.best20.before} -> ${c.best20.after}; pushed out of best 20 ${c.pushed_out_20}, brought in ${c.brought_in_20}`,
      );
  }
  say(
    `seconds added: middle ${seconds.middle.toFixed(2)}, 19 in 20 ${seconds.p95.toFixed(2)}; dollars $${dollars.toFixed(4)} (${rows.length ? (dollars / rows.length).toFixed(4) : "0"} a question)`,
  );
  say(`Results: ${out}`);
  if (stopped) return capStop(say, stopped, rows.length, mixes.length);
  if (input.stage === 1 && verdict === "stop")
    say(
      `STOP: the best 20 rose by ${rise}, less than ${STAGE1_MIN_RISE} of ${counts.scorable}. Stage 2 is not run.`,
    );
  if (input.stage === 1 && verdict === "pass")
    say(`Stage 1 passes (rise ${rise}). Stage 2 may follow, with --after ${out}.`);
  return 0;
}
