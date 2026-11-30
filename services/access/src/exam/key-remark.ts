// pnpm engine:exam key-remark --file <questions.yaml> --run <name>=<sheets folder or file> ...
//                             [--scores <folder of <name>/key-marks.json>]
// Marks answer FILES (task M3) by the question file's keys, with the old matcher (exact word
// edges) and the new one (Turkish endings) side by side. Free: no database, no model. It reads
// the files and prints counts only; it writes nothing. An error names a place or a question id,
// never a question, key or answer. Answers are matched to questions by id, or by the question's text when the sheet's ids are not the file's.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { load } from "js-yaml";
import {
  FLOOR,
  floorLetters,
  formFound,
  formFoundExact,
  formHow,
  type How,
  keyMarkOne,
} from "./key.js";
import { type ExamFile, problemPlaces, readQuestionFile } from "./questions.js";
import { sentenceText } from "./run.js";
import { scoreLines } from "./scoreboard.js";

type Question = ExamFile["questions"][number];

/** Every object with an id and a "known" list, wherever it stands in a YAML or JSON value. */
function collect(value: unknown, into: Map<string, string[]>) {
  if (Array.isArray(value)) {
    for (const v of value) collect(v, into);
  } else if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    if (typeof o.id === "string" && Array.isArray(o.known)) {
      const known = o.known.map(sentenceText);
      into.set(o.id, known);
      // The stored sheets carry their own ids; the question text is the second way to match.
      if (typeof o.question === "string") into.set(`text:${o.question}`, known);
    } else for (const v of Object.values(o)) collect(v, into);
  }
}

/** The answers of one run: a file, or every .yaml, .yml, .json and .jsonl file of a folder. */
export function readAnswers(path: string): Map<string, string[]> {
  const files = statSync(path).isDirectory()
    ? readdirSync(path)
        .filter((f) => [".yaml", ".yml", ".json", ".jsonl"].includes(extname(f)))
        .sort()
        .map((f) => join(path, f))
    : [path];
  const out = new Map<string, string[]>();
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    const ext = extname(f);
    if (ext === ".jsonl") {
      for (const l of text.split("\n").filter((x) => x.trim() !== "")) collect(JSON.parse(l), out);
    } else collect(ext === ".json" ? JSON.parse(text) : load(text), out);
  }
  return out;
}

export type Tallies = {
  right: number;
  partly: number;
  wrong_when_answered: number;
  not_key_marked: number;
  refused_rightly: number;
  answered_absent: number;
};
const zero = (): Tallies => ({
  right: 0,
  partly: 0,
  wrong_when_answered: 0,
  not_key_marked: 0,
  refused_rightly: 0,
  answered_absent: 0,
});

export type RemarkResult = {
  matched: number;
  total: number;
  old: Tallies;
  new: Tallies;
  by_kind: Record<string, { old: Tallies; new: Tallies }>;
  /** items found by the new rule that the old one missed, by how */
  gained: Record<Exclude<How, "exact">, number>;
  items_newly_found: number;
  changed_questions: number;
  forms_under_floor: number;
  forms_digit_or_sign: number;
  forms: number;
};

function add(t: Tallies, m: ReturnType<typeof keyMarkOne>) {
  if (m.kind === "absent") {
    if (m.mark === "right") t.refused_rightly += 1;
    if (m.answered_absent) t.answered_absent += 1;
  } else if (m.mark === "right") t.right += 1;
  else if (m.mark === "partly") t.partly += 1;
  else if (m.mark === "not_key_marked") t.not_key_marked += 1;
  else if (m.filled) t.wrong_when_answered += 1;
}

export function remark(file: ExamFile, answers: Map<string, string[]>): RemarkResult {
  const r: RemarkResult = {
    matched: 0,
    total: file.questions.length,
    old: zero(),
    new: zero(),
    by_kind: {},
    gained: { one_letter: 0, chain: 0, soften: 0, english: 0 },
    items_newly_found: 0,
    changed_questions: 0,
    forms_under_floor: 0,
    forms_digit_or_sign: 0,
    forms: 0,
  };
  file.questions.forEach((q: Question, i) => {
    const id = q.id ?? `q${i + 1}`;
    const known = answers.get(id) ?? answers.get(`text:${q.question}`) ?? null;
    if (known !== null) r.matched += 1;
    const o = keyMarkOne(q, known, formFoundExact);
    const n = keyMarkOne(q, known);
    const k = r.by_kind[q.file_kind] ?? { old: zero(), new: zero() };
    r.by_kind[q.file_kind] = k;
    add(r.old, o);
    add(r.new, n);
    add(k.old, o);
    add(k.new, n);
    if (o.mark !== n.mark) r.changed_questions += 1;
    const text = (known ?? []).join("\n");
    for (const forms of q.answer_key ?? []) {
      for (const f of forms) {
        r.forms += 1;
        const letters = floorLetters(f);
        if (letters === 0) r.forms_digit_or_sign += 1;
        else if (letters < FLOOR) r.forms_under_floor += 1;
      }
    }
    (q.answer_key ?? []).forEach((forms) => {
      if (forms.some((f) => formFoundExact(f, text)) || !forms.some((f) => formFound(f, text)))
        return;
      const hows = forms.flatMap((f) => formHow(f, text) ?? []);
      const best = (["one_letter", "chain", "english", "soften"] as const).find((h) =>
        hows.includes(h),
      );
      if (best && known !== null) {
        r.gained[best] += 1;
        r.items_newly_found += 1;
      }
    });
  });
  return r;
}

