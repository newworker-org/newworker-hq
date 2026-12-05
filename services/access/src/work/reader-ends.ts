// Task R19a (switch reader_end_dates, off): the Reader's end dates and "this replaces fact N".
// Pure code, no model and no database. The model proposes; code refuses. A plan or a deadline is
// never an end date. The end date must be written inside the fact's checked quote. A fact that
// says what a value "was" never replaces anything.

import { lower } from "./quote.js";
import { datesIn, sentencesOf } from "./reader-text.js";

/** The card's end-dates part starts at this line. The loop reads the card without it while the switch is off. */
export const END_DATES_MARK = "=== END DATES ===";

/** The part of the card for a source read for a research round (task W4). It comes last. */
export const ROUND_QUESTIONS_MARK = "=== ROUND QUESTIONS ===";

/**
 * The card as the model gets it: the end-dates part only while the switch is on, and the round
 * part only while the source belongs to a research round ("round").
 */
export function cardText(instructions: string, on: boolean, round = false): string {
  const cutAt = instructions.indexOf(`\n${ROUND_QUESTIONS_MARK}`);
  const roundPart = cutAt < 0 ? "" : instructions.slice(cutAt);
  const rest = cutAt < 0 ? instructions : instructions.slice(0, cutAt);
  const at = rest.indexOf(`\n${END_DATES_MARK}`);
  const dates =
    at < 0 ? rest : on ? rest.replace(`\n${END_DATES_MARK}\n`, "\n") : rest.slice(0, at);
  return round && roundPart
    ? dates + roundPart.replace(`\n${ROUND_QUESTIONS_MARK}\n`, "\n")
    : dates;
}

const W = "(?<![\\p{L}\\p{N}])";
const E = "(?![\\p{L}\\p{N}])";
const word = (s: string) => new RegExp(`${W}${s}${E}`, "u");

/** Turkish words that say a value ended or was replaced. One test per word. */
export const TRIGGERS: { word: string; re: RegExp }[] = [
  { word: "kadar", re: word("kadar") },
  { word: "artık", re: word("artık") },
  { word: "yerine", re: word("yerine") },
  { word: "yürürlükten kaldırılmıştır", re: word("yürürlükten\\s+kaldırılmıştır") },
  { word: "sona ermiştir", re: word("sona\\s+ermiştir") },
  { word: "değişik", re: word("değişik") },
];

/** A plan, an offer of the future or a deadline (call: the list is tuned on the working half). */
export const FUTURE_OR_DEADLINE: RegExp[] = [
  /(?<![\p{L}\p{N}])\p{L}{1,}(?:ecek|acak)\p{L}{0,4}(?![\p{L}\p{N}])/u,
  /(?<![\p{L}\p{N}])\p{L}{1,}(?:meli|malı)\p{L}{0,4}(?![\p{L}\p{N}])/u,
  word("teslim"),
  word("son\\s+başvuru"),
  word("son\\s+tarih"),
  word("son\\s+gün"),
  word("en\\s+geç"),
  word("vade\\p{L}*"),
  word("planlan\\p{L}*"),
  word("hedef\\p{L}*"),
  word("öngörül\\p{L}*"),
  word("gelecek"),
];

/** A value that is told as the old one: it never replaces anything. */
const OLD_VALUE: RegExp[] = [word("eski"), word("önceki"), word("idi"), word("ydi"), word("imiş")];

const has = (res: RegExp[], text: string) => {
  const t = lower(text.normalize("NFC"));
  return res.some((r) => r.test(t));
};
export const hasTrigger = (text: string) =>
  has(
    TRIGGERS.map((t) => t.re),
    text,
  );
export const hasFutureOrDeadline = (text: string) => has(FUTURE_OR_DEADLINE, text);
export const hasOldValue = (text: string) => has(OLD_VALUE, text);

export type EndDate = { trueTo: string } | { drop: string } | null;

/**
 * The end date of one fact. Null when the model gave none. A drop says why (counted). The date
 * must be one of the dates written in the quote, and the sentence that holds it must have a
 * trigger word and no future or deadline word.
 */
export function endDateOf(given: unknown, quote: string): EndDate {
  if (given === undefined || given === null || given === "") return null;
  const wanted = typeof given === "string" ? (datesIn(given)[0]?.iso ?? null) : null;
  if (!wanted) return { drop: "end_bad_date" };
  const sentences = sentencesOf(quote.normalize("NFC")).filter((s) =>
    datesIn(s).some((d) => d.iso === wanted),
  );
  if (sentences.length === 0) return { drop: "end_not_in_quote" };
  if (sentences.some(hasFutureOrDeadline)) return { drop: "end_deadline" };
  if (!sentences.some(hasTrigger)) return { drop: "end_no_trigger" };
  return { trueTo: wanted };
}

/** The first date of a quote that is not `except`, as the start of the period. Null when none. */
export function firstDateExcept(text: string, except: string): string | null {
  const hit = [...datesIn(text)].sort((a, b) => a.start - b.start).find((d) => d.iso !== except);
  return hit?.iso ?? null;
}

export type Side = {
  /** Position in the reply, counted from 1. */
  pos: number;
  aboutId: string | null;
  section: string;
  /** Where the quote sits among the batch's passages. */
  passageAt: number;
  quote: string;
  trueFrom: string | null;
  dateBasis: string | null;
  trueTo: string | null;
};

/**
 * Why fact `b` may not replace fact `a`, or null when it may, with the day `a` closes. Both must
 * be about the same thing and the same section, `b`'s quote in `a`'s passage or the next one.
 * `b` must not be told as the old value, and holds no plan or deadline. The closing day is the
 * end date of `a` (written in its quote), else the stated start of `b`.
 */
export function linkProblem(a: Side, b: Side): { problem: string } | { closeOn: string } {
  if (a.pos >= b.pos) return { problem: "ref_not_earlier" };
  if (a.aboutId === null || a.aboutId !== b.aboutId) return { problem: "ref_other_thing" };
  if (a.section !== b.section) return { problem: "ref_other_section" };
  if (b.passageAt !== a.passageAt && b.passageAt !== a.passageAt + 1) return { problem: "ref_far" };
  if (hasOldValue(b.quote)) return { problem: "ref_old_value" };
  if (hasFutureOrDeadline(b.quote)) return { problem: "ref_deadline" };
  const closeOn = a.trueTo ?? (b.dateBasis === "stated" ? b.trueFrom : null);
  if (!closeOn) return { problem: "ref_no_date" };
  if (a.trueTo === null && !hasTrigger(b.quote)) return { problem: "ref_no_trigger" };
  if (a.trueFrom && closeOn < a.trueFrom) return { problem: "ref_before_start" };
  return { closeOn };
}
