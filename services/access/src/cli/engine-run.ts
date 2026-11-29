// pnpm engine:run start <name> [--cap <dollars>]
//                                opens a run with its cap from config/runs.yaml, or a lower one
//                                with --cap (never higher than that line)
// pnpm engine:run stop           closes the open run: nothing more counts against it
// pnpm engine:run show [name]    the run's money: spent, held, cap, percent (the last run when no
//                                name is given)
//
// While a run is open, every model call counts against its cap, whichever worker, task or Brain
// makes it, and whichever command makes it (pnpm work:run, engine:read, engine:check,
// engine:exam run, engine:ask). At 80 percent the wrapper writes one step "flagged" and the
// command that made the call prints it; at 100 percent every further call is refused before
// anything is sent, with the reason "run cap reached", and the worker loop takes no more tasks of
// workers that call a model (src/data/runs.ts). Only one run is open at a time.
//
// It calls no model, so it needs no key. It signs in as the access service's own login
// (ACCESS_DATABASE_URL), never as the owner.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import { createData, type RunReport } from "../data/index.js";
import { MONTH_LOCK_WAIT_MS } from "../model/index.js";
import { attoToUsd, usdToAtto } from "../model/price.js";
import { nodePool } from "../platform/node.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const RUNS_FILE = join(REPO_ROOT, "config", "runs.yaml");

const USAGE = "Usage: pnpm engine:run start <name> [--cap <dollars>] | stop | show [name]";

const runsFile = z.strictObject({
  runs: z.record(z.string().regex(/^[a-z][a-z0-9-]{0,39}$/), z.number().positive().finite()),
});

/** The caps of config/runs.yaml, by name, as plain decimal text. */
export function readRunCaps(file: string = RUNS_FILE): Record<string, string> {
  const parsed = runsFile.safeParse(load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }));
  if (!parsed.success) {
    throw new Error(`config/runs.yaml is not valid:\n${z.prettifyError(parsed.error)}`);
  }
  return Object.fromEntries(Object.entries(parsed.data.runs).map(([k, v]) => [k, String(v)]));
}

/** Spent and held as a share of the cap, with one decimal, rounded down. */
export function percentOf(run: Pick<RunReport, "spentUsd" | "heldUsd" | "capUsd">): string {
  const total = usdToAtto(run.spentUsd, "up") + usdToAtto(run.heldUsd, "up");
  const cap = usdToAtto(run.capUsd, "down");
  if (cap === 0n) return "100";
  const tenths = (total * 1000n) / cap;
  return `${tenths / 10n}.${tenths % 10n}`;
}

/** The lines `show` prints. The E7b report takes the same numbers. */
export function runLines(run: RunReport): string[] {
  const total = attoToUsd(usdToAtto(run.spentUsd, "up") + usdToAtto(run.heldUsd, "up"));
  const state = run.open
    ? `open since ${run.openedAt.toISOString()}`
    : `closed (${run.openedAt.toISOString()} to ${run.closedAt?.toISOString() ?? "?"})`;
  return [
    `Run "${run.name}": ${state}.`,
    `  spent:   $${run.spentUsd}  (the cost of every model step written while it was open)`,
    `  held:    $${run.heldUsd}  (calls on their way, at their worst case)`,
    `  cap:     $${run.capUsd}`,
    `  percent: ${percentOf(run)}  ($${total} spent or held, of the cap)`,
    `  80 percent line: ${run.warned ? "written" : "not yet"}`,
    `  full: ${run.full ? "yes: its cap refused a call, and every call is refused until it is stopped" : "no"}`,
  ];
}

export async function engineRun(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  options: { runsFile?: string; lockWaitMs?: number } = {},
): Promise<number> {
  const capAt = args.indexOf("--cap");
  const wanted = capAt >= 0 ? args[capAt + 1] : undefined;
  const plain = capAt >= 0 ? args.filter((_, i) => i !== capAt && i !== capAt + 1) : args;
  const [verb, name] = plain;
  if ((capAt >= 0 && (verb !== "start" || wanted === undefined)) || plain.length > 2) {
    say(USAGE);
    return 2;
  }
  if (verb !== "start" && verb !== "stop" && verb !== "show") {
    say(USAGE);
    return 2;
  }
  let cap: string | undefined;
  if (verb === "start") {
    if (!name) {
      say(USAGE);
      return 2;
    }
    const caps = readRunCaps(options.runsFile);
    cap = caps[name];
    if (cap === undefined) {
      say(`config/runs.yaml has no cap for "${name}". Add a line under "runs:", like  ${name}: 20`);
      return 2;
    }
    if (wanted !== undefined) {
      // A window may take a lower line than its name's, never a higher one.
      if (!/^(0|[1-9][0-9]{0,5})(\.[0-9]{1,6})?$/.test(wanted) || Number(wanted) <= 0) {
        say("--cap must be a plain number of dollars above 0, like 4.85.");
        return 2;
      }
      if (usdToAtto(wanted, "up") > usdToAtto(cap, "down")) {
        say(
          `--cap $${wanted} is higher than the $${cap} line for "${name}" in config/runs.yaml. A run may take a lower cap, never a higher one. Nothing was opened.`,
        );
        return 2;
      }
      cap = wanted;
    }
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
    const lockWaitMs = options.lockWaitMs ?? MONTH_LOCK_WAIT_MS;
    if (verb === "show") {
      const run = await data.runReport(name);
      if (!run) {
        say(name ? `There was no run "${name}".` : "There was no run yet.");
        return 1;
      }
      for (const line of runLines(run)) say(line);
      return 0;
    }
    const change =
      verb === "start"
        ? await data.startRun({
            name: name as string,
            capUsd: cap as string,
            personId: null,
            lockWaitMs,
          })
        : await data.stopRun({ personId: null, lockWaitMs });
    if (change.kind === "refused") {
      say(`Nothing changed: ${change.why}.`);
      return 1;
    }
    say(
      change.kind === "opened"
        ? "The run is open."
        : "The run is closed. Nothing more counts against it.",
    );
    for (const line of runLines(change.run)) say(line);
    return 0;
  } finally {
    await pool.end();
  }
}

// Run as a script: pnpm engine:run
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineRun(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
