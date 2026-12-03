// The paid half of "pnpm engine:replace" (task R20b, PR C): --write, --sample and --traps. The
// free half (--dry, --undo) is in ./engine-replace.ts, which hands these flags here.
//
//   --write [--force-off-switch]       one call per held fact with candidates, then the marks, one task, one
//                                      run_step note. Refused while replace_on_write is false, unless
//                                      --force-off-switch is given (the gate runs it by hand on a copy Brain).
//   --sample N --seed S --sheet <file> the blind sheet: N marks picked by the seed, old fact, new fact and both
//                                      quotes, no verdict, no reason. With --write: the marks of this run.
//                                      Alone: every fact of the Brain that names the fact it replaces.
//   --traps <file>                     the call and the decision on each hand-written pair (src/replace/traps.ts);
//                                      prints only "wrong replacement N of M".
// It prints counts only, never a quote, except into the sheet file.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { createData } from "../data/index.js";
import { createModel } from "../model/index.js";
import { realProvider } from "../model/real.js";
import { folderCards, nodeClock, nodePool } from "../platform/node.js";
import type { ModelProvider } from "../platform/types.js";
import { REPLACER, replaceAsk } from "../replace/ask.js";
import { type ReplaceConfig, readReplaceConfig } from "../replace/config.js";
import { type MadePair, runPass } from "../replace/pass.js";
import { parseTraps, runTraps } from "../replace/traps.js";
import type { FactRow } from "../replace/types.js";
import { readModelSettings } from "../settings.js";
import { readLoopCard } from "../work/card.js";
import { pick } from "./engine-links-a.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const WORKERS = join(REPO_ROOT, "workers");

export type CallFlags = {
  write: boolean;
  forceOffSwitch: boolean;
  sample: { n: number; seed: number; sheet: string } | null;
  traps: string | null;
};

/** The flags of this half, or a reason they are wrong. Null when none of them is given. */
export function callFlags(argv: string[]): CallFlags | string | null {
  const val = (flag: string) => {
    const at = argv.indexOf(flag);
    return at < 0 ? null : (argv[at + 1] ?? "");
  };
  const write = argv.includes("--write");
  const forceOffSwitch = argv.includes("--force-off-switch");
  const sample = val("--sample");
  const seed = val("--seed");
  const sheet = val("--sheet");
  const traps = val("--traps");
  if (!write && !forceOffSwitch && sample === null && traps === null) return null;
  const known = new Set([
    "--write",
    "--force-off-switch",
    "--sample",
    "--seed",
    "--sheet",
    "--traps",
    "--dry",
    "--undo",
  ]);
  const unknown = argv.find(
    (a, i) =>
      a.startsWith("--") && !known.has(a) && !["--sheet", "--traps"].includes(argv[i - 1] ?? ""),
  );
  if (unknown) return `${unknown} is not a flag of this command`;
  if (forceOffSwitch && !write) return "--force-off-switch goes only with --write";
  if (
    sample !== null &&
    (!/^\d+$/.test(sample) || !/^\d+$/.test(seed ?? "") || !sheet || sheet.startsWith("--"))
  )
    return "--sample needs a number, --seed a number and --sheet a file";
  if (traps !== null && (traps === "" || traps.startsWith("--"))) return "--traps needs a file";
  if (traps !== null && (write || sample !== null)) return "--traps runs alone";
  return {
    write,
    forceOffSwitch,
    sample:
      sample === null ? null : { n: Number(sample), seed: Number(seed), sheet: sheet as string },
    traps,
  };
}

/** The sheet: no verdict, no reason. A checker who did not build this marks each right or wrong. */
export function replaceSheet(
  pairs: { newer: FactRow; older: FactRow; closeOn: string | null }[],
): string {
  return [
    "# Replaced facts to check (old fact against new fact). Mark each: right or wrong.",
    "",
    ...pairs.flatMap((p, i) => [
      `## ${i + 1}`,
      `Old fact ${p.older.id} (paper: ${p.older.paper.title})`,
      `Old quote: ${p.older.quote}`,
      `The old fact is closed on: ${p.closeOn ?? "-"}`,
      `New fact ${p.newer.id} (paper: ${p.newer.paper.title})`,
      `New quote: ${p.newer.quote}`,
      "Your mark: ",
      "",
    ]),
  ].join("\n");
}

/** Every fact that names the fact it replaces, both in the list (for --sample without --write). */
export function pairsInBrain(
  facts: FactRow[],
): { newer: FactRow; older: FactRow; closeOn: string | null }[] {
  const byId = new Map(facts.map((f) => [f.id, f]));
  return facts.flatMap((f) => {
    const older = f.replaces ? byId.get(f.replaces) : undefined;
    return older ? [{ newer: f, older, closeOn: older.trueTo }] : [];
  });
}

