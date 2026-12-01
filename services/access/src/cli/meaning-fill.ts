// pnpm meaning:fill --brain <slug> [--only facts|passages] [--again]
//        [--line [--records <tag list .tsv> --kinds original,look-alike] [--after <passage id>]] --test-copy <db>  (task S3, passages only, test copies)
//
// Gives the facts and passages of one Brain their meaning, with the model on our own machine (HQ_MEANING_URL,
// started by "pnpm meaning:serve"). It signs in as the access service's own login (ACCESS_DATABASE_URL). It can
// be run again at any time: without --again it fills only the rows that have none. Proof material only for now.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { lineRefusal } from "../load/line-guard.js";
import { createMeaning, httpMeaning, type MeaningProvider } from "../model/meaning.js";
import { folderCards, nodeClock, nodePool } from "../platform/node.js";
import { fillMeanings } from "../work/meaning-fill.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const WORKER = "meaning-fill";

export async function meaningFill(
  env: NodeJS.ProcessEnv,
  argv: string[],
  say: (line: string) => void,
  provider?: MeaningProvider,
): Promise<number> {
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    return i < 0 ? null : (argv[i + 1] ?? "");
  };
  const slug = flag("--brain");
  const only = flag("--only");
  if (argv.includes("--line") && only !== null && only !== "passages") {
    say("--line works on passages only. Nothing was done.");
    return 2;
  }
  if (!slug || (only !== null && only !== "facts" && only !== "passages")) {
    say("Use: pnpm meaning:fill --brain <slug> [--only facts|passages] [--again]");
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  const server = env.HQ_MEANING_URL?.trim();
  if (!url || (!provider && !server)) {
    say("ACCESS_DATABASE_URL and HQ_MEANING_URL must be set (see .env.example). Nothing was done.");
    return 2;
  }
  const pool = nodePool(url, say);
  try {
    if (argv.includes("--line")) {
      const no = await lineRefusal(flag("--test-copy"), pool);
      if (no) {
        say(no);
        return 2;
      }
    }
    const data = createData(pool);
    await data.checkLogin();
    const brain = await data.brainBySlug(slug);
    if (!brain) {
      say(`There is no Brain "${slug}".`);
      return 2;
    }
    const cards = folderCards(join(REPO_ROOT, "workers"));
    const card = await cards.get(WORKER);
    if (!card?.budgetUsd) {
      say(`There is no card with a budget for ${WORKER} in workers/.`);
      return 2;
    }
    const meaning = createMeaning({
      data,
      provider: provider ?? httpMeaning(server as string),
      cards,
      clock: nodeClock,
      log: say,
    });
    let line: { recordIds: string[] | null; after: string | null } | undefined;
    if (argv.includes("--line")) {
      let recordIds: string[] | null = null;
      const tsv = flag("--records");
      if (tsv) {
        const kinds = (flag("--kinds") ?? "").split(",").filter((k) => k !== "");
        if (kinds.length === 0) {
          say("--records needs --kinds (for example original,look-alike). Nothing was done.");
          return 2;
        }
        recordIds = readFileSync(tsv, "utf8")
          .split("\n")
          .slice(1)
          .map((l) => l.split("\t"))
          .filter((c) => c[0] && kinds.includes(c[1] ?? ""))
          .map((c) => c[0] as string);
        say(`line: ${recordIds.length} records of kinds ${kinds.join(", ")}`);
      }
      line = { recordIds, after: flag("--after") };
    }
    const before = await data.meaningCounts(brain.id);
    say(
      `${brain.slug}: facts ${before.facts.done} of ${before.facts.all} have a meaning, passages ${before.passages.done} of ${before.passages.all}`,
    );
    const taskId = await data.startTask({
      brainId: brain.id,
      worker: WORKER,
      kind: "manual",
      trigger: "hand",
      askedBy: null,
      budgetUsd: card.budgetUsd,
      dryRun: false,
    });
    const started = Date.now();
    let result: Awaited<ReturnType<typeof fillMeanings>>;
    try {
      result = await fillMeanings({
        data,
        meaning,
        brainId: brain.id,
        task: { id: taskId, worker: WORKER },
        only: only === null ? undefined : (only as "facts" | "passages"),
        again: argv.includes("--again"),
        line,
        say,
      });
    } catch (cause) {
      await data.endTask(taskId, "failed", null);
      throw cause;
    }
    await data.endTask(
      taskId,
      result.ok ? "done" : "failed",
      result.stopped?.slice(0, 200) ?? null,
    );
    const after = await data.meaningCounts(brain.id);
    say(
      `${result.ok ? "done" : `stopped (${result.stopped})`} in ${Math.round((Date.now() - started) / 1000)} s: facts ${after.facts.done} of ${after.facts.all}, passages ${after.passages.done} of ${after.passages.all}`,
    );
    return result.ok ? 0 : 1;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  meaningFill(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
