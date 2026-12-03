// pnpm engine:links-a <brain-slug> [--sample N --seed S --sheet <file>] [--undo <task id>]
//
// Task R19a: the links the Reader's end dates wrote in a Brain, for the blind check. No model, no money. It prints
// COUNTS (facts with an end date, links, drafts holding an end date, counts by reason). With --sample it also writes a
// sheet of N links picked by the seed: the old fact, the new fact and both quotes, with NO verdict and no reason.
// --undo <task id> clears what that Checker run wrote (true_to and replaces, where they still hold the values it wrote).

import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LinkSample } from "../data/end-dates.js";
import { createData } from "../data/index.js";
import { nodePool } from "../platform/node.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

/** A small seeded shuffle, so the same seed picks the same links. */
export function pick<T>(items: T[], n: number, seed: number): T[] {
  let s = seed >>> 0 || 1;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const a = [...items];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a.slice(0, n);
}

/** The sheet: no verdict, no reason. A checker marks each link right or wrong on their own. */
export function sheetOf(links: LinkSample[]): string {
  return [
    "# Links to check (old fact against new fact). Mark each: right or wrong.",
    "",
    ...links.flatMap((l, i) => [
      `## ${i + 1}`,
      `Old fact ${l.oldId} (paper: ${l.oldTitle})`,
      `Old quote: ${l.oldQuote}`,
      `The old fact is closed on: ${l.trueTo}`,
      `New fact ${l.newId} (paper: ${l.newTitle})`,
      `New quote: ${l.newQuote}`,
      "Your mark: ",
      "",
    ]),
  ].join("\n");
}

export async function linksACommand(
  env: NodeJS.ProcessEnv,
  argv: string[],
  say: (l: string) => void,
): Promise<number> {
  const slug = argv[0];
  const val = (flag: string) => {
    const at = argv.indexOf(flag);
    return at < 0 ? null : (argv[at + 1] ?? "");
  };
  const sample = val("--sample");
  const seed = val("--seed");
  const sheet = val("--sheet");
  const undo = val("--undo");
  const known = new Set(["--sample", "--seed", "--sheet", "--undo"]);
  const bad =
    !slug ||
    slug.startsWith("--") ||
    argv.slice(1).some((a, i, all) => a.startsWith("--") && !known.has(a) && all[i - 1] !== a) ||
    (sample !== null && (!/^\d+$/.test(sample) || !/^\d+$/.test(seed ?? "") || !sheet));
  if (bad) {
    say(
      "Use: pnpm engine:links-a <brain-slug> [--sample N --seed S --sheet <file>] [--undo <task id>]",
    );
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
      const done = await data.undoEndDates(brain.id, undo);
      say(`undo: ${done.steps} steps read, ${done.cleared} facts cleared`);
      return 0;
    }
    const counts = await data.endCounts(brain.id);
    const links = await data.linksWritten(brain.id);
    const reasons = await data.endReasons(brain.id);
    say(
      `facts with an end date ${counts.withEnd}, links ${counts.links}, drafts holding an end date ${counts.draftWithEnd} (must be 0)`,
    );
    say(
      `by reason: ${
        Object.entries(reasons)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, n]) => `${k} ${n}`)
          .join(", ") || "none"
      }`,
    );
    if (sample !== null && sheet) {
      const chosen = pick(links, Number(sample), Number(seed));
      writeFileSync(sheet, sheetOf(chosen));
      say(
        `sheet: ${chosen.length} of ${links.length} links written to ${sheet} (no verdict on it)`,
      );
    }
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  linksACommand(process.env, process.argv.slice(2), (l) => console.log(l)).then(
    (s) => process.exit(s),
    (c: unknown) => {
      console.error(c instanceof Error ? c.message : String(c));
      process.exit(1);
    },
  );
}
