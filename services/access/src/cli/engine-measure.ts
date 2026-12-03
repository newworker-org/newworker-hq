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
import { gridValue } from "../load/owner.js";
import { timeGridValue } from "../load/time-window.js";
import { DEFAULT_COUNT } from "../measure/draw.js";
import { extras, isUse, readExtras } from "../measure/extras.js";
import { grid } from "../measure/grid.js";
import { labelOf, ranks } from "../measure/ranks.js";
import { readFlags, resort } from "../measure/resort.js";
import { DEFAULT_USED, found, make, tagsOrStop, used } from "../measure/run.js";
import { timeAnswers } from "../measure/time.js";
import { typedByCode, typedKinds, typedShort } from "../measure/typed-run.js";
import { httpMeaning } from "../model/meaning.js";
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
  "  pnpm engine:measure found --no-rewrites --brain <slug> --questions <file> [--level <1-4>] [--sections <B3,C1>] [--tags <file.tsv>] [--label <name>] [--owner-b <0, 0.0167, 0.025 or 0.0333>] [--time-b <0, 0.0167, 0.025 or 0.0333>] [--time-all] [--write-sent]",
  "      (free: no model call, no key, no run. Searches with the question's own words and own meaning only, and writes the",
  "       place of the right passage in each list down to 500 to its own file, <questions>.ranks.<label>.yaml. Its counts are",
  "       lower than found with rewrites. Needs HQ_MEANING_URL.)",
  "      Task S20 (free, adds a summary): [--neighbours <0-20>] [--extras-from <file>] [--use rewrites|madeup|both]. --neighbours n: the n best bring",
  "       the passage before and after (counts only). --extras-from reads the cache of `extras`; --use says which texts are searched (default both).",
  "  pnpm engine:measure extras --brain <slug> --questions <file> --label <name> [--cap <dollars>] [--go]",
  "      (task S20, PAID only with --go: the Answerer's three rewrites and the made-up answer of each question, written to",
  "       <questions>.extras.<label>.yaml. Without --go it prints the estimate and stops. Needs an open run and stops itself at --cap, default 0.50.)",
  "  pnpm engine:measure resort --brain <slug> --questions <file> --stage 1|2 [--depth <n>] [--cut <chars>] [--cap <dollars>] [--after <stage-1 results>] [--tags <file.tsv>] [--line] [--flags-from <file>] [--label <name>] [--go]",
  "      (task S4, PAID only with --go: the small model sorts the mix's best <depth> (default 100). Without --go it prints the estimate in",
  "       dollars and stops. Stage 1: a fixed sample of 100 questions, cap 0.60. Stage 2 (all questions) only after a stage 1 that passed.",
  "       Needs HQ_MEANING_URL and an open run: pnpm engine:run start s4-stage1 | s4-stage2.)",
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
  "--label",
  "--stage",
  "--depth",
  "--cut",
  "--cap",
  "--after",
  "--flags-from",
  "--owner-b",
  "--time-b",
  "--neighbours",
  "--extras-from",
  "--use",
];

