// The three steps of `pnpm engine:measure` (task Q1) as functions; the command and the tests call them.
//   make:  draw Checked facts, write one question for each, save the question file.
//   found: run the Answerer's sort and fetch for each saved question; is the source among the 40?
//   used:  run the whole answer for a seeded few; is the source named under a Known sentence?
// `found` and `used` read the saved file and never call the question writer.

import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { isClosedLife } from "@hq/contracts";
import type { Data } from "../data/index.js";
import type { MeasureData } from "../data/measure.js";
import { rngOf, shuffled, sortedBy } from "../exam/random.js";
import { MAX_FACTS, passageWords, trimFacts } from "../work/answerer.js";
import { readLoopCard } from "../work/card.js";
import { type MeasureJob, type MeasureResult, measurer, newPlan } from "../work/measurer.js";
import { PASSAGES_ANSWERED } from "../work/passages.js";
import {
  type LoopDeps,
  refuseWhenRunFull,
  runCapReached,
  stopIfNotTaken,
  stopLine,
  tick,
} from "../work/run.js";
import { PLAIN_SEARCH } from "../work/search-setting.js";
import { DEFAULT_COUNT, drawFacts } from "./draw.js";
import {
  type Asker,
  type Question,
  readQuestions,
  readResults,
  refusedPath,
  resultsPathOf,
  writeYaml,
} from "./file.js";
import { foundIn, named, rankSpread, type Source, say as sayTally, tally } from "./score.js";
import { addKinds, countKinds, readTags, readTagTable, refusedTags, type Tags } from "./tags.js";
import { SKIPS } from "./write.js";

export type Parts = { data: Data; measure: MeasureData };
type Say = (line: string) => void;
export const DEFAULT_USED = 40;
/** How many passages "found" counts as sent: the number the Answerer sends, read from the same place (work/passages.ts). */
export const PASSAGES_SENT_MEASURED = PASSAGES_ANSWERED;

/** True when a task ended because the open run's cap refused a call (src/work/run.ts words it). */
const isCapStop = (why: string) => why.includes("run cap reached");
/** The one line a command says when the cap stopped it. Its exit code is 1. */
export const capStop = (say: Say, why: string, answered: number, of: number) => {
  say(stopLine(why, answered, of));
  return 1;
};
/**
 * The one line a command says when the meaning call was refused or failed. Its exit code is 1. The measure does not
 * score a question on words alone while the results say meaning is on.
 */
export const meaningStop = (say: Say, why: string, answered: number, of: number) => {
  say(`stopped, the meaning call was not made (${why}): ${answered} of ${of} answered`);
  return 1;
};
const answeredOf = (rows: { hit: boolean | null }[]) => rows.filter((r) => r.hit !== null).length;
const sortedOf = (rows: { error?: string }[]) => rows.filter((r) => r.error === undefined).length;

/** What every step needs: the Brain, the loop with the measurer in it, and a way to run one item. */
export async function start(parts: Parts, loop: LoopDeps, slug: string, say: Say) {
  const brain = await parts.data.brainBySlug(slug);
  if (!brain || isClosedLife(brain.life)) {
    say(`There is no open Brain "${slug}".`);
    return null;
  }
  const mine = await parts.data.currentCard("measurer");
  const theirs = await parts.data.currentCard("answerer");
  if (!mine || !theirs) {
    say(
      "The measurer's or the Answerer's card is not in the database. Run pnpm workers:sync first.",
    );
    return null;
  }
  if (await refuseWhenRunFull(parts.data, say)) return null;
  const budget = String(readLoopCard("measurer", mine.card, mine.n).budgetUsd ?? "0");
  const answerCard = readLoopCard("answerer", theirs.card, theirs.n);
  const plan = newPlan(answerCard.instructions);
  const deps: LoopDeps = { ...loop, handlers: { ...loop.handlers, measurer: measurer(plan) } };
  const tasks: string[] = [];
  /** Set once the run's cap refused something: from then on nothing more is asked. */
  const state: { stopped: string | null; meaning: string | null } = {
    stopped: null,
    meaning: null,
  };
  const startedUnder = (await parts.data.openRun())?.openId;
  /** One item through the loop. Null with a reason when no result came. */
  const run = async (job: MeasureJob): Promise<{ result: MeasureResult | null; why: string }> => {
    const reached = state.stopped ?? (await runCapReached(parts.data, startedUnder));
    if (reached !== null) {
      state.stopped = reached;
      return { result: null, why: reached };
    }
    const item = crypto.randomUUID();
    plan.jobs.set(item, job);
    const task = await parts.measure.queue(brain.id, item, budget);
    tasks.push(task);
    const done = await tick(deps, task);
    await stopIfNotTaken(parts.data, task, done);
    // A meaning call that was set up and did not give a meaning stops the measure (the Answerer carries on, this does not).
    if (loop.meaning) {
      const refusal = await parts.measure.meaningRefusal(task);
      if (refusal !== null) {
        state.meaning = refusal;
        return { result: null, why: `the meaning call was not made: ${refusal}` };
      }
    }
    const result = plan.results.get(item) ?? null;
    const why = done.kind === "ran" ? done.why : (done.why ?? "the task was not taken");
    if (isCapStop(why)) state.stopped = why;
    return { result, why };
  };
  return {
    brain,
    deps,
    tasks,
    state,
    startedUnder,
    run,
    answerBudget: String(answerCard.budgetUsd ?? "0"),
    cost: async () => parts.measure.cost(tasks),
  };
}

