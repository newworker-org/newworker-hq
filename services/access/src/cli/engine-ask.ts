// pnpm engine:ask "<question>" [--brain <slug>] [--level <n>] [--sections <B3,C1>]
//
// Asks one question of one Brain with the real model and prints Known, Thinking, the facts used
// and the cost. The Brain is our own unless --brain names one. The asker sees up to --level
// (default 4) and the areas in --sections (default: every area of the Brain).
// It needs the key (ANTHROPIC_API_KEY or HQ_MODEL_KEY), ACCESS_DATABASE_URL, and the card in the database (pnpm workers:sync).
// It makes one task, runs only that task, and signs in as the access service's own login.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { realProvider } from "../model/real.js";
import { nodeClock, nodePool } from "../platform/node.js";
import type { ModelProvider } from "../platform/types.js";
import { readModelSettings } from "../settings.js";
import { readLoopCard } from "../work/card.js";
import { HANDLERS } from "../work/handlers.js";
import { refuseWhenRunFull, refuseWithoutRun, stopIfNotTaken, tick } from "../work/run.js";
import { meaningFromEnv, readSearchConfig } from "../work/search-config.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USE =
  'Use: pnpm engine:ask "<question>" [--brain <slug>] [--level <1-4>] [--sections <B3,C1>] [--no-run]';

export async function engineAsk(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  provider?: (apiKey: string) => ModelProvider,
): Promise<number> {
  const flags = new Map<string, string>();
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a === "--brain" || a === "--level" || a === "--sections") {
      const v = args[i + 1];
      if (!v) {
        say(USE);
        return 2;
      }
      flags.set(a, v);
      i++;
    } else if (a !== "--no-run") rest.push(a);
  }
  const question = rest[0]?.trim();
  const level = Number(flags.get("--level") ?? 4);
  if (!question || rest.length !== 1 || !Number.isInteger(level) || level < 1 || level > 4) {
    say(USE);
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
    const slug = flags.get("--brain");
    const brain = slug ? (await data.brainBySlug(slug))?.id : await data.ownBrainId();
    if (!brain) {
      say(
        slug ? `There is no Brain "${slug}".` : "Our own Brain is not made yet. Run pnpm db:seed.",
      );
      return 1;
    }
    const row = await data.currentCard("answerer");
    if (!row) {
      say("The Answerer's card is not in the database. Run pnpm workers:sync first.");
      return 1;
    }
    const card = readLoopCard("answerer", row.card, row.n);
    const sections = flags.has("--sections")
      ? (flags.get("--sections") as string)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : (await data.sectionsOfBrain(brain)).map((s) => s.code);
    const queued = await data.queueAnswer(
      brain,
      { question, asked_by: null, asked_as: { level, sections } },
      String(card.budgetUsd ?? "0"),
    );
    const task = queued.task;
    const key = settings.anthropicApiKey;
    say(
      meaningFromEnv(env)
        ? "Search by meaning: on (words and meaning)."
        : "Search by meaning: off (words only).",
    );
    const done = await tick(
      {
        data,
        provider: provider ? provider(key) : realProvider(key),
        clock: nodeClock,
        log: say,
        handlers: HANDLERS,
        meaning: meaningFromEnv(env),
        search: readSearchConfig(),
      },
      task,
    );
    await stopIfNotTaken(data, task, done);
    if (done.kind === "idle") {
      say(done.why ?? "The task was not taken. Is the Answerer switched off?");
      return 1;
    }
    say(`Task ${done.task}: ${done.state}. ${done.why}`);
    const a = await data.answerOfTask(brain, task);
    if (!a) return 1;
    say(`Asked as: level ${level}, areas ${sections.join(", ") || "none"}`);
    say(a.found ? "Known:" : "Known: nothing.");
    for (const k of a.known) say(`  ${k.n + 1}. ${k.sentence}`);
    say("Thinking (not checked):");
    say(`  ${(a.thinking ?? "").split("\n").join("\n  ")}`);
    say(`Facts seen: ${a.seen}. Facts used: ${a.used.length}`);
    for (const u of a.used) say(`  [${u.sentence + 1}] ${u.claim_id}: ${u.statement}`);
    say(
      `Oldest fact: ${a.oldest_fact ?? "none"}. Time: ${a.ms_total ?? 0} ms. Cost: $${a.cost_usd}`,
    );
    return done.state === "done" ? 0 : 1;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineAsk(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
