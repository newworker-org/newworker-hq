// The scoreboard of an exam run (task C1). Pure: key-marks, what each answer cost, how long it
// took, and the passages it was sent in, out; counts out. Code only, no model, no person.
// Nothing here prints or keeps the text of a question, key, answer or source.
//
// Seven numbers, each also by kind (the file's kind):
//  1. right (key-right), and partly apart
//  2. wrong when answered: filled (Known not empty) and neither right nor partly, out of filled
//     (a filled answer to an absent question is wrong, as in key.ts)
//  3. refused rightly: an absent question with no Known sentence, out of the absent ones,
//     and the reverse: absent questions that were answered
//  4. right passage found: a passage with the source's words was among those sent. A source quote
//     may be pieces joined by an ellipsis ("…", "...", "[...]") or " | ", and its file field may
//     name several files joined by "+". Strict (the headline): every piece is found in some sent
//     passage of the named files. Loose: at least one piece is.
//  5. seconds: middle and slowest per answer
//  6. dollars an answer, from the run's steps
//  7. short searches: answers sent fewer passages than were asked for
//
// A question with no source is not counted in 4. An answer with no "sent" step (a run made before
// the Answerer wrote one) is counted apart and left out of 4 and 7: never guessed.

import { findAll } from "../work/quote.js";
import type { KeyRow } from "./key.js";

/** How many passages the Answerer asks the search for. */
export const ASKED_PASSAGES = 20;

export type SentPassage = { id: string; file: string | null; body: string };
export type AnswerFacts = {
  ms: number | null;
  /** Sum of the answer task's step costs, in dollars. */
  cost: number;
  /** The passages sent, or null when the run has no "sent" step for this answer. */
  sent: SentPassage[] | null;
  /** How many ids the "sent" step names (more than `sent` if a passage is gone from the Brain). */
  sentCount?: number | null;
};
export type ScoreInput = {
  row: KeyRow;
  source: { file: string; quote: string } | null;
  /** null: no answer at all */
  answer: AnswerFacts | null;
};

const PIECE_BREAK = /\s*(?:\[\s*(?:…|\.\.\.)\s*\]|…|\.{3}|\n+|\s\|\s)\s*/u;
const wordsOf = (text: string) => text.split(/\s+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/**
 * The pieces of a source quote that are looked for one by one. At least two words each; a quote
 * with no piece that long is looked for whole.
 */
export function quotePieces(quote: string): string[] {
  const whole = quote.trim();
  const pieces = whole.split(PIECE_BREAK).filter((p) => wordsOf(p) >= 2);
  return pieces.length > 0 ? pieces : whole === "" ? [] : [whole];
}

/** The files a source names: the field cut at "+". */
export const sourceFiles = (file: string): string[] =>
  file
    .split("+")
    .map((f) => f.trim())
    .filter((f) => f !== "");

export type Found = { pieces: number; found: number };

/** How many pieces of the quote some sent passage of the named files holds (the one finder). */
export function piecesFound(
  source: { file: string; quote: string },
  sent: readonly SentPassage[],
): Found {
  const files = new Set(sourceFiles(source.file));
  const bodies = sent.filter((p) => p.file !== null && files.has(p.file)).map((p) => p.body);
  const pieces = quotePieces(source.quote);
  const found = pieces.filter((piece) => bodies.some((b) => findAll(b, piece).length > 0)).length;
  return { pieces: pieces.length, found };
}

export type Tally = {
  n: number;
  answered: number;
  filled: number;
  right: number;
  partly: number;
  wrong_when_answered: number;
  absent: number;
  refused_rightly: number;
  absent_answered: number;
  with_source: number;
  /** answers with a source and a "sent" step: the base of the two numbers below */
  judged_passage: number;
  passage_strict: number;
  passage_loose: number;
  no_sent_step: number;
  short_searches: number;
  searched: number;
  seconds_median: number | null;
  seconds_slowest: number | null;
  dollars_total: number;
  dollars_per_answer: number | null;
};

export type AnswerLine = {
  id: string;
  kind: string;
  seconds: number | null;
  dollars: number | null;
  sent: number | null;
  pieces: number | null;
  found: number | null;
};

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};

