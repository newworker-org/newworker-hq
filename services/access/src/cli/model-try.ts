// pnpm model:try   one real model call through the money wrapper, in a task for our own Brain
//
// It needs the key (ANTHROPIC_API_KEY or HQ_MODEL_KEY). Without one it says so and stops: no database, no call. It signs
// in to the database as the access service's own login (ACCESS_DATABASE_URL), never as the
// owner. Settings come from the environment, and from the repository's .env when there is one
// (a value already in the environment wins).

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { tryModel } from "../model/try.js";
import { folderCards, nodeClock, nodePool } from "../platform/node.js";
import type { ModelProvider } from "../platform/types.js";
import { readModelSettings } from "../settings.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

/**
 * Runs the command. Returns the exit status; "say" gets each line to print. "provider" is for
 * tests: without it src/model/try.ts makes the real provider from the key.
 */
export async function modelTry(
  env: NodeJS.ProcessEnv,
  say: (line: string) => void,
  provider?: (apiKey: string) => ModelProvider,
): Promise<number> {
  const settings = readModelSettings(env);
  if (settings.anthropicApiKey === null) {
    say(`${settings.missing} No call was made. Put your Claude API key in .env, then try again.`);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say(
      "ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example. No call was made.",
    );
    return 2;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const key = settings.anthropicApiKey;
    const rest = {
      data,
      cards: folderCards(join(REPO_ROOT, "workers")),
      clock: nodeClock,
      log: say,
    };
    const result = await tryModel(
      provider ? { ...rest, provider: provider(key) } : { ...rest, apiKey: key },
    );
    for (const line of result.lines) say(line);
    return result.ok ? 0 : 1;
  } finally {
    await pool.end();
  }
}

// Run as a script: pnpm model:try
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  modelTry(process.env, (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
