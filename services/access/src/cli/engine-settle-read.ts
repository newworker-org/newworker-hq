// pnpm engine:settle-read
//
// Review R2, finding 5: a one-off for a database from before task R2. A Reader that ended "done" left its record
// "parsed", so the record's drop never settled. This moves each record whose reading is in fact finished (its
// Reader task done and every batch read, or no text) to "read", in every Brain, and prints how many. The rest stay
// "parsed": read them with pnpm engine:read <record id>. No model call, no migration. Safe to run twice: the second
// run moves nothing. Signs in as the access service's own login.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { nodePool } from "../platform/node.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

export async function engineSettleRead(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
): Promise<number> {
  if (args.length > 0) {
    say("Use: pnpm engine:settle-read");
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
    let moved = 0;
    for (const brain of await data.brainCards()) {
      const ids = await data.settleReadRecords(brain.id);
      if (ids.length > 0) say(`Brain ${brain.id}: ${ids.length} files moved to read.`);
      moved += ids.length;
    }
    say(
      moved === 0
        ? "Nothing to settle: no file left parsed has a finished reading."
        : `${moved} files moved to read in all.`,
    );
    return 0;
  } finally {
    await pool.end();
  }
}

// Run as a script: pnpm engine:settle-read
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineSettleRead(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
