// pnpm engine:number-check sheet <sheet file or folder>...
// pnpm engine:number-check q1 --file <questions.yaml> --brain <slug> --by <e-mail> --out <folder>
//                            [--cap-usd 0.50] [--no-load]
//
// N2. "sheet" is free: no model, no database. It reads exam sheets by path and prints counts
// only: the code-check refusals in "thinking_not_graded", by kind, and how many of them the new
// number reading could clear. It prints no sentence, no number and no reason text.
//
// "q1" is the small paid run that confirms the fix (it waits for the card). It loads the Q1
// number questions, asks them through the Answer worker with search by meaning on, inside an open
// run window of at most $0.50, then reads its own sheet the same way and prints counts only.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { createExamData } from "../data/exam.js";
import { createData } from "../data/index.js";
import { readQuestionFile } from "../exam/questions.js";
import { loadExam, runExam } from "../exam/run.js";
import { realProvider } from "../model/real.js";
import { nodeClock, nodePool } from "../platform/node.js";
import { readModelSettings } from "../settings.js";
import { createHandlers } from "../work/handlers.js";
import { meaningFromEnv, readSearchConfig } from "../work/search-config.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

/** The kind of a refusal, from the shape of the reason line (the passage is not in the line). */
export type Shape =
  | "number"
  | "amount"
  | "near_word"
  | "number_word"
  | "unit"
  | "hedge"
  | "date_value"
  | "date_part"
  | "other";

/** Words the new code no longer takes as the counted word: weights, TRY, M, range words. */
const SKIPPED_NEAR =
  /^(kg|kilo|kilogram\w*|gram\w*|gr|g|ton\w*|tonne\w*|try|m|arasi\w*|arada|arayla)$/;
const WORD_DIGITS = new Set([
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "20",
  "30",
  "40",
  "50",
  "60",
  "70",
  "80",
  "90",
  "100",
]);

/** One reason line: its kind, and whether the new reading could clear it (an upper bound). */
export function shapeOf(reason: string): { shape: Shape; couldClear: boolean } {
  let m = /^the date \S+ is not in its fact/.exec(reason);
  if (m) return { shape: "date_value", couldClear: false };
  m = /^the (?:month|day) (\S+) is not in its fact/.exec(reason);
  if (m) return { shape: "date_part", couldClear: /^\d{4}-\d{2}$/.test(m[1] ?? "") };
  m = /^the word "([^"]+)" next to \S+ is not next to it/.exec(reason);
  if (m) return { shape: "near_word", couldClear: SKIPPED_NEAR.test(m[1] ?? "") };
  if (/^the number word "/.test(reason)) return { shape: "number_word", couldClear: true };
  m = /^the number (\S+) is not in its fact/.exec(reason);
  if (m) {
    const n = m[1] ?? "";
    const scaleable = /^\d+$/.test(n) && Number(n) >= 1000 && Number(n) % 1000 === 0;
    const couldClear = n.includes(",") || n.includes(".") || scaleable || WORD_DIGITS.has(n);
    return { shape: "number", couldClear };
  }
  if (/^the amount /.test(reason)) return { shape: "amount", couldClear: true };
  m = /^the word "([^"]+)" is not in its fact/.exec(reason);
  if (m) return { shape: "unit", couldClear: /^(bin|milyon|milyar|trilyon)$/.test(m[1] ?? "") };
  if (/ hedge /.test(reason)) return { shape: "hedge", couldClear: false };
  return { shape: "other", couldClear: false };
}

export type Summary = {
  sheets: number;
  questions: number;
  known_filled: number;
  known_sentences: number;
  thinking_filled: number;
  /** What shape the thinking field has, as counts: string, list, object. */
  thinking_shapes: Record<string, number>;
  /** "code check" anywhere in the sheet, and "not in its fact" anywhere: guards that the reason lines were found. */
  code_check_anywhere: number;
  not_in_fact_anywhere: number;
  /** Times the words "code check" stand in the thinking field: a guard that the reason lines were read. */
  code_check_mentions: number;
  refused: Record<"number" | "date", number>;
  by_shape: Record<string, number>;
  could_clear: number;
  cannot_clear: number;
};

const REASON = /code check \((number|date)\):\s*([^\n]*)/g;

/** Every string inside a value, one to a line: the thinking field may be a text, a list or a map. */
function strings(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(strings).join("\n");
  if (value && typeof value === "object") return Object.values(value).map(strings).join("\n");
  return "";
}

/** Counts of the sheets' texts. Nothing of the texts is kept. */
export function summarise(texts: string[]): Summary {
  const out: Summary = {
    sheets: 0,
    questions: 0,
    known_filled: 0,
    known_sentences: 0,
    thinking_filled: 0,
    thinking_shapes: {},
    code_check_anywhere: 0,
    not_in_fact_anywhere: 0,
    code_check_mentions: 0,
    refused: { number: 0, date: 0 },
    by_shape: {},
    could_clear: 0,
    cannot_clear: 0,
  };
  for (const text of texts) {
    out.sheets += 1;
    out.code_check_anywhere += text.split("code check").length - 1;
    out.not_in_fact_anywhere += text.split("not in its fact").length - 1;
    const doc = load(text, { schema: CORE_SCHEMA }) as { questions?: unknown } | null;
    const qs = Array.isArray(doc?.questions) ? (doc?.questions as Record<string, unknown>[]) : [];
    for (const q of qs) {
      out.questions += 1;
      const known = Array.isArray(q.known) ? q.known.length : 0;
      if (known > 0) out.known_filled += 1;
      out.known_sentences += known;
      const value = q.thinking_not_graded;
      const thinking = strings(value);
      if (value !== null && value !== undefined) {
        out.thinking_filled += 1;
        const shape = Array.isArray(value) ? "list" : typeof value;
        out.thinking_shapes[shape] = (out.thinking_shapes[shape] ?? 0) + 1;
      }
      out.code_check_mentions += thinking.split("code check").length - 1;
      for (const m of thinking.matchAll(REASON)) {
        out.refused[m[1] as "number" | "date"] += 1;
        const { shape, couldClear } = shapeOf((m[2] ?? "").trim());
        out.by_shape[shape] = (out.by_shape[shape] ?? 0) + 1;
        if (couldClear) out.could_clear += 1;
        else out.cannot_clear += 1;
      }
    }
  }
  return out;
}

