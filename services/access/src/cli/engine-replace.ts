// pnpm engine:replace <brain-slug> --dry
// pnpm engine:replace <brain-slug> --undo <task id>
// pnpm engine:replace <brain-slug> --write [--force-off-switch] [--sample N --seed S --sheet <file>]
// pnpm engine:replace <brain-slug> --sample N --seed S --sheet <file>
// pnpm engine:replace <brain-slug> --traps <file>
//
// Task R20b: step (c), the replaced-fact pass (switch replace_on_write, off). No model, no money.
// --dry reads the Brain's facts and runs the code part of the pass: the new-side refusals, then the candidate filters
// (direction "older", then "newer" for an older paper read after the newer one). It prints COUNTS only: facts seen,
// refusals by code, facts that would get a model call, pairs, and how many pool facts each filter dropped. No quote,
// no name, nothing written. --undo <task id> clears what that replace run wrote (true_to and replaces, where they still
// hold the values its note names). The call and the write (--write, --sample, --traps) are in ./replace-call.ts.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { createData } from "../data/index.js";
import { nodePool } from "../platform/node.js";
import { findCandidates, isHeld, newSideRefusal } from "../replace/candidates.js";
import type { FactRow, PassageText } from "../replace/types.js";
import { callFlags, replaceCall } from "./replace-call.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

/** The two numbers the dry run needs. Defaults when config/replace.yaml is not there yet (call). */
export type DryOpts = { maxCandidates: number; overlapMin: number };
export const DRY_DEFAULTS: DryOpts = { maxCandidates: 5, overlapMin: 0.3 };

/** max_candidates and overlap_min from config/replace.yaml when it exists and holds them, else the defaults. */
export function dryOpts(root = REPO_ROOT): DryOpts {
  const file = join(root, "config", "replace.yaml");
  if (!existsSync(file)) return DRY_DEFAULTS;
  const doc = (load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }) ?? {}) as Record<
    string,
    unknown
  >;
  const max = doc.max_candidates;
  const min = doc.overlap_min;
  return {
    maxCandidates:
      typeof max === "number" && Number.isInteger(max) && max > 0
        ? max
        : DRY_DEFAULTS.maxCandidates,
    overlapMin: typeof min === "number" && min >= 0 && min <= 1 ? min : DRY_DEFAULTS.overlapMin,
  };
}

export type DryCounts = {
  facts: number;
  held: number;
  refused: Record<string, number>;
  /** New-side facts with at least one older candidate: each would get one model call. */
  wouldCall: number;
  pairs: number;
  /** Arriving facts (the old side) with at least one newer fact that may replace them. */
  newerFacts: number;
  /** Pairs found only by the "newer" direction (not already a pair of the "older" one). */
  newerPairs: number;
  filters: Record<string, number>;
  newerFilters: Record<string, number>;
};

/**
 * The code part of the pass over facts in order-date order. Pure: the passages of a paper come from `passagesOf`.
 * Counts only; no quote leaves this function.
 */
export async function dryCounts(
  facts: FactRow[],
  own: ReadonlySet<string>,
  passagesOf: (recordId: string) => Promise<PassageText[]>,
  opts: DryOpts,
): Promise<DryCounts> {
  const out: DryCounts = {
    facts: facts.length,
    held: 0,
    refused: {},
    wouldCall: 0,
    pairs: 0,
    newerFacts: 0,
    newerPairs: 0,
    filters: {},
    newerFilters: {},
  };
  const add = (into: Record<string, number>, counts: Partial<Record<string, number>>) => {
    for (const [k, n] of Object.entries(counts)) into[k] = (into[k] ?? 0) + (n ?? 0);
  };
  const seen = new Set<string>();
  const cand = { max: opts.maxCandidates, overlapMin: opts.overlapMin };
  for (const f of facts) {
    if (isHeld(f)) out.held += 1;
    const why = newSideRefusal(f, await passagesOf(f.paper.recordId));
    if (why !== null) out.refused[why] = (out.refused[why] ?? 0) + 1;
    else {
      const older = findCandidates(f, facts, own, { ...cand, direction: "older" });
      add(out.filters, older.counts);
      if (older.candidates.length === 0)
        out.refused.no_candidate = (out.refused.no_candidate ?? 0) + 1;
      else {
        out.wouldCall += 1;
        out.pairs += older.candidates.length;
        for (const c of older.candidates) seen.add(`${c.id} ${f.id}`);
      }
    }
  }
  // The out-of-order case: each held fact as the OLD side of a fact already there.
  for (const f of facts) {
    if (!isHeld(f)) continue;
    const newer = findCandidates(f, facts, own, { ...cand, direction: "newer" });
    add(out.newerFilters, newer.counts);
    if (newer.candidates.length > 0) out.newerFacts += 1;
    for (const c of newer.candidates) if (!seen.has(`${f.id} ${c.id}`)) out.newerPairs += 1;
  }
  return out;
}

