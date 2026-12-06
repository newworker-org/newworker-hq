// pnpm engine:change resume <set id>   queues a fresh applier task for a change set left `applying` or `undoing`
//                                      (its first task failed, and its failed task shows in Sorunlar).
// pnpm engine:change eval [--no-run]   runs the Düzeltici's twelve made-up cases (eval/duzeltici/cases.ornek.json)
//                                      through the real model once, in a Brain of its own, and prints the lines it
//                                      found, missed and got wrong. It gates nothing. Needs the key, the Düzeltici's
//                                      card in the database (pnpm workers:sync) and an open run (pnpm engine:run).
//
// It never marks a half-applied set failed, and it signs in as the access service's own login
// (ACCESS_DATABASE_URL), never as the owner. The worker loop then takes the task like any other.

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createDuzelticiEvalData } from "../data/duzeltici-eval.js";
import { createData } from "../data/index.js";
import { realProvider } from "../model/real.js";
import { nodeClock, nodePool } from "../platform/node.js";
import type { ModelProvider } from "../platform/types.js";
import { readModelSettings } from "../settings.js";
import { evalWorld, scoreCase, totals } from "../work/duzeltici-eval.js";
import { createHandlers } from "../work/handlers.js";
import { refuseWhenRunFull, refuseWithoutRun, stopIfNotTaken, tick } from "../work/run.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

export const EVAL_FILE = join(REPO_ROOT, "eval", "duzeltici", "cases.ornek.json");

/** pnpm engine:change eval: the twelve cases through the real model, once. */
async function runEval(
  env: NodeJS.ProcessEnv,
  args: string[],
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
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  const world = evalWorld.parse(JSON.parse(readFileSync(EVAL_FILE, "utf8")));
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    if (await refuseWithoutRun(data, say, args.includes("--no-run"))) return 1;
    if (await refuseWhenRunFull(data, say)) return 1;
    if (!(await data.currentCard("duzeltici"))) {
      say("The Düzeltici's card is not in the database. Run pnpm workers:sync first.");
      return 1;
    }
    const evalData = createDuzelticiEvalData(pool);
    const person = await evalData.anyPerson();
    if (!person) {
      say("There is no person in the database. Run pnpm people:add first.");
      return 1;
    }
    const planted = await evalData.plant(
      `ornek-duzeltici-${randomBytes(3).toString("hex")}`,
      world,
    );
    say(`Brain ${planted.slug}: ${world.facts.length} facts, ${world.cases.length} cases.`);
    const handlers = createHandlers(data);
    const key = settings.anthropicApiKey;
    const scored = [];
    for (const c of world.cases) {
      const started = await data.changes.start(
        planted.slug,
        person,
        {
          instruction: c.instruction,
        },
        { preparingMax: 1000, aDayMax: 100_000 },
      );
      if ("refused" in started || "bad_request" in started.ok) {
        say(`${c.id}: the case could not start.`);
        return 1;
      }
      const taskId = started.ok.task_id;
      const done = await tick(
        {
          data,
          provider: provider ? provider(key) : realProvider(key),
          clock: nodeClock,
          log: () => {},
          handlers,
        },
        taskId,
      );
      await stopIfNotTaken(data, taskId, done);
      const newest = await data.changes.list(planted.slug, { limit: 1 });
      const setId = newest?.sets[0]?.id;
      const got = setId ? await evalData.result(planted.brainId, setId, planted.facts) : null;
      if (!got) {
        say(`${c.id}: no set (${done.kind === "ran" ? done.state : "task not taken"}).`);
        scored.push({ found: [], missed: ["no set"], wrong: [] });
        continue;
      }
      const s = scoreCase(c, got);
      scored.push(s);
      say(
        `${c.id} (${c.what}): ${got.state}${got.note ? ` ${got.note}` : ""}, ${got.lines.length} lines; found ${s.found.length}` +
          `${s.missed.length ? `, missed [${s.missed.join("; ")}]` : ""}${s.wrong.length ? `, wrong [${s.wrong.join("; ")}]` : ""}`,
      );
    }
    const t = totals(scored);
    say(`Total: found ${t.found}, missed ${t.missed}, wrong ${t.wrong}.`);
    return 0;
  } finally {
    await pool.end();
  }
}

export async function engineChange(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  provider?: (apiKey: string) => ModelProvider,
): Promise<number> {
  const [command, setId] = args;
  if (command === "eval") return runEval(env, args, say, provider);
  if (command !== "resume" || !setId?.trim()) {
    say("Say what to do: pnpm engine:change resume <set id>, or pnpm engine:change eval");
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
