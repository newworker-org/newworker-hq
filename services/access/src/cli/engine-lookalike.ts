// pnpm engine:lookalike run --brain <slug> --sources <folder> --out <folder> [--seed <n>] [--per-file <n>] [--files 01,02] [--names-only] [--no-run]
//
// Look-alikes of our own files (task B1b): same shape, other "Örnek" names, other numbers and dates.
// The small model lists the names of each file once; code does the rest. It makes real model calls,
// so it needs the key, a card in the database (pnpm workers:sync) and an open run (pnpm engine:run
// start b1b-lookalikes). The output folder must be outside the repository.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { createMeasureData } from "../data/measure.js";
import { FIXED_SEED } from "../exam/random.js";
import { DEFAULT_PER_FILE, runLookalikes } from "../lookalike/run.js";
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
  "  pnpm engine:lookalike run --brain <slug> --sources <folder> --out <folder> [--seed <n>] [--per-file <n>] [--files 01,02] [--names-only] [--no-run]",
];
const FLAGS = ["--brain", "--sources", "--out", "--seed", "--per-file", "--files"];

export async function engineLookalike(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  provider?: (apiKey: string) => ModelProvider,
): Promise<number> {
  const noRun = args.includes("--no-run");
  const namesOnly = args.includes("--names-only");
  const [command, ...tail] = args.filter((a) => a !== "--no-run" && a !== "--names-only");
  const v = new Map<string, string>();
  for (let i = 0; i < tail.length; i += 2) {
    const k = tail[i] ?? "";
    const x = tail[i + 1];
    if (!FLAGS.includes(k) || x === undefined) return usage(say);
    v.set(k, x);
  }
  const brain = v.get("--brain");
  const sources = v.get("--sources");
  const out = v.get("--out");
  const seed = v.has("--seed") ? Number(v.get("--seed")) : FIXED_SEED;
  const perFile = v.has("--per-file") ? Number(v.get("--per-file")) : DEFAULT_PER_FILE;
  const files = v
    .get("--files")
    ?.split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (
    command !== "run" ||
    !brain ||
    !sources ||
    !out ||
    !Number.isInteger(seed) ||
    !Number.isInteger(perFile) ||
    perFile < 1
  ) {
    return usage(say);
  }
  const settings = readModelSettings(env);
  if (settings.anthropicApiKey === null) {
    say(`${settings.missing} No call was made.`);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  if (!existsSync(sources)) {
    say(`nothing at ${sources}`);
    return 1;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    if (await refuseWithoutRun(data, say, noRun)) return 1;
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
    return await runLookalikes(
      { data, measure: createMeasureData(pool) },
      loop,
      { slug: brain, sources, out, seed, perFile, files, namesOnly },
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
  engineLookalike(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
