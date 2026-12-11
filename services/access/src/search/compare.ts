// The bake-off of the two engines: the pieces of "pnpm search:compare" that need no database.
// The gold sets hold real companies and never enter the repository (CLAUDE.md rule 6), so a
// questions file or an output file inside it is refused.

import { lstatSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import { keptKey } from "./address.js";
import type { Engine } from "./config-text.js";
import type { SearchResult } from "./types.js";

/** The real path of a file that may not exist yet: its folder's real path and its own name. */
function realPathOf(path: string): string {
  const full = resolve(path);
  // lstat, not exists: a dangling symlink exists as a link, and its target is where a write lands.
  let at = full;
  const tail: string[] = [];
  for (let hops = 0; hops < 40; hops++) {
    try {
      lstatSync(at);
    } catch {
      tail.unshift(basename(at));
      const up = dirname(at);
      if (up === at) break;
      at = up;
      continue;
    }
    try {
      return join(realpathSync.native(at), ...tail);
    } catch {
      // A dangling link: follow where it points, and look again from there.
      const target = resolve(dirname(at), readlinkSync(at));
      at = target;
    }
  }
  throw new Error(`the path ${path} could not be resolved`);
}

/** Throws when the path is inside the repository (or is the repository). */
export function assertOutsideRepo(path: string, repoRoot: string, what: string): void {
  const inside = relative(realpathSync.native(repoRoot), realPathOf(path));
  // Outside is a path that climbs out of the repository: ".." alone, "../x", or another drive.
  const outside = inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside);
  if (!outside) {
    throw new Error(
      `${what} must be outside the repository: the gold sets hold real companies and never enter it (${path}).`,
    );
  }
}

/** Writes the result file: never through a symlink, never over a file that is there. */
export function writeNewFile(path: string, text: string): void {
  try {
    if (lstatSync(path).isSymbolicLink()) {
      throw new Error(`The output file ${path} is a symbolic link: give a plain path.`);
    }
  } catch (cause) {
    if ((cause as { code?: string }).code !== "ENOENT") throw cause;
  }
  writeFileSync(path, text, { flag: "wx" });
}

const questionSet = z.array(
  z
    .object({
      company: z.string().min(1),
      queries: z.array(z.string().min(1)).min(1),
    })
    .strict(),
);
const file = z.union([questionSet, z.object({ companies: questionSet }).strict()]);

export type Question = { company: string; queries: string[] };

/** A YAML of { company, queries: [..] }, as a list or under "companies". */
export function parseQuestions(text: string): Question[] {
  const parsed = file.safeParse(load(text, { schema: CORE_SCHEMA }));
  if (!parsed.success) {
    throw new Error(`The questions file is not valid:\n${z.prettifyError(parsed.error)}`);
  }
  return Array.isArray(parsed.data) ? parsed.data : parsed.data.companies;
}

export type EngineRun =
  | { engine: Engine; ok: true; results: SearchResult[]; costUsd: string }
  | { engine: Engine; ok: false; reason: string };

const cell = (text: string) => text.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();

/** The compared forms of the addresses an engine gave. */
function keysOf(run: EngineRun): Set<string> {
  const keys = new Set<string>();
  if (!run.ok) return keys;
  for (const r of run.results) {
    const key = keptKey(r.url);
    if (key !== null) keys.add(key);
  }
  return keys;
}

/** How many addresses two engines share, by compared form, and how many each gave. */
export function overlap(a: EngineRun, b: EngineRun): { shared: number; a: number; b: number } {
  const ka = keysOf(a);
  const kb = keysOf(b);
  let shared = 0;
  for (const k of ka) if (kb.has(k)) shared++;
  return { shared, a: ka.size, b: kb.size };
}

/** One Markdown table for one query: rank, title, address, the engine it came from, in both or not. */
export function queryTable(company: string, query: string, runs: EngineRun[]): string {
  const keys = new Map<Engine, Set<string>>(runs.map((r) => [r.engine, keysOf(r)]));
  const lines = [
    `### ${cell(company)}: ${cell(query)}`,
    "",
    "| Engine | Rank | Title | Address | In both |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const run of runs) {
    if (!run.ok) {
      lines.push(`| ${run.engine} | - | no result: ${cell(run.reason)} | - | - |`);
      continue;
    }
    for (const r of run.results) {
      const key = keptKey(r.url);
      const both =
        runs.length > 1 && key !== null && runs.every((o) => keys.get(o.engine)?.has(key))
          ? "yes"
          : "no";
      lines.push(`| ${run.engine} | ${r.rank} | ${cell(r.title)} | ${cell(r.url)} | ${both} |`);
    }
  }
  const [first, second] = runs;
  lines.push("");
  if (first && second) {
    const o = overlap(first, second);
    lines.push(
      `Overlap: ${o.shared} addresses in both (${first.engine} gave ${o.a}, ${second.engine} gave ${o.b}).`,
    );
  } else if (first) {
    lines.push(`Only ${first.engine} ran: there is no overlap to count.`);
  }
  return lines.join("\n");
}