export async function askerOf(parts: Parts, brainId: string, level: number, sections?: string[]) {
  const all = (await parts.data.sectionsOfBrain(brainId)).map((s) => s.code);
  return { level, sections: sections && sections.length > 0 ? sections : all } satisfies Asker;
}

// ---------------------------------------------------------------- make

export async function make(
  parts: Parts,
  loop: LoopDeps,
  input: {
    slug: string;
    out: string;
    seed: number;
    count?: number;
    perFile?: number;
    level?: number;
    sections?: string[];
  },
  say: Say,
): Promise<number> {
  const refused = refusedPath(input.out);
  if (refused) {
    say(refused);
    return 1;
  }
  if (existsSync(input.out)) {
    say(`${input.out} is already there. Nothing was written over it.`);
    return 1;
  }
  const s = await start(parts, loop, input.slug, say);
  if (!s) return 1;
  const asker = await askerOf(parts, s.brain.id, input.level ?? 4, input.sections);
  const candidates = await parts.measure.candidates(s.brain.id, asker);
  const count = input.count ?? DEFAULT_COUNT;
  const { picked, perFile } = drawFacts(candidates, input.seed, count, input.perFile);
  say(
    `${candidates.length} Checked facts in view of ${candidates.length === 0 ? "nobody" : `level ${asker.level}`}; drawing ${picked.length} of ${count} asked, at most ${perFile} a file.`,
  );
  if (picked.length === 0) return 1;
  const skipped: Record<string, number> = Object.fromEntries(
    [...SKIPS, "not_run"].map((k) => [k, 0]),
  );
  const questions: Question[] = [];
  let ran = 0;
  for (const [i, f] of picked.entries()) {
    if (s.state.stopped) break;
    const { result, why } = await s.run({
      kind: "write",
      mode: f.mode,
      fact: { statement: f.statement, quote: f.quote, thing: f.thing, true_from: f.true_from },
    });
    const w = result?.kind === "write" ? result.written : null;
    if (w) ran += 1;
    if (w?.ok) {
      questions.push({
        id: `q${String(questions.length + 1).padStart(3, "0")}`,
        question: w.question,
        mode: f.mode,
        fact: f.id,
        record: f.record,
        file: f.file,
        file_hash: f.hash,
        quote: f.quote,
        seed: input.seed,
      });
    } else {
      const reason = w ? w.why : "not_run";
      skipped[reason] = (skipped[reason] ?? 0) + 1;
      if (!w) say(`  fact ${i + 1} not run: ${why}`);
    }
    if ((i + 1) % 25 === 0) say(`  ${i + 1} of ${picked.length} facts done`);
  }
  const cost = await s.cost();
  await mkdir(dirname(input.out), { recursive: true });
  await writeYaml(input.out, {
    seed: input.seed,
    brain: input.slug,
    asker,
    count_asked: count,
    per_file: perFile,
    drawn: picked.length,
    skipped,
    cost_usd: cost,
    ...(s.state.stopped ? { stopped_at_cap: { answered: ran, of: picked.length } } : {}),
    questions,
  });
  const n = (m: string) => questions.filter((q) => q.mode === m).length;
  say(
    `Questions: ${questions.length} of ${picked.length} (own words ${n("own_words")}, reworded ${n("reworded")}).`,
  );
  say(
    `Skipped: ${Object.entries(skipped)
      .map(([k, v]) => `${k} ${v}`)
      .join(", ")}.`,
  );
  say(`Money spent: $${cost}. File: ${input.out}`);
  say("It holds real company text. Keep it out of the repository and out of any Brain.");
  return s.state.stopped ? capStop(say, s.state.stopped, ran, picked.length) : 0;
}

