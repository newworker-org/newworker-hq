// pnpm workers:sync   writes the cards of workers/ into worker_card (src/data/cards.ts)
//
// A worker with no row gets its file as version 1, current. A changed file becomes a new
// version that waits for a person's yes in the Queue. A file the table already holds writes
// nothing, so running it twice is safe. When any file is not a card the loop can run, nothing
// is written at all and the command says which file and why.
//
// It signs in as the access service's own login (ACCESS_DATABASE_URL), never as the owner.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { createData } from "../data/index.js";
import { WORKER_NAME } from "../model/cards.js";
import { nodePool } from "../platform/node.js";
import { readLoopCard } from "../work/card.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

/** Every card file in a folder, read and checked. "problems" names each file that is not one. */
export function cardsInFolder(folder: string): {
  cards: { worker: string; card: unknown }[];
  problems: string[];
} {
  const cards: { worker: string; card: unknown }[] = [];
  const problems: string[] = [];
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith(".yaml"))
    .sort()) {
    const worker = file.slice(0, -".yaml".length);
    if (!WORKER_NAME.test(worker)) {
      problems.push(`${file}: the file name is not a worker's name`);
      continue;
    }
    try {
      const parsed = load(readFileSync(join(folder, file), "utf8"), { schema: CORE_SCHEMA });
      readLoopCard(worker, parsed);
      cards.push({ worker, card: parsed });
    } catch (cause) {
      problems.push(`${file}: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  }
  return { cards, problems };
}

/** Runs the command. Returns the exit status; "say" gets each line to print. */
export async function workersSync(
  env: NodeJS.ProcessEnv,
  say: (line: string) => void,
  folder = join(REPO_ROOT, "workers"),
): Promise<number> {
  const { cards, problems } = cardsInFolder(folder);
  if (problems.length > 0) {
    for (const p of problems) say(p);
    say("No card was written. Fix the files above, then run it again.");
    return 1;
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
    const words = {
      added: "version 1 written, current",
      waiting: "new version written; it waits for a yes in the Queue",
      same: "the current version is this file; nothing written",
      waiting_already: "this file already waits for a yes; nothing written",
    };
    for (const s of await data.syncCards(cards)) say(`${s.worker}: ${words[s.did]} (n ${s.n})`);
    return 0;
  } finally {
    await pool.end();
  }
}

// Run as a script: pnpm workers:sync
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  workersSync(process.env, (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
