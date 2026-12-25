// pnpm run:work                works on the runs customers' teams were ordered, until it is stopped (docs/case-run.md)
// pnpm run:work --until-idle   until none is due
//
// It is the loop of pnpm work:run (src/work/pool.ts) with other work in it: config/case-run.yaml says how many runs go at
// once, and a stop gives those going 30 seconds. It needs two keys, the model's and the search's. Without one it takes no
// run, says so, and stays: the test copy's container starts it beside the page and the loop of HQ's own tasks.
//
// It signs in as the access service's own login (ACCESS_DATABASE_URL). What it prints may end up in a public log: ids, keys
// and numbers, never a name, an address or what somebody said.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { readCaseRunConfig, readParallelKey } from "../case-run/config.js";
import { nextRun } from "../case-run/runner.js";
import { customers } from "../data/customer/index.js";
import { createData } from "../data/index.js";
import { atOnce, readAtOnce } from "../model/at-once.js";
import { createModel } from "../model/index.js";
import { readMonthZone } from "../model/month-zone.js";
import { realProvider } from "../model/real.js";
import { readPagesConfig } from "../pages/config.js";
import { type PageReader, pageReader } from "../pages/reader.js";
import { nodeClock, nodePool } from "../platform/node.js";
import type { ModelProvider } from "../platform/types.js";
import { readModelSettings, readTotalNeeded } from "../settings.js";
import { poolOf, type Tick } from "../work/pool.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
/** How long it sleeps when no run is due. */
const IDLE_MS = 5_000;
/** The agents of a customer's team have no worker card. Their limits stand in the run. */
const NO_CARDS = { get: async () => null };

export async function caseRunner(
  env: NodeJS.ProcessEnv,
  args: readonly string[],
  say: (line: string) => void,
  made: {
    provider?: (key: string) => ModelProvider;
    reader?: PageReader;
    fetch?: typeof fetch;
  } = {},
): Promise<number> {
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  const most = readAtOnce(env);
  if ("why" in most) {
    say(most.why);
    return 2;
  }
  const config = readCaseRunConfig();
  const model = readModelSettings(env);
  const search = readParallelKey(env);
  const missing = model.missing ?? search.missing;
  if (missing !== null) say(`${missing} No run is taken until both keys are there.`);

  // About three connections a run: its work, its word that it is still there, and its money.
  const pool = nodePool(url, say, { max: config.runsAtOnce * 3 + 2 });
  const stop = new AbortController();
  const onSignal = () => {
    if (stop.signal.aborted) return;
    stop.abort();
    say("Stopping: no new run is taken, and those going have 30 s to end their step.");
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  try {
    await createData(pool).checkLogin();
    const monthZone = readMonthZone();
    const totalNeeded = readTotalNeeded(env);
    const ticksOf = (cut: AbortSignal): Tick => {
      if (model.anthropicApiKey === null || search.key === null)
        return async () => ({ kind: "idle" });
      const provider = atOnce(
        (made.provider ?? realProvider)(model.anthropicApiKey),
        most.atOnce,
        Date.now,
        say,
      );
      return nextRun({
        ...{ db: customers(pool, nodeClock), config, clock: nodeClock, stops: stop.signal, cut },
        ...{ searchKey: search.key, ...(made.fetch ? { fetch: made.fetch } : {}) },
        reader: made.reader ?? pageReader({ config: readPagesConfig() }),
        modelOf: (data, signal) =>
          createModel({
            ...{ data, signal, provider, cards: NO_CARDS, clock: nodeClock, log: say },
            ...{ monthZone, totalNeeded },
          }),
      });
    };
    await poolOf(ticksOf, {
      slots: config.runsAtOnce,
      mode: args.includes("--until-idle") ? "until-idle" : "loop",
      ...{ stopped: () => stop.signal.aborted, stop: stop.signal, say, idleMs: IDLE_MS },
    });
    return 0;
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    await pool.end();
  }
}

// Run as a script: pnpm run:work
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  caseRunner(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