const t = (x: Tallies) =>
  `right ${x.right}, partly ${x.partly}, wrong when answered ${x.wrong_when_answered}, not key-marked ${x.not_key_marked}, refused rightly ${x.refused_rightly}, answered an absent ${x.answered_absent}`;

export type Compare = { agree: number; disagree: Record<string, number>; missing: number };

/** The OLD matcher's mark against the stored marks (key-marks.json), question by question. Counts only. */
export function compareStored(
  file: ExamFile,
  answers: Map<string, string[]>,
  stored: { id: string; mark: string; found_items?: number[] }[],
): Compare {
  const byId = new Map(stored.map((m) => [m.id, m]));
  const c: Compare = { agree: 0, disagree: {}, missing: 0 };
  file.questions.forEach((q, i) => {
    const id = q.id ?? `q${i + 1}`;
    const s = byId.get(id);
    if (!s) {
      c.missing += 1;
      return;
    }
    const known = answers.get(id) ?? answers.get(`text:${q.question}`) ?? null;
    const o = keyMarkOne(q, known, formFoundExact);
    const sameItems =
      JSON.stringify(s.found_items ?? o.found_items) === JSON.stringify(o.found_items);
    if (o.mark === s.mark && sameItems) c.agree += 1;
    else {
      const k = `stored ${s.mark} / old matcher ${o.mark}, kind ${q.file_kind}`;
      c.disagree[k] = (c.disagree[k] ?? 0) + 1;
    }
  });
  return c;
}

export function remarkLines(name: string, r: RemarkResult): string[] {
  const counted = (x: Tallies) => x.right + x.refused_rightly;
  const out = [
    `${name}: questions matched to an answer ${r.matched} of ${r.total}.`,
    `${name}: "right" as the stored scoreboards count it (right plus refused rightly): old ${counted(r.old)}, new ${counted(r.new)}. The lines below keep them apart.`,
    `${name}: OLD matcher: ${t(r.old)}.`,
    `${name}: NEW matcher: ${t(r.new)}.`,
  ];
  for (const [k, v] of Object.entries(r.by_kind).sort())
    out.push(`${name}, kind ${k}: old ${t(v.old)} | new ${t(v.new)}.`);
  out.push(
    `${name}: questions whose mark changed ${r.changed_questions}; items newly found ${r.items_newly_found} (one-letter ending ${r.gained.one_letter}, longer chain ${r.gained.chain}, softening ${r.gained.soften}, English plural ${r.gained.english}).`,
  );
  out.push(
    `${name}: key forms ${r.forms}; under the ${FLOOR}-letter floor ${r.forms_under_floor}; ending in a digit or sign ${r.forms_digit_or_sign}.`,
  );
  return out;
}

export function remarkCommand(
  input: { file: string; runs: { name: string; path: string }[]; scores?: string },
  say: (line: string) => void,
): number {
  let read: ReturnType<typeof readQuestionFile>;
  try {
    read = readQuestionFile(readFileSync(input.file, "utf8"));
  } catch {
    say("The question file could not be read. Nothing was marked.");
    return 1;
  }
  if (!read.ok) {
    say("The question file is not in the form. Places:");
    for (const p of problemPlaces(read.problems)) say(`  ${p}`);
    return 1;
  }
  say("Marking answer files. Counts only. Nothing is written.");
  for (const run of input.runs) {
    let answers: Map<string, string[]>;
    try {
      answers = readAnswers(run.path);
    } catch {
      say(`${run.name}: the answer files could not be read. Skipped.`);
      continue;
    }
    for (const l of remarkLines(run.name, remark(read.file, answers))) say(l);
    if (input.scores) {
      try {
        const board = JSON.parse(
          readFileSync(join(input.scores, run.name, "key-marks.json"), "utf8"),
        );
        const c = compareStored(read.file, answers, board.marks);
        const d = Object.entries(c.disagree).sort();
        say(
          `${run.name}: OLD matcher against the stored marks: agree ${c.agree} of ${read.file.questions.length}, disagree ${d.reduce((a, [, n]) => a + n, 0)}, no stored mark ${c.missing}.`,
        );
        for (const [k, n] of d) say(`  ${run.name}: ${k}: ${n}`);
      } catch {
        say(`${run.name}: no stored marks to compare with.`);
      }
      try {
        const board = JSON.parse(
          readFileSync(join(input.scores, run.name, "key-marks.json"), "utf8"),
        );
        const lines = scoreLines(run.name, board.scoreboard.all);
        say(`${run.name}: copied from the stored scoreboard, not re-computed:`);
        for (const l of lines.slice(3, 6)) say(`  ${l}`);
      } catch {
        say(`${run.name}: no stored scoreboard found; those numbers are not shown.`);
      }
    }
  }
  return 0;
}
