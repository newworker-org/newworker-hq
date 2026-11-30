// pnpm engine:exam load <file> --brain <slug> --by <person e-mail> [--exam <name>] [--any-mix]
// pnpm engine:exam guard --brain <slug> [--exam <name>]
// pnpm engine:exam run --brain <slug> [--exam <name>] [--by <person e-mail>] [--out <folder>] [--any-mix]
// pnpm engine:exam key-mark --brain <slug> --exam <name> --file <questions.yaml> --out <folder>
// pnpm engine:exam key-remark --file <questions.yaml> --run <name>=<folder or file> ... [--scores <folder>]
// pnpm engine:exam marks <sheet file> --by <person e-mail> [--again]
//
// The exam (task E6, spec sections 6 and 7). "load" writes the questions, frozen. "guard" checks
// that no passage of the Brain holds a true answer word for word. "run" does the guard, then asks
// every question through the Answer worker as its asker, and writes a marking sheet. "marks" reads
// the filled sheet back. Only "run" needs the key (ANTHROPIC_API_KEY or HQ_MODEL_KEY): it makes real model calls. Do not
// run it for real without a key and a budget. It signs in as the access service's own login.

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createExamData } from "../data/exam.js";
import { createData } from "../data/index.js";
import { remarkCommand } from "../exam/key-remark.js";
import { keyMarkCommand } from "../exam/key-run.js";
import { EXAM_NAMES } from "../exam/questions.js";
import { guardCommand, loadExam, runExam, writeMarks } from "../exam/run.js";
import { realProvider } from "../model/real.js";
import { nodeClock, nodePool } from "../platform/node.js";
import type { ModelProvider } from "../platform/types.js";
import { readModelSettings } from "../settings.js";
import { createHandlers } from "../work/handlers.js";
import type { Handler } from "../work/run.js";
import { refuseWithoutRun } from "../work/run.js";
import { meaningFromEnv, readSearchConfig } from "../work/search-config.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USAGE = [
  "Use:",
  "  pnpm engine:exam load <file> --brain <slug> --by <person e-mail> [--exam <name>] [--any-mix]",
  "  pnpm engine:exam guard --brain <slug> [--exam <name>]",
  "  pnpm engine:exam run --brain <slug> [--exam <name>] [--by <person e-mail>] [--out <folder>] [--any-mix] [--no-run]",
  `  <name> is one of: ${EXAM_NAMES.join(", ")}. The default is brain (for load: the file's own exam line).`,
  "  pnpm engine:exam key-mark --brain <slug> --exam <name> --file <questions.yaml> --out <folder>",
  "  pnpm engine:exam key-remark --file <questions.yaml> --run <name>=<folder or file> ... [--scores <folder>]",
  "  --quiet (guard, run): counts only on screen, no words of any true answer.",
  "  pnpm engine:exam marks <sheet file> --by <person e-mail> [--again]",
];

/** "--name value" pairs and flags; what is left is the plain words. */
function parse(args: string[], withValue: string[], flags: string[]) {
  const values = new Map<string, string>();
  const on = new Set<string>();
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    if (withValue.includes(a)) {
      const v = args[i + 1];
      if (v === undefined || v.startsWith("--")) return null;
      values.set(a, v);
      i += 1;
    } else if (flags.includes(a)) on.add(a);
    else if (a.startsWith("--")) return null;
    else rest.push(a);
  }
  return { values, on, rest };
}

/** key-remark needs no database and no key: it reads files and prints counts. "--run" repeats. */
function keyRemark(args: string[], say: (line: string) => void): number {
  const runs: { name: string; path: string }[] = [];
  let file: string | undefined;
  let scores: string | undefined;
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const v = args[i + 1];
    if (v === undefined || v.startsWith("--")) {
      file = undefined;
      break;
    }
    if (flag === "--file") file = v;
    else if (flag === "--scores") scores = v;
    else if (flag === "--run" && v.includes("=")) {
      runs.push({ name: v.slice(0, v.indexOf("=")), path: v.slice(v.indexOf("=") + 1) });
    } else {
      file = undefined;
      break;
    }
  }
  if (!file || runs.length === 0) {
    for (const line of USAGE) say(line);
    return 2;
  }
  return remarkCommand({ file, runs, scores }, say);
}

