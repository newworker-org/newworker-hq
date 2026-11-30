// pnpm engine:answer-check --file <questions.yaml> [--brain <slug>] [--n <count>]
//
// The live check of the Answerer that answers from passages (task A6). Asks the first n questions of
// a measure question file (task Q1) of one Brain, each as its own asker, with the real model,
// and prints COUNTS ONLY: how many got a Known sentence, the cost and the seconds of each answer,
// and the refused steps counted by reason. It never prints a question, an answer, a source or a
// quote. Needs an open run (pnpm engine:run start), the key (ANTHROPIC_API_KEY or HQ_MODEL_KEY) and
// ACCESS_DATABASE_URL.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { readQuestions } from "../measure/file.js";
import { realProvider } from "../model/real.js";
import { nodeClock, nodePool } from "../platform/node.js";
import type { ModelProvider } from "../platform/types.js";
import { readModelSettings } from "../settings.js";
import { readLoopCard } from "../work/card.js";
import { HANDLERS } from "../work/handlers.js";
import { refuseWhenRunFull, refuseWithoutRun, stopIfNotTaken, tick } from "../work/run.js";
import { meaningFromEnv } from "../work/search-config.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USE = "Use: pnpm engine:answer-check --file <questions.yaml> [--brain <slug>] [--n <1-20>]";

/** A note's text as a reason to count: no sentence, no quote, only the rule's name. */
export function reasonOf(verb: string, error: string | null): string | null {
  if (verb !== "skipped" || !error) return null;
  const refused = error.match(/^refused: ([^:"]+)/);
  if (refused) return refused[1]?.trim() ?? null;
  const code = error.match(/^moved to Thinking: (code check \(\w+\))/);
  if (code) return code[1] ?? null;
  if (/uncited text block/.test(error)) return "uncited blocks beside a cited one (answers)";
  return null;
}

export async function engineAnswerCheck(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  provider?: (apiKey: string) => ModelProvider,
): Promise<number> {
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i] ?? "";
    const v = args[i + 1];
    if (!["--file", "--brain", "--n"].includes(k) || !v) {
      say(USE);
      return 2;
    }
    flags.set(k, v);
  }
  const file = flags.get("--file");
  const n = Number(flags.get("--n") ?? 5);
  if (!file || !Number.isInteger(n) || n < 1 || n > 20) {
    say(USE);
    return 2;
  }
  const settings = readModelSettings(env);
  const key = settings.anthropicApiKey;
  if (key === null) {
    say(`${settings.missing} No call was made.`);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  // Without search by meaning the passages are found by words alone, and the counts below would not
  // show the Answerer: stop here (round 1 of PR 67).
  const meaningServer = meaningFromEnv(env);
  if (!meaningServer) {
    say(
      "Search by meaning is off (HQ_MEANING_URL is not set, or config/search.yaml says false). The check would find passages by words alone. No call was made.",
    );
    return 2;
  }
  try {
    await meaningServer.embed(["deneme"]);
  } catch {
    say("The meaning server does not answer at HQ_MEANING_URL. No call was made.");
    return 2;
  }
  let qfile: ReturnType<typeof readQuestions>;
  try {
    qfile = readQuestions(file);
  } catch {
    say("The question file is not a measure question file (task Q1); none of it is shown.");
    return 2;
  }
  const questions = qfile.questions.slice(0, n);
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    if (await refuseWithoutRun(data, say, false)) return 1;
    if (await refuseWhenRunFull(data, say)) return 1;
    const slug = flags.get("--brain") ?? qfile.brain;
    const brain = slug ? (await data.brainBySlug(slug))?.id : await data.ownBrainId();
    if (!brain) {
      say("There is no such Brain.");
      return 1;
    }
    const row = await data.currentCard("answerer");
    if (!row) {
      say("The Answerer's card is not in the database. Run pnpm workers:sync first.");
      return 1;
    }
    const card = readLoopCard("answerer", row.card, row.n);
    say(`Answerer card version ${row.n}. Questions: ${questions.length}.`);
    const reasons = new Map<string, number>();
    let known = 0;
    let meaningUsed = 0;
    let usd = 0;
    for (const [i, q] of questions.entries()) {
      const queued = await data.queueAnswer(
        brain,
        { question: q.question, asked_by: null, asked_as: qfile.asker },
        String(card.budgetUsd ?? "0"),
      );
      const done = await tick(
        {
          data,
          provider: provider ? provider(key) : realProvider(key),
          clock: nodeClock,
          log: () => {},
          handlers: HANDLERS,
          meaning: meaningServer,
        },
        queued.task,
      );
      await stopIfNotTaken(data, queued.task, done);
      const a = await data.answerOfTask(brain, queued.task);
      const notes = await data.notesOfTask(queued.task);
      for (const nt of notes) {
        const why = reasonOf(nt.verb, nt.error);
        if (why) reasons.set(why, (reasons.get(why) ?? 0) + 1);
      }
      const sentNote = notes.filter((x) => x.verb === "sent" && x.target === "passages");
      const sent = sentNote.length;
      const used = (sentNote[0]?.message as { meaning?: boolean } | null)?.meaning === true;
      if (used) meaningUsed += 1;
      const counts = notes.find((x) => x.verb === "read" && x.target === "answer")?.message as
        | Record<string, unknown>
        | undefined;
      const cost = Number(a?.cost_usd ?? 0);
      usd += cost;
      if (a?.found) known += 1;
      say(
        `${i + 1}. ${done.kind === "ran" ? done.state : "not run"}: ${a?.found ? "Known filled" : "no Known"} (${a?.known.length ?? 0} sentence(s)), $${cost.toFixed(4)}, ${((a?.ms_total ?? 0) / 1000).toFixed(1)} s, passage list written: ${sent === 1 ? "yes" : "no"}, meaning used: ${used ? "yes" : "no"}`,
      );
      if (counts) {
        say(
          `   blocks ${counts.text_blocks}, cited blocks ${counts.cited_blocks}, citations ${counts.citations} (good ${counts.good}, bad ${JSON.stringify(counts.bad)}), code refusals ${JSON.stringify(counts.refused)}, name/denial notes ${JSON.stringify(counts.soft)}, only uncited: ${counts.uncited_only}, says files do not say: ${counts.says_files_do_not_say}`,
        );
      }
    }
    say(`Meaning used in ${meaningUsed} of ${questions.length} answers.`);
    say(`Known filled: ${known} of ${questions.length}. Cost: $${usd.toFixed(4)}.`);
    say("Refused or noted, by reason (counts only):");
    if (reasons.size === 0) say("  none");
    for (const [why, c] of [...reasons].sort((x, y) => y[1] - x[1])) say(`  ${c}  ${why}`);
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineAnswerCheck(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