const line = (counts: Record<string, number>) =>
  Object.entries(counts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, n]) => `${k} ${n}`)
    .join(", ") || "none";

export async function replaceCall(
  env: NodeJS.ProcessEnv,
  slug: string,
  flags: CallFlags,
  say: (l: string) => void,
  options: { provider?: (apiKey: string) => ModelProvider; config?: ReplaceConfig } = {},
): Promise<number> {
  const config = options.config ?? readReplaceConfig();
  if (flags.write && !config.replaceOnWrite && !flags.forceOffSwitch) {
    say(
      "replace_on_write is false in config/replace.yaml. Nothing was done. Use --force-off-switch only on a copy Brain.",
    );
    return 2;
  }
  const calls = flags.write || flags.traps !== null;
  const settings = readModelSettings(env);
  if (calls && settings.anthropicApiKey === null) {
    say(`${settings.missing} No call was made.`);
    return 2;
  }
  const trapPairs = flags.traps === null ? null : parseTraps(readFileSync(flags.traps, "utf8"));
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set (see .env.example). Nothing was done.");
    return 2;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const brain = await data.brainBySlug(slug);
    if (!brain) {
      say(`There is no Brain "${slug}".`);
      return 2;
    }
    if (!calls) {
      // --sample alone: no call, no write.
      const all = pairsInBrain(await data.replaceFacts(brain.id));
      return writeSheet(all, flags, say);
    }
    const card = readLoopCard(
      REPLACER,
      load(readFileSync(join(WORKERS, `${REPLACER}.yaml`), "utf8"), { schema: CORE_SCHEMA }),
    );
    // The task's budget is usd_cap: the money wrapper caps the run's calls at it, beside the pass's own count.
    const taskId = await data.startReplaceTask(brain.id, String(config.usdCap));
    const key = settings.anthropicApiKey as string;
    const model = createModel({
      data,
      provider: options.provider ? options.provider(key) : realProvider(key),
      cards: folderCards(WORKERS),
      clock: nodeClock,
      log: say,
    });
    const ask = replaceAsk(model, { id: taskId, brainId: brain.id }, card.instructions, config.job);
    try {
      if (trapPairs) {
        const t = await runTraps(trapPairs, ask, { overlapMin: config.overlapMin });
        await data.endTask(taskId, "done", null);
        say(`wrong replacement ${t.wrong} of ${t.of}`);
        // A trap run with a failed call proves nothing: it never passes the gate (review fix).
        if (t.failed > 0) {
          say(`failed calls ${t.failed} of ${t.of}: the trap run is not valid`);
          return 1;
        }
        return 0;
      }
      const facts = await data.replaceFacts(brain.id);
      const own = await data.replaceOwnKeys(brain.id);
      const run = await runPass({
        facts,
        own,
        passagesOf: (recordId) => data.replacePassages(brain.id, recordId),
        ask,
        limits: {
          maxCandidates: config.maxCandidates,
          maxCallsPerRun: config.maxCallsPerRun,
          overlapMin: config.overlapMin,
          usdCap: config.usdCap,
        },
      });
      const written = await data.writeReplaceMarks(brain.id, taskId, run.marks, run.counts);
      await data.endTask(taskId, "done", null);
      say(`task ${taskId}: ${run.calls} calls, $${run.spentUsd.toFixed(4)} spent`);
      say(`counts: ${line(run.counts)}`);
      say(
        `marks: ${run.marks.length} decided, ${written.applied} written; refused at writing: ${line(written.refused)}`,
      );
      const made = run.pairs.map((p: MadePair) => ({
        newer: p.newer,
        older: p.older,
        closeOn: p.mark.closeOn,
      }));
      return writeSheet(made, flags, say);
    } catch (cause) {
      await data.endTask(taskId, "failed", null).catch(() => null);
      throw cause;
    }
  } finally {
    await pool.end();
  }
}

function writeSheet(
  all: { newer: FactRow; older: FactRow; closeOn: string | null }[],
  flags: CallFlags,
  say: (l: string) => void,
): number {
  if (!flags.sample) return 0;
  const chosen = pick(all, flags.sample.n, flags.sample.seed);
  writeFileSync(flags.sample.sheet, replaceSheet(chosen));
  say(
    `sheet: ${chosen.length} of ${all.length} marks written to ${flags.sample.sheet} (no verdict on it)`,
  );
  return 0;
}
