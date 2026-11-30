// Marking by answer key (task M2). Pure: the file's keys and the answers' Known sentences in, a
// mark for each question out. Code only, no model, no person. Nothing here prints or keeps text:
// the counts and the marks (id, kind, set, mark, item numbers) are all that leaves.
//
// The rules (calls, except where the brief says):
//  - A form is found when it stands in the Known sentences only (never Thinking), after the Turkish
//    fold, lower case and one space between words, on word edges: "15" is not in "150", "2015"
//    or "15,5", "yok" not in "yoksa". Digits and words count as listed: "on beş" is not 15.
//  - Word endings (task M3, one general rule): a form also counts when the answer holds it as the
//    start of a word followed by a Turkish ending (a closed list, ending chains allowed) or an
//    English plural, so "depo" is in "deposunda" and "teslimat" in "teslimatlar". Not any trailing
//    letters: "on" is not in "onay", "kar" not in "kargo", "yok" not in "yoksa" (the conditional
//    "-sa" is left out on purpose). The form's last word needs 4 letters or more, and a form that
//    ends in a digit or a sign takes an ending only after an apostrophe (which the word edge
//    already allowed). (Coordinator's call:) a stem that ends in p, ç, t or k also matches with
//    b, c, d or ğ ("nk" becomes "ng") when an ending that starts with a vowel follows:
//    "kitap" in "kitabı", "renk" in "rengi". No key or question file is touched.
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

const tidy = (text: string) =>
  fold(text)
    .replace(/[\u2019\u02bc]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether the form stands in the text on word edges, with no ending (the M2 rule; the one change is that the fold of this file also turns \u2019 and \u02bc into an apostrophe). */
export function formFoundExact(form: string, known: string): boolean {
  const f = tidy(form);
  if (f === "") return false;
  // A number is not found inside a bigger one: "15" is not in "15,5" or "1.150".
  const re = new RegExp(`(?<![\\p{L}\\p{N}]|\\d[.,])${escapeRe(f)}(?![\\p{L}\\p{N}]|[.,]\\d)`, "u");
  return re.test(tidy(known));
}

// The endings, in folded form (ı, ş, ç, ü stay as they are). H is one of ı i u ü. Order in a
// chain: plural, possessive, case, copula, "-ki". Vowel harmony is not enforced: names and loan
// words break it. Left out on purpose: "-sa/-se", personal endings, and endings that make new
// words (-li, -siz, -cı, -lik). (Coordinator's call, from a checker:) the first-person possessives
// (-m, -Hm, -mHz, -HmHz, "my" and "our") are left out too: company answers do not say "my", and
// with them a verb stem matched its own negative ("kapat" in "kapatmadı", "kale" in "kalem").
const H = "[ıiuü]";
const PLURAL = "(?:lar|ler)";
const POSSESSIVE = `(?:${H}n|${H}|s${H}|n|${H}n${H}z|n${H}z)`;
const CASE = `(?:[ae]|y[ae]|n[ae]|${H}|y${H}|n${H}|[dt][ae]|nd[ae]|[dt][ae]n|nd[ae]n|${H}n|n${H}n|y?l[ae]|[cç][ae])`;
const COPULA = `(?:[dt]${H}r|[dt]${H}|m${H}[şs]|y[dm]${H}[rş]?)`;
const CHAIN = new RegExp(`^(?:${PLURAL}?${POSSESSIVE}?${CASE}?${COPULA}?(?:ki)?)$`, "u");
const ENGLISH = /^(?:s|es)$/;
const VOWEL = /^[aeıioöuü]/;
/** The shortest last word that takes an ending. */
export const FLOOR = 4;
const SOFT: Record<string, string> = { p: "b", ç: "c", t: "d", k: "ğ" };

export type How = "exact" | "one_letter" | "chain" | "soften" | "english";
const RANK: How[] = ["exact", "one_letter", "chain", "english", "soften"];

/** Letters in the form's last word, or 0 when the form ends in anything but a letter. */
export function floorLetters(form: string): number {
  const f = tidy(form);
  if (!/\p{L}$/u.test(f)) return 0;
  return [...(f.split(" ").pop() ?? "")].filter((c) => /\p{L}/u.test(c)).length;
}

/** The softened stem of a folded form ("kitap" to "kitab", "renk" to "reng"), or null. */
function softStem(f: string): string | null {
  const last = f.slice(-1);
  const soft = SOFT[last];
  if (soft === undefined) return null;
  return f.slice(0, -1) + (last === "k" && f.slice(-2, -1) === "n" ? "g" : soft);
}

/** How the form is found in the text (best way first), or null. */
export function formHow(form: string, known: string): How | null {
  if (formFoundExact(form, known)) return "exact";
  const f = tidy(form);
  if (f === "" || floorLetters(f) < FLOOR) return null;
  const text = tidy(known);
  const found = new Set<How>();
  const scan = (stem: string, soft: boolean) => {
    const re = new RegExp(`(?<![\\p{L}\\p{N}]|\\d[.,])${escapeRe(stem)}(\\p{L}+)`, "gu");
    for (const m of text.matchAll(re)) {
      const suffix = m[1] ?? "";
      if (/\p{N}/u.test(text[m.index + m[0].length] ?? "")) continue;
      if (CHAIN.test(suffix) && (!soft || VOWEL.test(suffix))) {
        found.add(soft ? "soften" : suffix.length === 1 ? "one_letter" : "chain");
      } else if (!soft && ENGLISH.test(suffix)) found.add("english");
    }
  };
  scan(f, false);
  const soft = softStem(f);
  if (soft !== null) scan(soft, true);
  return RANK.find((h) => found.has(h)) ?? null;
}

/** Whether the form stands in the text on word edges, or with a Turkish ending or English plural. */
export const formFound = (form: string, known: string): boolean => formHow(form, known) !== null;

/** One question's mark. "known" is the Known sentences of its latest answer, or null for no answer. */
export function keyMarkOne(
  q: ExamFile["questions"][number],
  known: string[] | null,
  found: (form: string, text: string) => boolean = formFound,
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
  const items = q.answer_key.flatMap((forms, i) =>
    forms.some((f) => found(f, text)) ? [i + 1] : [],
  );
  const mark =
    items.length === q.answer_key.length ? "right" : items.length > 0 ? "partly" : "wrong";
  return { ...base, found_items: items, mark };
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
