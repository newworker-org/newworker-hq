// pnpm engine:read <record id> [--dry-run] [--budget <usd>]
//
// Runs the Reader once on one stored record, outside the timer: it makes a task for the record,
// takes it, and prints what the run kept, refused (by reason) and left as gaps. It needs
// the key, ANTHROPIC_API_KEY or HQ_MODEL_KEY (a real model call, through the money wrapper) and the card of the Reader
// in the database (pnpm workers:sync). It finds the record's Brain by looking in each Brain.
// With --dry-run the Reader reads and counts and writes no claim.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { createData } from "../data/index.js";
import { realProvider } from "../model/real.js";
import { nodeClock, nodePool } from "../platform/node.js";
import type { ModelProvider } from "../platform/types.js";
import { readModelSettings } from "../settings.js";
import { readLoopCard } from "../work/card.js";
import { reader } from "../work/reader.js";
import { refuseWhenRunFull, refuseWithoutRun, stopIfNotTaken, tick } from "../work/run.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function engineRead(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  options: { provider?: (apiKey: string) => ModelProvider } = {},
): Promise<number> {
  const recordId = args.find((a) => !a.startsWith("--")) ?? "";
  if (!ID.test(recordId)) {
    say("Usage: pnpm engine:read <record id> [--dry-run] [--budget <usd>] [--no-run]");
    return 2;
  }
  const dryRun = args.includes("--dry-run");
  const at = args.indexOf("--budget");
  const settings = readModelSettings(env);
  if (settings.anthropicApiKey === null) {
    say(`${settings.missing} Nothing was read. Put your Claude API key in .env.`);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  const file = load(readFileSync(join(REPO_ROOT, "workers", "reader.yaml"), "utf8"), {
    schema: CORE_SCHEMA,
  });
  const budget = (at >= 0 ? args[at + 1] : undefined) ?? readLoopCard("reader", file).budgetUsd;
  if (!budget || !/^\d+(\.\d+)?$/.test(budget)) {
    say("The budget must be a plain number of dollars, like 0.25.");
    return 2;
  }
  const key = settings.anthropicApiKey;
  const provider = options.provider ? options.provider(key) : realProvider(key);
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    if (await refuseWithoutRun(data, say, args.includes("--no-run"))) return 1;
    if (await refuseWhenRunFull(data, say)) return 1;
    if (!(await data.currentCard("reader"))) {
      say("The Reader has no current card in the database. Run: pnpm workers:sync");
      return 2;
    }
    let brainId: string | null = null;
    for (const b of await data.brainCards()) {
      if (await data.recordInfo(b.id, recordId)) {
        brainId = b.id;
        break;
      }
    }
    if (!brainId) {
      say("No Brain holds a source with that id.");
      return 1;
    }
    const task = await data.queueReadTask({ brainId, recordId, budgetUsd: budget, dryRun });
    const done = await tick(
      { data, provider, clock: nodeClock, log: say, handlers: { reader } },
      task,
    );
    await stopIfNotTaken(data, task, done);
    if (done.kind === "idle") {
      say(done.why ?? "The task was not taken: the Reader may be switched off.");
      return 1;
    }
    say(`task ${done.task}: ${done.state}`);
    say(done.why);
    return done.state === "done" ? 0 : 1;
  } finally {
    await pool.end();
  }
}

// Run as a script: pnpm engine:read <record id>
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineRead(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