// ---------------------------------------------------------------- found

/** The questions whose source fact is a fact of this Brain: only that fact is the source. */
export const ownIds = async (parts: Parts, brainId: string, file: { questions: Question[] }) =>
  new Map(
    (
      await parts.measure.details(
        brainId,
        file.questions.map((q) => q.fact),
      )
    ).map((d) => [d.id, d.passage_id] as const),
  );

export const asSource = (q: Question): Source => ({
  id: q.fact,
  quote: q.quote,
  file: q.file,
  hash: q.file_hash,
});

/** The tag list given with --tags, or null. A list that is in the repository or unreadable stops the command (text says why). */
export function tagsFrom(path: string | undefined, say: Say): Tags | null | "stop" {
  if (!path) return null;
  const refused = refusedTags(path);
  if (refused) {
    say(refused);
    return "stop";
  }
  try {
    return readTags(path);
  } catch (e) {
    say(
      `The tag list could not be read: ${e instanceof Error ? e.message.slice(0, 200) : "unknown"}`,
    );
    return "stop";
  }
}

/** The tag table of --tags for the ranks (a .tsv with the made-from column), or null, or "stop" with the reason said. */
export function tagsOrStop(path: string | undefined, say: Say) {
  if (!path) return null;
  const refused = refusedTags(path);
  if (refused) {
    say(refused);
    return "stop" as const;
  }
  try {
    return readTagTable(path);
  } catch (e) {
    say(
      `The tag list could not be read: ${e instanceof Error ? e.message.slice(0, 200) : "unknown"}`,
    );
    return "stop" as const;
  }
}

