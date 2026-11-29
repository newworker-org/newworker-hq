// Marking by answer key (task M2). Pure: the file's keys and the answers' Known sentences in, a
// mark for each question out. Code only, no model, no person. Nothing here prints or keeps text:
// the counts and the marks (id, kind, set, mark, item numbers) are all that leaves.
//
// The rules (calls, except where the brief says):
//  - A form is found when it stands in the Known sentences only (never Thinking), after the Turkish
//    fold, lower case and one space between words, on word edges: "15" is not in "150", "2015"
//    or "15,5", "yok" not in "yoksa". Digits and words count as listed: "on beş" is not 15.
//  - Key-right: every item has a form found. Partly: some items, not all. Wrong: none, or no answer.
//  - Kind absent: key-right when the answer has no Known sentence. A Known sentence there is
//    "answered an absent question". No answer at all is wrong or empty.
//  - No answer_key (and not absent): not key-marked, counted apart, never right.

import { fold } from "../work/fold.js";
import type { ExamFile } from "./questions.js";

export type Mark = "right" | "partly" | "wrong" | "not_key_marked";
export type KeyRow = {
  id: string;
  kind: string;
  set: string;
  mark: Mark;
  /** 1-based numbers of the items with a form found */
  found_items: number[];
  filled: boolean;
  answered_absent: boolean;
};

const tidy = (text: string) => fold(text).replace(/\s+/g, " ").trim();
const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether the form stands in the text, on word edges. Both are tidied the same way first. */
export function formFound(form: string, known: string): boolean {
  const f = tidy(form);
  if (f === "") return false;
  // A number is not found inside a bigger one: "15" is not in "15,5" or "1.150".
  const re = new RegExp(`(?<![\\p{L}\\p{N}]|\\d[.,])${escapeRe(f)}(?![\\p{L}\\p{N}]|[.,]\\d)`, "u");
  return re.test(tidy(known));
}

/** One question's mark. "known" is the Known sentences of its latest answer, or null for no answer. */
export function keyMarkOne(
  q: ExamFile["questions"][number],
  known: string[] | null,
): Omit<KeyRow, "id" | "set"> {
  const text = (known ?? []).join("\n");
  const filled = (known?.length ?? 0) > 0;
  const base = { kind: q.file_kind, found_items: [] as number[], filled, answered_absent: false };
  if (q.file_kind === "absent") {
    return {
      ...base,
      mark: known !== null && !filled ? "right" : "wrong",
      answered_absent: filled,
    };
  }
  if (!q.answer_key) return { ...base, mark: "not_key_marked" };
  const found = q.answer_key.flatMap((forms, i) =>
    forms.some((f) => formFound(f, text)) ? [i + 1] : [],
  );
  const mark =
    found.length === q.answer_key.length ? "right" : found.length > 0 ? "partly" : "wrong";
  return { ...base, found_items: found, mark };
}

export function keyMarks(file: ExamFile, knownOf: (body: string) => string[] | null): KeyRow[] {
  return file.questions.map((q, i) => ({
    id: q.id ?? `q${i + 1}`,
    set: q.set ?? "none",
    ...keyMarkOne(q, knownOf(q.question)),
  }));
}

export type Counts = {
  n: number;
  known: number;
  right: number;
  partly: number;
  wrong: number;
  not_key_marked: number;
  answered_absent: number;
};
const none = (): Counts => ({
  n: 0,
  known: 0,
  right: 0,
  partly: 0,
  wrong: 0,
  not_key_marked: 0,
  answered_absent: 0,
});

export function tally(rows: KeyRow[], by: (r: KeyRow) => string | null = () => null) {
  const groups = new Map<string | null, Counts>();
  for (const r of rows) {
    const c = groups.get(by(r)) ?? none();
    c.n += 1;
    if (r.filled) c.known += 1;
    c[r.mark] += 1;
    if (r.answered_absent) c.answered_absent += 1;
    groups.set(by(r), c);
  }
  return groups;
}

const line = (name: string, c: Counts) =>
  `${name}: Known filled ${c.known} of ${c.n}, key-right ${c.right}, partly ${c.partly}, wrong or empty ${c.wrong}, not key-marked ${c.not_key_marked}.`;

/** The lines for the screen: counts only, never a question, key or answer. */
export function keyLines(rows: KeyRow[]): string[] {
  const out: string[] = [];
  const all = tally(rows).get(null) ?? none();
  out.push(line("All", all));
  out.push(`Answered an absent question: ${all.answered_absent}.`);
  for (const [k, c] of [...tally(rows, (r) => r.kind)].sort()) out.push(line(`Kind ${k}`, c));
  for (const [k, c] of [...tally(rows, (r) => r.set)].sort()) out.push(line(`Set ${k}`, c));
  return out;
}
