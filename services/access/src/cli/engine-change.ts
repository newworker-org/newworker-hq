// pnpm engine:change resume <set id>   queues a fresh applier task for a change set left `applying` or `undoing`
//                                      (its first task failed, and its failed task shows in Sorunlar).
//
// It never marks a half-applied set failed, and it signs in as the access service's own login
// (ACCESS_DATABASE_URL), never as the owner. The worker loop then takes the task like any other.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { nodePool } from "../platform/node.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

export async function engineChange(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
): Promise<number> {
  const [command, setId] = args;
  if (command !== "resume" || !setId?.trim()) {
    say("Say what to do: pnpm engine:change resume <set id>");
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
    const brain = await data.changes.brainOfSet(setId.trim());
    if (!brain) {
      say(`No change set ${setId}.`);
      return 1;
    }
    const task = await data.changes.resume(brain, setId.trim());
    if (!task) {
      say("That set is neither applying nor undoing, so there is nothing to resume.");
      return 1;
    }
    say(`Queued task ${task} for the set. Run the worker loop to take it.`);
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineChange(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
