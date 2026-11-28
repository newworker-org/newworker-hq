// The leak guard (E6, spec section 6, attack must-fix 1). Before every exam run, and as its own
// command, with the Turkish folding of src/work/quote.ts (case, quote marks, line-break hyphens,
// white space) and I, İ, ı, i as one letter:
//   - a passage that holds a question's own words, all of them, refuses the run (a loaded copy of
//     the exam file looks like that);
//   - a passage that holds five words in a row of a true answer is a warning, listed in the run's
//     output and in its code_check, and does not refuse (call: true answers often quote their source).
//
// Pure: the passages come from the data module (src/data/exam.ts), the answers too.

import { normal } from "../work/quote.js";

/** Words in a row that make a copy. */
export const LEAK_WORDS = 5;

/** The words of a text as the guard compares them: folded, and cut at everything that is not a letter or a digit. */
export function words(text: string): string[] {
  // normal() is the Turkish folding of quote.ts. On top of it the guard, a safety net, makes
  // I, İ, ı and i one letter and drops accents, so "IZMIR" and "İzmir" match.
  return normal(text)
    .text.replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "");
}

/** Every run of LEAK_WORDS words of a true answer, as one string, once. Empty when the answer is shorter. */
export function windowsOf(answer: string): string[] {
  const w = words(answer);
  const out = new Set<string>();
  for (let i = 0; i + LEAK_WORDS <= w.length; i++) out.add(w.slice(i, i + LEAK_WORDS).join(" "));
  return [...out];
}

export type TrueAnswer = { id: string; answer: string };
export type Leak = { question: string; passage: string; words: string };

/** A question of fewer words than this only warns when a passage holds it: "Kim?" is in any text. */
export const QUESTION_COPY_WORDS = 5;

/** A question's own words, folded and joined. A passage that holds all of them is a copy of the exam. */
export const questionKey = (question: string) => words(question).join(" ");

/**
 * The questions whose whole words are in a passage. A question of 5 words or more refuses the run
 * ("copy"); a shorter one is only a warning, because ordinary text holds it (call).
 */
export function findQuestionCopies(
  questions: { id: string; body: string }[],
  passages: { id: string; body: string }[],
): (Leak & { short: boolean })[] {
  const keys = questions
    .map((q) => ({ id: q.id, key: questionKey(q.body) }))
    .filter((q) => q.key !== "");
  const out: (Leak & { short: boolean })[] = [];
  for (const p of passages) {
    const padded = ` ${words(p.body).join(" ")} `;
    for (const q of keys) {
      if (padded.includes(` ${q.key} `)) {
        out.push({
          question: q.id,
          passage: p.id,
          words: q.key,
          short: q.key.split(" ").length < QUESTION_COPY_WORDS,
        });
      }
    }
  }
  return out;
}

/**
 * The true answers that are in these passages. A warning, not a refusal: true answers often quote
 * their source.
 * "windows" are made once (windowsOf), so a guard
 * over many passages does not fold an answer again for each one.
 */
export function findLeaks(
  prepared: { id: string; windows: string[] }[],
  passages: { id: string; body: string }[],
): Leak[] {
  const leaks: Leak[] = [];
  for (const p of passages) {
    const padded = ` ${words(p.body).join(" ")} `;
    for (const q of prepared) {
      const hit = q.windows.find((w) => padded.includes(` ${w} `));
      if (hit !== undefined) leaks.push({ question: q.id, passage: p.id, words: hit });
    }
  }
  return leaks;
}

export const prepare = (answers: TrueAnswer[]) =>
  answers.map((a) => ({ id: a.id, windows: windowsOf(a.answer) }));