export function sayCounts(s: Summary, say: (line: string) => void): void {
  say(
    '"could clear" is an upper bound, never a forecast: the reason lines do not hold the passage.',
  );
  say(`sheets: ${s.sheets}  questions: ${s.questions}`);
  say(
    `known filled: ${s.known_filled} of ${s.questions} questions  known sentences: ${s.known_sentences}`,
  );
  say(`thinking filled: ${s.thinking_filled}  "code check" lines: ${s.code_check_mentions}`);
  say(
    `thinking shapes: ${JSON.stringify(s.thinking_shapes)}  "code check" anywhere: ${s.code_check_anywhere}  "not in its fact" anywhere: ${s.not_in_fact_anywhere}`,
  );
  say(`refused blocks: number ${s.refused.number}  date ${s.refused.date}`);
  for (const [k, v] of Object.entries(s.by_shape).sort()) say(`  by kind ${k}: ${v}`);
  say(`could clear (upper bound): ${s.could_clear}  cannot clear: ${s.cannot_clear}`);
}

/** The sheet files under the paths: a file as it is, a folder's .yaml files. */
function sheetFiles(paths: string[]): string[] {
  return paths.flatMap((p) =>
    statSync(p).isDirectory()
      ? readdirSync(p)
          .filter((f) => f.endsWith(".yaml"))
          .sort()
          .map((f) => join(p, f))
      : [p],
  );
}

const USAGE = [
  "Use:",
  "  pnpm engine:number-check sheet <sheet file or folder>...",
  "  pnpm engine:number-check q1 --file <questions.yaml> --brain <slug> --by <e-mail> --out <folder> [--cap-usd 0.50] [--no-load]",
];

export async function engineNumberCheck(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
): Promise<number> {
  const [command, ...tail] = args;
  if (command === "sheet" && tail.length > 0 && tail.every((t) => !t.startsWith("--"))) {
    const missing = tail.find((t) => !existsSync(t));
    if (missing !== undefined) {
      say("A path given does not exist.");
      return 1;
    }
    sayCounts(summarise(sheetFiles(tail).map((f) => readFileSync(f, "utf8"))), say);
    return 0;
  }
  if (command !== "q1") {
    for (const l of USAGE) say(l);
    return 2;
  }
  const v = new Map<string, string>();
  let noLoad = false;
  for (let i = 0; i < tail.length; i++) {
    const a = tail[i] ?? "";
    if (a === "--no-load") noLoad = true;
    else if (["--file", "--brain", "--by", "--out", "--cap-usd"].includes(a) && tail[i + 1]) {
      v.set(a, tail[i + 1] as string);
      i += 1;
    } else {
      for (const l of USAGE) say(l);
      return 2;
    }
  }
  const file = v.get("--file");
  const brain = v.get("--brain");
  const by = v.get("--by");
  const out = v.get("--out");
  const cap = Number(v.get("--cap-usd") ?? "0.50");
  if (!file || !brain || !by || !out || !(cap > 0 && cap <= 0.5)) {
    for (const l of USAGE) say(l);
    say("The cap may not be above $0.50.");
    return 2;
  }
  if (!existsSync(file)) {
    say(`nothing at ${file}`);
    return 1;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  const settings = readModelSettings(env);
  if (settings.anthropicApiKey === null) {
    say(`${settings.missing} No call was made. Put your Claude API key in .env, then try again.`);
    return 2;
  }
  const meaning = meaningFromEnv(env);
  if (!meaning) {
    say(
      "Search by meaning is off (no HQ_MEANING_URL, or off in config/search.yaml). This run needs it on. Nothing was asked.",
    );
    return 2;
  }
  const text = readFileSync(file, "utf8");
  const read = readQuestionFile(text);
  if (!read.ok) {
    say("The question file is not in the form.");
    return 1;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const open = await data.openRun();
    if (!open || Number(open.capUsd) > cap) {
      say(
        `Open a run window of at most $${cap.toFixed(2)} first: pnpm engine:run start proof --cap ${cap.toFixed(2)}. Nothing was asked.`,
      );
      return 1;
    }
    const parts = { data, exam: createExamData(pool) };
    if (!noLoad) {
      const code = await loadExam(parts, { text, slug: brain, by, anyMix: true }, say);
      if (code !== 0) return code;
    }
    say("Search by meaning: on (words and meaning).");
    const result = await runExam(
      parts,
      {
        data,
        provider: realProvider(settings.anthropicApiKey),
        clock: nodeClock,
        log: say,
        handlers: createHandlers(data),
        meaning,
        search: readSearchConfig(),
      },
      { slug: brain, by, exam: read.file.exam, anyMix: true, quiet: true, outDir: out },
      say,
    );
    if (result.sheet) sayCounts(summarise([readFileSync(result.sheet, "utf8")]), say);
    return result.code;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineNumberCheck(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
