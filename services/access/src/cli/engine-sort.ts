// pnpm engine:sort <record id> [--brain <slug>] [--no-run]
//
// Runs the Sorter once on one record's facts, with the real model, by hand: for a record whose Checker ran
// before the Sorter existed, or whose Sorter stopped at a cap. The task has no parent, so it sorts every live
// fact of the record that is not confirmed. It needs the key (ANTHROPIC_API_KEY or HQ_MODEL_KEY),
// ACCESS_DATABASE_URL, and the card in the database (pnpm workers:sync). The Brain is our own unless --brain names one.
// It makes one task, runs only that task, and signs in as the access service's own login.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { realProvider } from "../model/real.js";
import { nodeClock, nodePool } from "../platform/node.js";
import type { ModelProvider } from "../platform/types.js";
import { readModelSettings } from "../settings.js";
import { readLoopCard } from "../work/card.js";
import { createHandlers } from "../work/handlers.js";
import { refuseWhenRunFull, refuseWithoutRun, stopIfNotTaken, tick } from "../work/run.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The record id (the first word that is not a flag or the Brain's slug), the slug and where `--brain` stands. */
export function readArgs(args: string[]): {
  recordId: string | undefined;
  slug: string | undefined;
  at: number;
} {
  const at = args.indexOf("--brain");
  const slug = at >= 0 ? args[at + 1] : undefined;
  const recordId = args.filter(
    (a, i) => a !== "--no-run" && (at < 0 || (i !== at && i !== at + 1)),
  )[0];
  return { recordId, slug, at };
}

export async function engineSort(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  provider?: (apiKey: string) => ModelProvider,
): Promise<number> {
  const { recordId, slug, at } = readArgs(args);
  if (!recordId || !UUID.test(recordId) || (at >= 0 && !slug)) {
    say("Use: pnpm engine:sort <record id> [--brain <slug>] [--no-run]");
    return 2;
  }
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
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    if (await refuseWithoutRun(data, say, args.includes("--no-run"))) return 1;
    if (await refuseWhenRunFull(data, say)) return 1;
    const brain = slug ? (await data.brainBySlug(slug))?.id : await data.ownBrainId();
    if (!brain) {
      say(
        slug ? `There is no Brain "${slug}".` : "Our own Brain is not made yet. Run pnpm db:seed.",
      );
      return 1;
    }
    const row = await data.currentCard("sorter");
    if (!row) {
      say("The Sorter's card is not in the database. Run pnpm workers:sync first.");
      return 1;
    }
    const card = readLoopCard("sorter", row.card, row.n);
    const task = await data.sorting.queue(brain, recordId, String(card.budgetUsd ?? "0"));
    const key = settings.anthropicApiKey;
    const done = await tick(
      {
        data,
        provider: provider ? provider(key) : realProvider(key),
        clock: nodeClock,
        log: say,
        handlers: createHandlers(data),
      },
      task,
    );
    await stopIfNotTaken(data, task, done);
    if (done.kind === "idle") {
      say(done.why ?? "The task was not taken. Is the Sorter switched off?");
      return 1;
    }
    say(`Task ${done.task}: ${done.state}. ${done.why}`);
    return done.state === "done" ? 0 : 1;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineSort(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
