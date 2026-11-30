// pnpm engine:measure make   --brain <slug> --out <folder>/exam/q1-<seed>.yaml [--seed <n>] [--count <n>] [--per-file <n>]
// pnpm engine:measure found  --brain <slug> --questions <file> [--level <1-4>] [--sections <B3,C1>]
// pnpm engine:measure used   --brain <slug> --questions <file> [--used <n>] [--level <1-4>] [--sections <B3,C1>]
//
// Numbers that code gives, with no person marking (task Q1). "make" draws Checked facts from one
// Brain and writes a question for each with the small model. "found" asks: is the source fact
// among the 40 the Answerer would send? "used" asks, for a few: does the full answer name it
// under a Known sentence? The files hold real company text: they must sit under a folder named
// "exam" or "eval" (config/exam-folders.yaml), never in the repository or a Brain.
// All three make real model calls: they need the key and a card in the database (pnpm workers:sync).

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { createMeasureData } from "../data/measure.js";
import { FIXED_SEED } from "../exam/random.js";
import { DEFAULT_COUNT } from "../measure/draw.js";
import { grid } from "../measure/grid.js";
import { DEFAULT_USED, found, make, used } from "../measure/run.js";
import { timeAnswers } from "../measure/time.js";
import { typedByCode, typedKinds, typedShort } from "../measure/typed-run.js";
import { realProvider } from "../model/real.js";
import { nodeClock, nodePool } from "../platform/node.js";
import type { ModelProvider } from "../platform/types.js";
import { readModelSettings } from "../settings.js";
import { createHandlers } from "../work/handlers.js";
import { refuseWithoutRun } from "../work/run.js";
import { meaningFromEnv, readSearchConfig } from "../work/search-config.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USAGE = [
  "Use:",
  "  pnpm engine:measure make  --brain <slug> --out <folder>/exam/q1-<seed>.yaml [--seed <n>] [--count <n>] [--per-file <n>] [--level <1-4>] [--sections <B3,C1>] [--no-run]",
  "  pnpm engine:measure found --brain <slug> --questions <file> [--level <1-4>] [--sections <B3,C1>] [--tags <file>] [--no-run]",
  "  pnpm engine:measure grid  --brain <slug> --questions <file> [--level <1-4>] [--sections <B3,C1>] [--sort-words on|off] [--no-run]",
  "  pnpm engine:measure time  --brain <slug> --questions <file> [--count <n>] [--level <1-4>] [--sections <B3,C1>] [--no-run]",
  "  pnpm engine:measure used  --brain <slug> --questions <file> [--used <n>] [--level <1-4>] [--sections <B3,C1>] [--tags <file>] [--no-run]",
  "  pnpm engine:measure typed --questions <file> [--only folded,caps,short] [--brain <slug>] [--no-run]   (--brain only for short)",
];
const FLAGS = [
  "--brain",
  "--out",
  "--seed",
  "--count",
  "--per-file",
  "--questions",
  "--used",
  "--level",
  "--sections",
  "--sort-words",
  "--only",
  "--tags",
];

export async function engineMeasure(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  provider?: (apiKey: string) => ModelProvider,
): Promise<number> {
  const noRun = args.includes("--no-run");
  const [command, ...tail] = args.filter((a) => a !== "--no-run");
  const v = new Map<string, string>();
  for (let i = 0; i < tail.length; i += 2) {
    const k = tail[i] ?? "";
    const x = tail[i + 1];
    if (!FLAGS.includes(k) || x === undefined) return usage(say);
    v.set(k, x);
  }
  const int = (k: string, fallback: number) => (v.has(k) ? Number(v.get(k)) : fallback);
  const seed = int("--seed", FIXED_SEED);
  const count = int("--count", DEFAULT_COUNT);
  const n = int("--used", DEFAULT_USED);
  const level = v.has("--level") ? Number(v.get("--level")) : undefined;
  const perFile = v.has("--per-file") ? Number(v.get("--per-file")) : undefined;
  const sections = v
    .get("--sections")
    ?.split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const brain = v.get("--brain");
  const questions = v.get("--questions");
  const only = typedKinds(v.get("--only"));
  let typedStatus = 0;
  if (command === "typed") {
    // Folded and caps are made by code alone: no key, no database. Short asks the small model.
    if (!questions || !only) return usage(say);
    if (!existsSync(questions)) {
      say(`nothing at ${questions}`);
      return 1;
    }
    typedStatus = await typedByCode(questions, only, say);
    if (!only.includes("short")) return typedStatus;
    if (!brain) return usage(say);
  }
  const out = v.get("--out");
  const whole = [seed, count, n, ...(level === undefined ? [] : [level])].every(Number.isInteger);
  const ok =
    brain &&
    whole &&
    ((command === "make" && out) ||
      (command === "typed" && questions) ||
      ((command === "found" || command === "grid" || command === "time" || command === "used") &&
        questions));
  const sortWordsFlag = v.get("--sort-words");
  if (
    !ok ||
    (level !== undefined && (level < 1 || level > 4)) ||
    (sortWordsFlag !== undefined && sortWordsFlag !== "on" && sortWordsFlag !== "off") ||
    (command === "time" && count < 1)
  )
    return usage(say);
  const settings = readModelSettings(env);
  if (settings.anthropicApiKey === null) {
    say(`${settings.missing} No call was made. Put your Claude API key in .env, then try again.`);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  if (questions && !existsSync(questions)) {
    say(`nothing at ${questions}`);
    return 1;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    if (await refuseWithoutRun(data, say, noRun)) return 1;
    const parts = { data, measure: createMeasureData(pool) };
    const key = settings.anthropicApiKey;
    const loop = {
      data,
      provider: provider ? provider(key) : realProvider(key),
      clock: nodeClock,
      log: say,
      handlers: createHandlers(data),
      meaning: meaningFromEnv(env),
      search: readSearchConfig(),
    };
    if (command === "typed" && questions) {
      const code = await typedShort(parts, loop, { slug: brain, questions }, say);
      return typedStatus === 0 ? code : 1;
    }
    if (command === "make" && out) {
      return await make(
        parts,
        loop,
        { slug: brain, out, seed, count, perFile, level, sections },
        say,
      );
    }
    if (command === "found" && questions) {
      return await found(
        parts,
        loop,
        { slug: brain, file: questions, level, sections, tags: v.get("--tags") },
        say,
      );
    }
    if (command === "grid" && questions) {
      const sortWords = sortWordsFlag !== "off";
      return await grid(
        parts,
        loop,
        { slug: brain, file: questions, level, sections, sortWords },
        say,
      );
    }
    if (command === "time" && questions) {
      return await timeAnswers(
        parts,
        loop,
        { slug: brain, file: questions, count: int("--count", 10), level, sections },
        say,
      );
    }
    if (command === "used" && questions) {
      return await used(
        parts,
        loop,
        { slug: brain, file: questions, n, level, sections, tags: v.get("--tags") },
        say,
      );
    }
    return usage(say);
  } finally {
    await pool.end();
  }
}

function usage(say: (line: string) => void): number {
  for (const line of USAGE) say(line);
  return 2;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineMeasure(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