export function scoreOne(inputs: ScoreInput[], asked = ASKED_PASSAGES): Tally {
  const t: Tally = {
    n: inputs.length,
    answered: 0,
    filled: 0,
    right: 0,
    partly: 0,
    wrong_when_answered: 0,
    absent: 0,
    refused_rightly: 0,
    absent_answered: 0,
    with_source: 0,
    judged_passage: 0,
    passage_strict: 0,
    passage_loose: 0,
    no_sent_step: 0,
    short_searches: 0,
    searched: 0,
    seconds_median: null,
    seconds_slowest: null,
    dollars_total: 0,
    dollars_per_answer: null,
  };
  const seconds: number[] = [];
  for (const { row, source, answer } of inputs) {
    if (answer) {
      t.answered += 1;
      t.dollars_total += answer.cost;
      if (answer.ms !== null) seconds.push(answer.ms / 1000);
    }
    if (row.filled) t.filled += 1;
    if (row.mark === "right") t.right += 1;
    if (row.mark === "partly") t.partly += 1;
    if (row.filled && row.mark === "wrong") t.wrong_when_answered += 1;
    if (row.kind === "absent") {
      t.absent += 1;
      if (answer && !row.filled) t.refused_rightly += 1;
      if (row.answered_absent) t.absent_answered += 1;
    }
    if (source) t.with_source += 1;
    if (answer && answer.sent === null) t.no_sent_step += 1;
    if (answer?.sent) {
      t.searched += 1;
      if ((answer.sentCount ?? answer.sent.length) < asked) t.short_searches += 1;
      if (source) {
        t.judged_passage += 1;
        const f = piecesFound(source, answer.sent);
        if (f.pieces > 0 && f.found === f.pieces) t.passage_strict += 1;
        if (f.found > 0) t.passage_loose += 1;
      }
    }
  }
  t.seconds_median = median(seconds);
  t.seconds_slowest = seconds.length ? Math.max(...seconds) : null;
  t.dollars_per_answer = t.answered > 0 ? t.dollars_total / t.answered : null;
  return t;
}

export type Scoreboard = { all: Tally; by_kind: Record<string, Tally>; answers: AnswerLine[] };

export function scoreboard(inputs: ScoreInput[], asked = ASKED_PASSAGES): Scoreboard {
  const kinds = [...new Set(inputs.map((i) => i.row.kind))].sort();
  const answers = inputs.map(({ row, source, answer }): AnswerLine => {
    const f = source && answer?.sent ? piecesFound(source, answer.sent) : null;
    return {
      id: row.id,
      kind: row.kind,
      seconds: answer && answer.ms !== null ? answer.ms / 1000 : null,
      dollars: answer ? answer.cost : null,
      sent: answer?.sent ? (answer.sentCount ?? answer.sent.length) : null,
      pieces: f ? f.pieces : null,
      found: f ? f.found : null,
    };
  });
  const by_kind: Record<string, Tally> = {};
  for (const k of kinds)
    by_kind[k] = scoreOne(
      inputs.filter((i) => i.row.kind === k),
      asked,
    );
  return { all: scoreOne(inputs, asked), by_kind, answers };
}

const of = (a: number, b: number) => `${a} of ${b}`;
const sec = (x: number | null) => (x === null ? "none" : x.toFixed(1));
const usd = (x: number | null) => (x === null ? "none" : `$${x.toFixed(4)}`);

/** The screen lines for one tally: counts only. */
export function scoreLines(name: string, t: Tally): string[] {
  const lines = [
    `${name}: right ${t.right} (partly ${t.partly}) of ${t.n}.`,
    `${name}: wrong when answered ${of(t.wrong_when_answered, t.filled)} filled.`,
    `${name}: refused rightly ${of(t.refused_rightly, t.absent)} absent; absent answered ${t.absent_answered}.`,
    `${name}: right passage found, all pieces ${of(t.passage_strict, t.judged_passage)}; at least one piece ${of(t.passage_loose, t.judged_passage)}.`,
    `${name}: seconds an answer, middle ${sec(t.seconds_median)}, slowest ${sec(t.seconds_slowest)}.`,
    `${name}: dollars an answer ${usd(t.dollars_per_answer)}, in all ${usd(t.dollars_total)}.`,
    `${name}: short searches ${of(t.short_searches, t.searched)} answers searched.`,
  ];
  if (t.no_sent_step > 0)
    lines.push(
      `${name}: ${t.no_sent_step} answer(s) have no "sent" step; left out of passage numbers.`,
    );
  return lines;
}

export function scoreboardLines(b: Scoreboard): string[] {
  return [
    ...scoreLines("Score", b.all),
    ...Object.entries(b.by_kind).flatMap(([k, t]) => scoreLines(`Score, kind ${k}`, t)),
  ];
}
