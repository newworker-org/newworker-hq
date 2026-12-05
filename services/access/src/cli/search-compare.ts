// pnpm search:compare --questions <file> --out <file>
//
// Runs every query of a gold set on both search engines and writes a Markdown table a query:
// rank, title, address, the engine, and the overlap. Both files must be outside the repository
// (the gold sets hold real companies). It writes no Brain data: its task has no Brain and is a
// dry run. Each search is still priced and written as a step, inside the run "compare-<date>"
// with its own cap (config/runs.yaml, "compare"). Without HQ_SERPER_KEY it runs "claude" alone
// and says so. It needs the Claude key (ANTHROPIC_API_KEY or HQ_MODEL_KEY) and the database.

import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { createModel, MONTH_LOCK_WAIT_MS } from "../model/index.js";
import { realProvider } from "../model/real.js";
import { folderCards, nodeClock, nodePool } from "../platform/node.js";
import type { ModelProvider } from "../platform/types.js";
import {
  assertOutsideRepo,
  type EngineRun,
  parseQuestions,
  queryTable,
  writeNewFile,
} from "../search/compare.js";
import {
  type Engine,
  readSerperKey,
  readWebSearchConfig,
  toolPricesOf,
  type WebSearchConfig,
} from "../search/config.js";
import { createSearcher } from "../search/index.js";
import { readModelSettings } from "../settings.js";
import { startBeat } from "../work/beat.js";
import { readRunCaps } from "./engine-run.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const COMPARE_WORKER = "searcher";
const USAGE = [
  "Usage: pnpm search:compare --questions <file> --out <file>",
  "Both files must be outside the repository. The output file must not exist yet.",
  'A named run counts every model call while it is open, whichever worker makes it: the run "compare-<date>"',
  "is open while this command works, so run it when nothing else runs.",
].join("\n");

/** For tests: a provider and a fetch that never reach the network, and another repository root. */
export type CompareHooks = {
  provider?: (apiKey: string) => ModelProvider;
  fetch?: typeof fetch;
  repoRoot?: string;
  runsFile?: string;
  day?: string;
  config?: WebSearchConfig;
};

function argOf(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

export async function searchCompare(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  hooks: CompareHooks = {},
): Promise<number> {
  const questionsFile = argOf(args, "--questions");
  const outFile = argOf(args, "--out");
  if (!questionsFile || !outFile) {
    say(USAGE);
    return 2;
  }
  const repo = hooks.repoRoot ?? REPO_ROOT;
  try {
    assertOutsideRepo(questionsFile, repo, "The questions file");
    assertOutsideRepo(outFile, repo, "The output file");
  } catch (cause) {
    say(cause instanceof Error ? cause.message : String(cause));
    return 2;
  }
  try {
    lstatSync(outFile);
    say(
      `The output file ${outFile} is there already: give a path that is free. No search was made.`,
    );
    return 2;
  } catch (cause) {
    if ((cause as { code?: string }).code !== "ENOENT") throw cause;
  }
  if (!existsSync(questionsFile)) {
    say(`There is no questions file at ${questionsFile}.`);
    return 2;
  }
  const questions = parseQuestions(readFileSync(questionsFile, "utf8"));

  const settings = readModelSettings(env);
  if (settings.anthropicApiKey === null) {
    say(`${settings.missing} No search was made.`);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say(
      "ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example. No search was made.",
    );
    return 2;
  }
  const config = hooks.config ?? readWebSearchConfig();
  const serperKey = readSerperKey(env);
  const engines: Engine[] = serperKey === null ? ["claude"] : ["claude", "serper"];
  const day = hooks.day ?? new Date().toISOString().slice(0, 10);
  const runName = `compare-${day}`;
  const cap = readRunCaps(hooks.runsFile).compare;
  if (cap === undefined) {
    say('config/runs.yaml has no cap for "compare". No search was made.');
    return 2;
  }

  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const opened = await data.startRun({
      name: runName,
      capUsd: cap,
      personId: null,
      lockWaitMs: MONTH_LOCK_WAIT_MS,
    });
    if (opened.kind !== "opened") {
      say(
        `The run "${runName}" could not be opened (${JSON.stringify(opened)}). No search was made.`,
      );
      return 1;
    }
    const lines: string[] = [];
    let exit = 0;
    try {
      const key = settings.anthropicApiKey;
      const provider = hooks.provider ? hooks.provider(key) : realProvider(key);
      const model = createModel({
        data,
        provider,
        cards: folderCards(join(repo, "workers")),
        clock: nodeClock,
        log: say,
        toolPrices: toolPricesOf(config),
      });
      const searcher = createSearcher({
        data,
        model,
        config,
        serperKey,
        clock: nodeClock,
        log: say,
        ...(hooks.fetch ? { fetch: hooks.fetch } : {}),
      });
      // A task with no Brain: nothing of this run is written into a Brain.
      const taskId = await data.startTask({
        brainId: null,
        worker: COMPARE_WORKER,
        kind: "test",
        trigger: "hand",
        askedBy: null,
        budgetUsd: cap,
        dryRun: true,
      });
      const beat = await startBeat({
        data,
        worker: COMPARE_WORKER,
        taskId,
        target: runName,
        log: say,
      });
      let spent = 0n;
      try {
        lines.push(`# Search compare ${day}`, "");
        if (serperKey === null) {
          const note = "HQ_SERPER_KEY is not set: only claude ran. There is no overlap to count.";
          lines.push(note, "");
          say(note);
        }
        for (const q of questions) {
          lines.push(`## ${q.company.replace(/\s+/g, " ")}`, "");
          for (const query of q.queries) {
            const runs: EngineRun[] = [];
            for (const engine of engines) {
              const answer = await searcher.search({
                task: { id: taskId, brainId: null, worker: COMPARE_WORKER },
                query,
                engine,
                keep: false,
              });
              if (answer.ok) {
                runs.push({ engine, ok: true, results: answer.results, costUsd: answer.costUsd });
                spent += BigInt(Math.round(Number(answer.costUsd) * 1e9));
              } else {
                runs.push({ engine, ok: false, reason: answer.reason });
                exit = 1;
                if (answer.why === "cap") break;
              }
            }
            lines.push(queryTable(q.company, query, runs), "");
          }
        }
        await data.endTask(taskId, exit === 0 ? "done" : "failed", null);
      } finally {
        await beat.stop().catch(() => {});
      }
      lines.push(
        `Spent on this run: about $${(Number(spent) / 1e9).toFixed(4)} (steps of the task ${taskId}, run ${runName}).`,
      );
    } finally {
      await data.stopRun({ personId: null, lockWaitMs: MONTH_LOCK_WAIT_MS });
    }
    writeNewFile(outFile, `${lines.join("\n")}\n`);
    say(`Wrote ${outFile}.${exit === 0 ? "" : " Some searches failed: the tables say which."}`);
    return exit;
  } finally {
    await pool.end();
  }
}

// Run as a script: pnpm search:compare
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  searchCompare(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
