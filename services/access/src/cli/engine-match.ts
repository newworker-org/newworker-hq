// pnpm engine:match <brain>   runs the Matcher once on one Brain (a slug or an id) and prints
//                             how many things it merged, suggested and kept apart.
//
// It calls no model, so it needs no API key. It signs in as the access service's own login
// (ACCESS_DATABASE_URL), never as the owner. It makes one task for the Matcher and runs it through
// the worker loop, so the log shows the run like any other. The Matcher's card must be current:
// run "pnpm workers:sync" first.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { nodeClock, nodePool } from "../platform/node.js";
import type { ModelProvider } from "../platform/types.js";
import { createHandlers } from "../work/handlers.js";
import { tick } from "../work/run.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

/** The loop needs a provider; the Matcher never asks one. */
const noModel: ModelProvider = {
  countTokens: async () => {
    throw new Error("the Matcher calls no model");
  },
  create: async () => {
    throw new Error("the Matcher calls no model");
  },
};

export async function engineMatch(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
): Promise<number> {
  const which = args[0]?.trim();
  if (!which) {
    say("Say which Brain: pnpm engine:match <brain>");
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
    const brain = await data.brainIdOf(which);
    if (!brain) {
      say(`No Brain called "${which}".`);
      return 1;
    }
    const task = await data.queueMatchTask(brain);
    const done = await tick(
      { data, provider: noModel, clock: nodeClock, log: say, handlers: createHandlers(data) },
      task,
    );
    if (done.kind !== "ran") {
      say("The Matcher's task was not taken. Is its card current? Run: pnpm workers:sync");
      return 1;
    }
    say(done.why);
    return done.state === "done" ? 0 : 1;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineMatch(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