export async function engineMeasure(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  provider?: (apiKey: string) => ModelProvider,
): Promise<number> {
  const noRun = args.includes("--no-run");
  const noRewrites = args.includes("--no-rewrites");
  const go = args.includes("--go");
  const line = args.includes("--line");
  const writeSent = args.includes("--write-sent");
  const [command, ...tail] = args.filter(
    (a) =>
      a !== "--no-run" &&
      a !== "--no-rewrites" &&
      a !== "--go" &&
      a !== "--line" &&
      a !== "--write-sent" &&
      a !== "--time-all",
  );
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
  if (command === "extras") {
    const cap = Number(v.get("--cap") ?? 0.5);
    if (!brain || !questions || !v.has("--label") || !Number.isFinite(cap) || cap <= 0)
      return usage(say);
    try {
      labelOf(v.get("--label"));
    } catch (e) {
      say(e instanceof Error ? e.message : "bad label");
      return 2;
    }
    return await paidExtras(
      env,
      { brain, questions, cap, go, label: v.get("--label") },
      say,
      provider,
    );
  }
  if (command === "resort")
    return await paidResort(env, { brain, questions, level, sections, v, go, line }, say, provider);
  const sortWordsFlag = v.get("--sort-words");
  if (
    !ok ||
    (level !== undefined && (level < 1 || level > 4)) ||
    (sortWordsFlag !== undefined && sortWordsFlag !== "on" && sortWordsFlag !== "off") ||
    (command === "time" && count < 1)
  )
    return usage(say);
  if (noRewrites && command !== "found") return usage(say);
  if (noRewrites && questions)
    return await freeFound(env, { brain, questions, level, sections, v, writeSent }, say);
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
        { slug: brain, file: questions, level, sections, tags: v.get("--tags"), writeSent },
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

/** found --no-rewrites: the ranks of the right passage. No key, no run, no model: the database and the meaning server only. */
async function freeFound(
  env: NodeJS.ProcessEnv,
  a: {
    brain: string | undefined;
    questions: string;
    level: number | undefined;
    sections: string[] | undefined;
    v: Map<string, string>;
    writeSent: boolean;
  },
  say: (line: string) => void,
): Promise<number> {
  const ownerB = a.v.has("--owner-b") ? gridValue(Number(a.v.get("--owner-b"))) : undefined;
  if (ownerB === null) {
    say(
      "--owner-b takes only 0, 1/60, 1/40 or 1/30 (0.0167, 0.025, 0.0333). Nothing was searched.",
    );
    return 2;
  }
  const timeB = a.v.has("--time-b") ? timeGridValue(Number(a.v.get("--time-b"))) : undefined;
  if (timeB === null) {
    say("--time-b takes only 0, 1/60, 1/40 or 1/30 (0.0167, 0.025, 0.0333). Nothing was searched.");
    return 2;
  }
  const nbRaw = a.v.get("--neighbours");
  const neighbours = nbRaw === undefined ? undefined : Number(nbRaw);
  if (
    neighbours !== undefined &&
    !(Number.isInteger(neighbours) && neighbours >= 0 && neighbours <= 20)
  ) {
    say("--neighbours takes a whole number from 0 to 20. Nothing was searched.");
    return 2;
  }
  const useRaw = a.v.get("--use");
  const from = a.v.get("--extras-from");
  if ((useRaw !== undefined && !isUse(useRaw)) || (useRaw !== undefined && !from)) {
    say("--use takes rewrites, madeup or both, and goes with --extras-from. Nothing was searched.");
    return 2;
  }
  if (from && ((ownerB ?? 0) > 0 || (timeB ?? 0) > 0)) {
    say("--extras-from does not go with --owner-b or --time-b. Nothing was searched.");
    return 2;
  }
  if (from && !existsSync(from)) {
    say(`nothing at ${from}`);
    return 1;
  }
  let extrasArg:
    | { source: ReturnType<typeof readExtras>; use: "rewrites" | "madeup" | "both" }
    | undefined;
  if (from) {
    try {
      extrasArg = { source: readExtras(from), use: isUse(useRaw) ? useRaw : "both" };
    } catch (e) {
      say(e instanceof Error ? e.message.slice(0, 200) : "the extras file could not be read");
      return 1;
    }
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  const meaningUrl = env.HQ_MEANING_URL?.trim();
  if (!meaningUrl) {
    say("HQ_MEANING_URL is not set. The ranks need the meaning server.");
    return 2;
  }
  if (!existsSync(a.questions)) {
    say(`nothing at ${a.questions}`);
    return 1;
  }
  try {
    labelOf(a.v.get("--label"));
  } catch (e) {
    say(e instanceof Error ? e.message : "bad label");
    return 2;
  }
  const tags = tagsOrStop(a.v.get("--tags"), say);
  if (tags === "stop") return 1;
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    return await ranks(
      { data, measure: createMeasureData(pool) },
      httpMeaning(meaningUrl),
      {
        slug: a.brain as string,
        file: a.questions,
        level: a.level,
        sections: a.sections,
        tags,
        label: a.v.get("--label"),
        ownerB: ownerB ?? undefined,
        timeB: timeB ?? undefined,
        timeAll: process.argv.includes("--time-all"),
        writeSent: a.writeSent,
        ...(neighbours === undefined ? {} : { neighbours }),
        ...(extrasArg ? { extras: extrasArg } : {}),
      },
      say,
    );
  } finally {
    await pool.end();
  }
}

/** extras (task S20): the estimate first, the calls only with --go, inside an open run and its own cap. */
async function paidExtras(
  env: NodeJS.ProcessEnv,
  a: { brain: string; questions: string; cap: number; go: boolean; label: string | undefined },
  say: (line: string) => void,
  provider?: (apiKey: string) => ModelProvider,
): Promise<number> {
  if (!existsSync(a.questions)) {
    say(`nothing at ${a.questions}`);
    return 1;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say(
      "ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example. No call was made.",
    );
    return 2;
  }
  const settings = readModelSettings(env);
  if (a.go && settings.anthropicApiKey === null) {
    say(`${settings.missing} No call was made.`);
    return 2;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    if (a.go && (await refuseWithoutRun(data, say, false))) return 1;
    const parts = { data, measure: createMeasureData(pool) };
    const key = settings.anthropicApiKey ?? "";
    const loop = {
      data,
      provider: provider ? provider(key) : realProvider(key),
      clock: nodeClock,
      log: say,
      handlers: createHandlers(data),
      meaning: null,
      search: readSearchConfig(),
    };
    return await extras(
      parts,
      loop,
      { slug: a.brain, file: a.questions, cap: a.cap, go: a.go, label: a.label },
      say,
    );
  } finally {
    await pool.end();
  }
}

/** resort (task S4): the estimate first, the calls only with --go, inside an open run and its own cap. */
async function paidResort(
  env: NodeJS.ProcessEnv,
  a: {
    brain: string | undefined;
    questions: string | undefined;
    level: number | undefined;
    sections: string[] | undefined;
    v: Map<string, string>;
    go: boolean;
    line: boolean;
  },
  say: (line: string) => void,
  provider?: (apiKey: string) => ModelProvider,
): Promise<number> {
  const stage = Number(a.v.get("--stage"));
  const depth = Number(a.v.get("--depth") ?? 100);
  const cut = Number(a.v.get("--cut") ?? 0);
  const cap = Number(a.v.get("--cap") ?? (stage === 1 ? 0.6 : 2.4));
  if (
    !a.brain ||
    !a.questions ||
    (stage !== 1 && stage !== 2) ||
    ![depth, cut, cap].every(Number.isFinite) ||
    depth < 20 ||
    depth > 200 ||
    cut < 0 ||
    cap <= 0 ||
    (a.level !== undefined && (a.level < 1 || a.level > 4))
  )
    return usage(say);
  if (!existsSync(a.questions)) {
    say(`nothing at ${a.questions}`);
    return 1;
  }
  const tags = tagsOrStop(a.v.get("--tags"), say);
  if (tags === "stop") return 1;
  const flagsPath = a.v.get("--flags-from");
  if (flagsPath && !existsSync(flagsPath)) {
    say(`nothing at ${flagsPath}`);
    return 1;
  }
  let flagsFrom: Map<string, boolean> | null = null;
  if (flagsPath) {
    try {
      flagsFrom = readFlags(flagsPath);
    } catch (cause) {
      say(`${cause instanceof Error ? cause.message : String(cause)} No call was made.`);
      return 1;
    }
  }
  const meaning = meaningFromEnv(env);
  if (!meaning) {
    say(
      "HQ_MEANING_URL is not set (or meaning is off in config/search.yaml). The sorting is measured on the meaning mix. No call was made.",
    );
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say(
      "ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example. No call was made.",
    );
    return 2;
  }
  const settings = readModelSettings(env);
  if (a.go && settings.anthropicApiKey === null) {
    say(`${settings.missing} No call was made.`);
    return 2;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    if (a.go && (await refuseWithoutRun(data, say, false))) return 1;
    const parts = { data, measure: createMeasureData(pool) };
    const key = settings.anthropicApiKey ?? "";
    const loop = {
      data,
      provider: provider ? provider(key) : realProvider(key),
      clock: nodeClock,
      log: say,
      handlers: createHandlers(data),
      meaning: null,
      search: readSearchConfig(),
    };
    return await resort(
      parts,
      loop,
      meaning,
      {
        slug: a.brain,
        file: a.questions,
        stage,
        depth,
        cutChars: cut,
        cap,
        go: a.go,
        line: a.line,
        flags: flagsFrom,
        level: a.level,
        sections: a.sections,
        label: a.v.get("--label"),
        after: a.v.get("--after"),
        tags,
      },
      say,
    );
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