const line = (counts: Record<string, number>) =>
  Object.entries(counts)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, n]) => `${k} ${n}`)
    .join(", ") || "none";

const USE =
  "Use: pnpm engine:replace <brain-slug> --dry | --undo <task id> | --write [--force-off-switch] [--sample N --seed S --sheet <file>] | --sample N --seed S --sheet <file> | --traps <file>";

export async function replaceCommand(
  env: NodeJS.ProcessEnv,
  argv: string[],
  say: (l: string) => void,
  root = REPO_ROOT,
): Promise<number> {
  const slug = argv[0];
  const call = callFlags(argv);
  if (call !== null) {
    const alone = !argv.includes("--dry") && !argv.includes("--undo");
    if (typeof call === "string" || !slug || slug.startsWith("--") || !alone) {
      if (typeof call === "string") say(call);
      say(USE);
      return 2;
    }
    return replaceCall(env, slug, call, say);
  }
  const dry = argv.includes("--dry");
  const at = argv.indexOf("--undo");
  const undo = at < 0 ? null : (argv[at + 1] ?? "");
  const rest = argv
    .slice(1)
    .filter((a, i, all) => a !== "--dry" && a !== "--undo" && all[i - 1] !== "--undo");
  const bad =
    !slug ||
    slug.startsWith("--") ||
    rest.length > 0 ||
    dry === (undo !== null) ||
    (undo !== null && !/^[0-9a-f-]{36}$/.test(undo));
  if (bad) {
    say(USE);
    return 2;
  }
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
    if (undo !== null) {
      const done = await data.undoReplace(brain.id, undo);
      say(`undo: ${done.steps} steps read, ${done.cleared} facts cleared`);
      return 0;
    }
    const opts = dryOpts(root);
    const facts = await data.replaceFacts(brain.id);
    const own = await data.replaceOwnKeys(brain.id);
    const cache = new Map<string, Promise<PassageText[]>>();
    const passagesOf = (recordId: string) => {
      let p = cache.get(recordId);
      if (!p) {
        p = data.replacePassages(brain.id, recordId);
        cache.set(recordId, p);
      }
      return p;
    };
    const c = await dryCounts(facts, own, passagesOf, opts);
    say(
      `dry run, nothing written, no model (max_candidates ${opts.maxCandidates}, overlap_min ${opts.overlapMin})`,
    );
    say(`facts seen ${c.facts}, held ${c.held}`);
    say(`refused (new side): ${line(c.refused)}`);
    say(`would call ${c.wouldCall}, pairs ${c.pairs}`);
    say(`dropped by filter (older): ${line(c.filters)}`);
    say(`out of order: facts with a newer one ${c.newerFacts}, new pairs ${c.newerPairs}`);
    say(`dropped by filter (newer): ${line(c.newerFilters)}`);
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  replaceCommand(process.env, process.argv.slice(2), (l) => console.log(l)).then(
    (s) => process.exit(s),
    (c: unknown) => {
      console.error(c instanceof Error ? c.message : String(c));
      process.exit(1);
    },
  );
}