export async function found(
  parts: Parts,
  loop: LoopDeps,
  input: {
    slug: string;
    file: string;
    level?: number;
    sections?: string[];
    tags?: string;
    /** Task P11: write each question's `sent` ids (the passages the search sends). */
    writeSent?: boolean;
  },
  say: Say,
): Promise<number> {
  const tags = tagsFrom(input.tags, say);
  if (tags === "stop") return 1;
  const out = resultsPathOf(input.file);
  const refused = refusedPath(out);
  if (refused) {
    say(refused);
    return 1;
  }
  const file = readQuestions(input.file);
  const s = await start(parts, loop, input.slug, say);
  if (!s) return 1;
  const asker =
    input.level !== undefined || input.sections
      ? await askerOf(parts, s.brain.id, input.level ?? file.asker.level, input.sections)
      : file.asker;
  // A source that is a Checked fact of this Brain by id or by quote, whatever the packet holds.
  const own = await ownIds(parts, s.brain.id, file);
  const rows: {
    id: string;
    mode: "own_words" | "reworded";
    hit: boolean | null;
    /** The source fact's own passage is among the passages sent. Null: it has none here to ask for. */
    passage_hit?: boolean | null;
    /** Either of the two, kept apart from both. */
    either?: boolean | null;
    rank: number | null;
    how: string | null;
    rank_in_fetched: number | null;
    packet?: number;
    /** With writeSent: the passage ids sent, in order. */
    sent?: string[];
    /** The question's meaning was used in the search. */
    meaning_used?: boolean;
    /** Why the found source fact was found: its words, its meaning, or both. Null: not found. */
    via?: string | null;
    /** The same for the source fact's passage. */
    passage_via?: string | null;
    /** Facts the words alone put in the best 40 that the mix pushed out of it. */
    pushed_out?: number;
    /** With a tag list: how many of the passages sent came from each kind of record. */
    sent_kinds?: Record<string, number>;
    error?: string;
  }[] = [];
  for (const [i, q] of file.questions.entries()) {
    if (s.state.stopped || s.state.meaning) break;
    const { result, why } = await s.run({
      kind: "sort",
      question: q.question,
      rewrites: s.deps.search?.rewrites === true,
    });
    if (result?.kind !== "sort") {
      rows.push({
        id: q.id,
        mode: q.mode,
        hit: null,
        rank: null,
        how: null,
        rank_in_fetched: null,
        error: why,
      });
      continue;
    }
    // The search the Answerer runs: the words and the question's meaning (when the meaning door gave it).
    // Exactly what the Answerer asks for: the rewrites, their words when set, and the mix of config/search.yaml.
    const meaning = result.meaning;
    const setting = s.deps.search ?? PLAIN_SEARCH;
    const alsoWords = setting.rewriteWords ? result.alsoWords : [];
    const fetched = await parts.data.findFacts(s.brain.id, asker, {
      names: result.sorted.names,
      words: result.sorted.words,
      meaning: result.vectors,
      alsoWords,
      mix: setting.facts,
    });
    const packet = trimFacts(fetched.facts);
    let pushedOut = 0;
    if (meaning !== null) {
      const wordsOnly = await parts.data.findFacts(s.brain.id, asker, {
        names: result.sorted.names,
        words: result.sorted.words,
      });
      const kept = new Set(packet.map((f) => f.id));
      pushedOut = trimFacts(wordsOnly.facts).filter((f) => !kept.has(f.id)).length;
    }
    const ids = fetched.facts.map((f) => f.id);
    const detail = new Map((await parts.measure.details(s.brain.id, ids)).map((d) => [d.id, d]));
    const ranked = ids.map(
      (id): Source => detail.get(id) ?? { id, quote: "", file: "", hash: null },
    );
    const { all: inFetched, sent: inPacket } = foundIn(
      asSource(q),
      ranked,
      MAX_FACTS,
      own.has(q.fact),
    );
    // Passage found: the source fact's own passage (its passage_id) is among the passages the
    // Answerer sends for the same words. A source that is no fact of this Brain, or has no
    // passage, cannot be asked: null, counted apart.
    const sourcePassage = own.get(q.fact) ?? null;
    const sent = (
      await parts.data.findPassages(s.brain.id, asker, {
        words: passageWords(result.sorted),
        meaning: result.vectors,
        alsoWords,
        mix: setting.passages,
      })
    ).passages.slice(0, PASSAGES_SENT_MEASURED);
    const passages = sent.map((p) => p.id);
    const passageHit = sourcePassage === null ? null : passages.includes(sourcePassage);
    const factHit = inPacket !== null;
    rows.push({
      id: q.id,
      mode: q.mode,
      hit: factHit,
      passage_hit: passageHit,
      either: factHit || passageHit === true,
      rank: inPacket?.rank ?? null,
      how: inPacket?.how ?? null,
      rank_in_fetched: inFetched?.rank ?? null,
      packet: packet.length,
      ...(input.writeSent ? { sent: passages } : {}),
      meaning_used: meaning !== null,
      // By place, not by id: on a Brain read anew the source is found by file and quote, and its id is another.
      via: inPacket === null ? null : (packet[inPacket.rank - 1]?.via ?? null),
      passage_via:
        passageHit === true ? (sent.find((p) => p.id === sourcePassage)?.via ?? null) : null,
      pushed_out: pushedOut,
      ...(tags
        ? {
            sent_kinds: countKinds(
              sent.map((p) => p.recordId),
              tags,
            ),
          }
        : {}),
    });
    if ((i + 1) % 25 === 0) say(`  ${i + 1} of ${file.questions.length} questions sorted`);
  }
  const t = tally(rows);
  const tp = tally(rows.map((r) => ({ mode: r.mode, hit: r.passage_hit ?? null })));
  const te = tally(rows.map((r) => ({ mode: r.mode, hit: r.either ?? null })));
  const ranks = rows.flatMap((r) => (r.rank === null ? [] : [r.rank]));
  const beyond = rows.filter((r) => r.hit === false && r.rank_in_fetched !== null).length;
  const cost = await s.cost();
  const meaningRows = rows.filter((r) => r.meaning_used === true).length;
  const viaTally: Record<string, number> = { words: 0, meaning: 0, both: 0 };
  for (const r of rows) if (r.via) viaTally[r.via] = (viaTally[r.via] ?? 0) + 1;
  const summary = {
    own_words: t.own_words,
    reworded: t.reworded,
    together: t.together,
    not_scored: t.not_scored,
    passage_found: { own_words: tp.own_words, reworded: tp.reworded, together: tp.together },
    passage_not_scorable: tp.not_scored,
    either_found: { own_words: te.own_words, reworded: te.reworded, together: te.together },
    rank_spread: rankSpread(ranks),
    missed_but_fetched_beyond_40: beyond,
    // Search by meaning: a refused or missing meaning call leaves a question on words alone.
    meaning_on: meaningRows === rows.length && rows.length > 0,
    meaning_questions: meaningRows,
    found_by: viaTally,
    word_hits_pushed_out_of_best_40: rows.reduce((n, r) => n + (r.pushed_out ?? 0), 0),
    ...(tags
      ? {
          passages_sent_by_kind: rows.reduce(
            (all, r) => addKinds(all, r.sent_kinds ?? {}),
            {} as Record<string, number>,
          ),
          questions_with_a_look_alike_sent: rows.filter(
            (r) => (r.sent_kinds?.["look-alike"] ?? 0) > 0,
          ).length,
        }
      : {}),
  };
  await writeYaml(out, {
    ...readResults(out),
    questions_file: input.file,
    found: {
      asker,
      max_facts: MAX_FACTS,
      summary,
      cost_usd: cost,
      ...(s.state.stopped
        ? { stopped_at_cap: { answered: sortedOf(rows), of: file.questions.length } }
        : {}),
      ...(s.state.meaning
        ? {
            stopped_meaning: {
              why: s.state.meaning,
              answered: sortedOf(rows),
              of: file.questions.length,
            },
          }
        : {}),
      results: rows,
    },
  });
  say(`Found (the source fact is among the ${MAX_FACTS} sent):`);
  say(`  ${sayTally("own words", t.own_words)}`);
  say(`  ${sayTally("reworded", t.reworded)}`);
  say(`  ${sayTally("together", t.together)}`);
  say(
    `Passage found (the source fact's own passage is among the ${PASSAGES_SENT_MEASURED} sent), apart:`,
  );
  say(`  ${sayTally("own words", tp.own_words)}`);
  say(`  ${sayTally("reworded", tp.reworded)}`);
  say(`  ${sayTally("together", tp.together)}`);
  say(`  Not scorable (the source is no fact of this Brain, or has no passage): ${tp.not_scored}.`);
  say("Fact found or passage found (either), apart:");
  say(`  ${sayTally("own words", te.own_words)}`);
  say(`  ${sayTally("reworded", te.reworded)}`);
  say(`  ${sayTally("together", te.together)}`);
  say(
    `  Places of the found facts: ${Object.entries(summary.rank_spread)
      .map(([k, v]) => `${k}: ${v}`)
      .join(", ")}.`,
  );
  say(
    `  Missed, but fetched past place ${MAX_FACTS}: ${beyond}. Not scored (the sort did not run): ${t.not_scored}.`,
  );
  say(
    `Search by meaning: ${summary.meaning_on ? "on" : `on for ${meaningRows} of ${rows.length} questions`}. Found facts, by words ${viaTally.words}, by meaning ${viaTally.meaning}, by both ${viaTally.both}. Word hits pushed out of the best ${MAX_FACTS}: ${summary.word_hits_pushed_out_of_best_40}.`,
  );
  say(`Money spent: $${cost}. Results: ${out}`);
  if (s.state.meaning)
    return meaningStop(say, s.state.meaning, sortedOf(rows), file.questions.length);
  return s.state.stopped ? capStop(say, s.state.stopped, sortedOf(rows), file.questions.length) : 0;
}

