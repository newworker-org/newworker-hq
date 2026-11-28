// The leak guard (E6, spec section 6, attack must-fix 1). Before every exam run, and as its own
// command, no passage of the Brain may hold a true answer word for word: at least five words of
// it in a row, with the Turkish folding of src/work/quote.ts (case, quote marks, line-break
// hyphens, white space). If one does, the exam is not run, because the engine would be reading
// its own answer key.
//
// Pure: the passages come from the data module (src/data/exam.ts), the answers too.

import { normal } from "../work/quote.js";

/** Words in a row that make a copy. */
export const LEAK_WORDS = 5;

/** The words of a text as the guard compares them: folded, and cut at everything that is not a letter or a digit. */
export function words(text: string): string[] {
  return normal(text)
    .text.split(/[^\p{L}\p{N}]+/u)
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

/**
 * The true answers that are in these passages. "windows" are made once (windowsOf), so a guard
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