export async function engineExam(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  provider?: (apiKey: string) => ModelProvider,
  handlers?: Record<string, Handler>,
): Promise<number> {
  const [command, ...tail] = args;
  if (command === "key-remark") return keyRemark(tail, say);
  const p = parse(
    tail,
    ["--brain", "--by", "--out", "--exam", "--file"],
    ["--any-mix", "--again", "--quiet", "--no-run"],
  );
  const brain = p?.values.get("--brain");
  const by = p?.values.get("--by");
  const exam = p?.values.get("--exam");
  const usage = () => {
    for (const line of USAGE) say(line);
    return 2;
  };
  if (!p || !command) return usage();
  const url = env.ACCESS_DATABASE_URL?.trim();
  const ok =
    (command === "load" && p.rest.length === 1 && brain && by) ||
    (command === "guard" && p.rest.length === 0 && brain) ||
    (command === "run" && p.rest.length === 0 && brain) ||
    (command === "key-mark" &&
      p.rest.length === 0 &&
      brain &&
      exam &&
      p.values.get("--file") &&
      p.values.get("--out")) ||
    (command === "marks" && p.rest.length === 1 && by);
  if (!ok) return usage();
  if (exam !== undefined && !(EXAM_NAMES as readonly string[]).includes(exam)) {
    say(`There is no exam called "${exam}". The names are: ${EXAM_NAMES.join(", ")}.`);
    return 2;
  }
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  let key: string | null = null;
  if (command === "run") {
    const settings = readModelSettings(env);
    if (settings.anthropicApiKey === null) {
      say(`${settings.missing} No call was made. Put your Claude API key in .env, then try again.`);
      return 2;
    }
    key = settings.anthropicApiKey;
  }
  const file = p.rest[0] ?? p.values.get("--file");
  if (file !== undefined && !existsSync(file)) {
    say(`nothing at ${file}`);
    return 1;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const parts = { data, exam: createExamData(pool) };
    if (command === "run" && (await refuseWithoutRun(data, say, p.on.has("--no-run")))) {
      return 1;
    }
    if (command === "load" && file && brain && by) {
      return await loadExam(
        parts,
        {
          text: await readFile(file, "utf8"),
          slug: brain,
          by,
          anyMix: p.on.has("--any-mix"),
          exam,
        },
        say,
      );
    }
    if (command === "key-mark" && file && brain && exam) {
      return await keyMarkCommand(
        parts,
        { slug: brain, exam, file, out: p.values.get("--out") as string },
        say,
      );
    }
    if (command === "guard" && brain)
      return await guardCommand(parts, { slug: brain, exam, quiet: p.on.has("--quiet") }, say);
    if (command === "marks" && file && by) {
      return await writeMarks(parts, { file, by, again: p.on.has("--again") }, say);
    }
    if (command === "run" && brain && key !== null) {
      say(
        meaningFromEnv(env)
          ? "Search by meaning: on (words and meaning)."
          : "Search by meaning: off (words only).",
      );
      const result = await runExam(
        parts,
        {
          data,
          provider: provider ? provider(key) : realProvider(key),
          clock: nodeClock,
          log: say,
          handlers: handlers ?? createHandlers(data),
          meaning: meaningFromEnv(env),
          search: readSearchConfig(),
        },
        {
          slug: brain,
          by: by ?? null,
          exam,
          anyMix: p.on.has("--any-mix"),
          quiet: p.on.has("--quiet"),
          outDir: p.values.get("--out") ?? join(REPO_ROOT, "exam", "runs"),
        },
        say,
      );
      return result.code;
    }
    return usage();
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineExam(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