// ---------------------------------------------------------------- used

/** The questions to answer in full: half own words, half reworded, by the seed. */
export function usedSubset(questions: readonly Question[], n: number, seed: number): Question[] {
  const rng = rngOf(seed + 1);
  const of = (mode: string) =>
    shuffled(
      sortedBy(
        questions.filter((q) => q.mode === mode),
        (q) => q.id,
      ),
      rng,
    );
  const own = of("own_words").slice(0, Math.ceil(n / 2));
  const re = of("reworded").slice(0, Math.floor(n / 2));
  return sortedBy([...own, ...re], (q) => q.id);
}

export async function used(
  parts: Parts,
  loop: LoopDeps,
  input: {
    slug: string;
    file: string;
    n?: number;
    level?: number;
    sections?: string[];
    tags?: string;
  },
  say: Say,
): Promise<number> {
  const out = resultsPathOf(input.file);
  const refused = refusedPath(out);
  if (refused) {
    say(refused);
    return 1;
  }
  const tags = tagsFrom(input.tags, say);
  if (tags === "stop") return 1;
  const file = readQuestions(input.file);
  const s = await start(parts, loop, input.slug, say);
  if (!s) return 1;
  const asker =
    input.level !== undefined || input.sections
      ? await askerOf(parts, s.brain.id, input.level ?? file.asker.level, input.sections)
      : file.asker;
  const subset = usedSubset(file.questions, input.n ?? DEFAULT_USED, file.seed);
  const own = await ownIds(parts, s.brain.id, file);
  const rows: {
    id: string;
    mode: "own_words" | "reworded";
    hit: boolean | null;
    said_known: boolean | null;
    known: number;
    /** With a tag list: how many of the records the Known sentences cite are of each kind. */
    cited_kinds?: Record<string, number>;
    error?: string;
  }[] = [];
  for (const [i, q] of subset.entries()) {
    const reached = s.state.stopped ?? (await runCapReached(parts.data, s.startedUnder));
    if (reached !== null) {
      s.state.stopped = reached;
      break;
    }
    const queued = await parts.data.queueAnswer(
      s.brain.id,
      { question: q.question, asked_by: null, asked_as: asker },
      s.answerBudget,
    );
    s.tasks.push(queued.task);
    const done = await tick(s.deps, queued.task);
    await stopIfNotTaken(parts.data, queued.task, done);
    if (done.why && isCapStop(done.why)) s.state.stopped = done.why;
    if (s.deps.meaning) {
      const refusal = await parts.measure.meaningRefusal(queued.task);
      if (refusal !== null) {
        s.state.meaning = refusal;
        rows.push({
          id: q.id,
          mode: q.mode,
          hit: null,
          said_known: null,
          known: 0,
          error: `the meaning call was not made: ${refusal}`,
        });
        break;
      }
    }
    const answer = await parts.data.answerOfTask(s.brain.id, queued.task);
    if (!answer || answer.ms_total === null) {
      rows.push({
        id: q.id,
        mode: q.mode,
        hit: null,
        said_known: null,
        known: 0,
        error: done.kind === "ran" ? done.why : (done.why ?? "the task was not taken"),
      });
      if (s.state.stopped) break;
      continue;
    }
    // Only a sentence the checks let through is Known. What failed is in Thinking, and never counts.
    const ids = [...new Set(answer.known.flatMap((k) => k.facts))];
    const named_ = await parts.measure.details(s.brain.id, ids);
    rows.push({
      id: q.id,
      mode: q.mode,
      hit: named(asSource(q), named_, own.has(q.fact)),
      said_known: answer.known.length > 0,
      known: answer.known.length,
      ...(tags ? { cited_kinds: countKinds([...new Set(named_.map((d) => d.record))], tags) } : {}),
    });
    if ((i + 1) % 10 === 0) say(`  ${i + 1} of ${subset.length} answers done`);
  }
  const t = tally(rows);
  const said = rows.filter((r) => r.said_known).length;
  const cost = await s.cost();
  await writeYaml(out, {
    ...readResults(out),
    questions_file: input.file,
    used: {
      asker,
      asked: subset.length,
      ...(s.state.stopped
        ? { stopped_at_cap: { answered: answeredOf(rows), of: subset.length } }
        : {}),
      ...(s.state.meaning
        ? {
            stopped_meaning: {
              why: s.state.meaning,
              answered: answeredOf(rows),
              of: subset.length,
            },
          }
        : {}),
      summary: {
        own_words: t.own_words,
        reworded: t.reworded,
        together: t.together,
        not_scored: t.not_scored,
        said_something: said,
        ...(tags
          ? {
              answers_citing_a_look_alike: rows.filter(
                (r) => (r.cited_kinds?.["look-alike"] ?? 0) > 0,
              ).length,
              cited_records_by_kind: rows.reduce(
                (all, r) => addKinds(all, r.cited_kinds ?? {}),
                {} as Record<string, number>,
              ),
            }
          : {}),
      },
      cost_usd: cost,
      results: rows,
    },
  });
  say("Used (the source fact is named under a Known sentence):");
  say(`  ${sayTally("own words", t.own_words)}`);
  say(`  ${sayTally("reworded", t.reworded)}`);
  say(`  ${sayTally("together", t.together)}`);
  say(
    `  The answer said something (a Known sentence): ${said} of ${rows.length - t.not_scored}. Not scored (the answer did not finish): ${t.not_scored}.`,
  );
  say(`Money spent: $${cost}. Results: ${out}`);
  if (s.state.meaning) return meaningStop(say, s.state.meaning, answeredOf(rows), subset.length);
  return s.state.stopped ? capStop(say, s.state.stopped, answeredOf(rows), subset.length) : 0;
}
