// The questions typed the way people type (task B1b, part c). From a question file, three new
// ones beside it:
//   folded  no Turkish letters (ç c, ğ g, ı i, İ I, ö o, ş s, ü u, â a, î i, û u), by code;
//   caps    all capitals by the Turkish rule (i to İ, ı to I), by code;
//   short   3 to 6 words, as a person types into a search box, by the small model, with code
//           refusing a short question that drops every name or adds a value (a number or a date).
// Each new question keeps the source question's id, fact, file, mode and quote, so `found` and
// `used` score it exactly like the original. Pure apart from `ask`.

import { z } from "zod";
import { flat } from "../lookalike/flat.js";
import { jsonOf } from "../work/answerer.js";
import type { Question } from "./file.js";
import { numbersOf } from "./text.js";
import { block } from "./write.js";

const FROM = "çÇğĞıİöÖşŞüÜâÂîÎûÛ";
const TO = "cCgGiIoOsSuUaAiIuU";

/** No Turkish letters: ç c, ğ g, ı i, İ I, ö o, ş s, ü u, â a, î i, û u (capitals too). */
export function folded(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFC")) {
    const at = FROM.indexOf(ch);
    out += at >= 0 ? (TO[at] as string) : ch;
  }
  return out;
}

/** All capitals, the Turkish way: i becomes İ and ı becomes I. */
export const caps = (text: string): string => text.normalize("NFC").toLocaleUpperCase("tr");

export const TYPED = ["folded", "caps", "short"] as const;
export type Typed = (typeof TYPED)[number];

// ---------------------------------------------------------------- short

export const SHORT_SKIPS = ["no_reply", "word_count", "drops_names", "adds_value"] as const;
export type ShortSkip = (typeof SHORT_SKIPS)[number];
export type ShortWritten =
  | { ok: true; question: string; tries: number }
  | { ok: false; why: ShortSkip; tries: number };

const Reply = z.object({ question: z.string().trim().min(3).max(120) });

/** Words that open a question and are no name. */
const OPENERS = new Set(
  "ne nedir neden nasil nerede nereye nereden hangi hangisi hangileri kim kimin kime kimden kac kadar niye niçin nicin ne zaman acaba var mi mı mu mü what which who how when where why is are does do can".split(
    " ",
  ),
);

const wordsOf = (q: string) =>
  q
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter((w) => /[\p{L}\p{N}]/u.test(w));

/** The name words of a question: capitals that are not the opening word, acronyms, and an opening name. */
export function namesOf(question: string): string[] {
  const words = wordsOf(question);
  const out: string[] = [];
  words.forEach((w, i) => {
    const first = w.charAt(0);
    const upper = first !== first.toLocaleLowerCase("tr");
    const acronym = w.length >= 2 && w === w.toLocaleUpperCase("tr") && /\p{L}/u.test(w);
    const word = w.split(/['’]/)[0] as string;
    if (word.length < 3 && !acronym) return;
    if (acronym || (upper && (i > 0 || !OPENERS.has(flat(word))))) out.push(word);
  });
  return out;
}

/** Whether two words are the same name by their start (Turkish adds endings): the first 5 letters, at least 3. */
const sameName = (a: string, b: string) => {
  const x = flat(a);
  const y = flat(b);
  const k = Math.min(5, x.length, y.length);
  return k >= 3 && x.slice(0, k) === y.slice(0, k);
};

/** Why a short question is refused, or null. `source` is the question it was made from. */
export function refuseShort(short: string, source: string): ShortSkip | null {
  const n = wordsOf(short).length;
  if (n < 3 || n > 6) return "word_count";
  const names = namesOf(source);
  const mine = wordsOf(short);
  if (names.length > 0 && !names.some((nm) => mine.some((w) => sameName(w, nm))))
    return "drops_names";
  const had = numbersOf(source);
  for (const x of numbersOf(short)) if (!had.has(x)) return "adds_value";
  return null;
}

const WHY: Record<ShortSkip, string> = {
  no_reply: "the reply was not the form {question}",
  word_count: "it must have 3 to 6 words",
  drops_names: "it dropped every name of the question. Keep the names",
  adds_value: "it holds a number or date that the question does not have. Add no value",
};

/** Up to two asks. `ask` answers the model's text, or null when no usable text came back. */
export async function shortQuestion(
  ask: (content: string) => Promise<string | null>,
  source: string,
): Promise<ShortWritten> {
  let why: ShortSkip = "no_reply";
  for (let tries = 1; tries <= 2; tries++) {
    const text = await ask(
      block("SHORT: write the question as a person types it into a search box.", {
        question: source,
        ...(tries === 2 ? { last_try_was_refused_because: WHY[why] } : {}),
      }),
    );
    const parsed = text === null ? null : Reply.safeParse(jsonOf(text));
    if (!parsed?.success) {
      why = "no_reply";
      continue;
    }
    const refused = refuseShort(parsed.data.question, source);
    if (refused) {
      why = refused;
      continue;
    }
    return { ok: true, question: parsed.data.question, tries };
  }
  return { ok: false, why, tries: 2 };
}

/** The same question with its new text. Everything else stays: id, mode, fact, record, file, hash, quote, seed. */
export const withText = (q: Question, question: string): Question => ({ ...q, question });
