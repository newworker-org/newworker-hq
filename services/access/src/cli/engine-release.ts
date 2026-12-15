// pnpm engine:release --brain <slug> | --all [--dry | --apply]
//
// Line E14, the re-sort pass. Judges the facts that wait under the old Sorter rule again, by code only (no model call,
// no cost), and with --apply releases those the rule no longer holds: one file, one change set, one transaction, so a
// person can undo each file from Geçmiş. --dry is the default and writes nothing.
//
// It signs in as the access service's own login (ACCESS_DATABASE_URL). Numbers only, every line fixed words and counts:
// the deploy workflow prints it in a public log, so no name, slug, title or text is ever said. Brains are "brain 1, 2 ...".

import { existsSync } from "node:fs";
import { join } from "node:path";
import { isClosedLife } from "@hq/contracts";
import { openCards, type Plan, releaseFile, releasePlan } from "../data/release.js";
import { work, workAgain } from "../data/tx.js";
import { nodePool } from "../platform/node.js";
import { readSorterConfig } from "../work/sorter-config.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USE = "Use: pnpm engine:release --brain <slug> | --all [--dry | --apply]";

export type ReleaseArgs =
  | { ok: true; brain: string | null; apply: boolean }
  | { ok: false; why: string };

export function readReleaseArgs(args: string[]): ReleaseArgs {
  const at = args.indexOf("--brain");
  const all = args.includes("--all");
  const apply = args.includes("--apply");
  if (apply && args.includes("--dry"))
    return { ok: false, why: "Choose --dry or --apply, not both." };
  if (all === at >= 0)
    return { ok: false, why: "Name one Brain with --brain <slug>, or use --all." };
  const slug = at >= 0 ? args[at + 1] : null;
  if (at >= 0 && (!slug || slug.startsWith("--")))
    return { ok: false, why: "--brain needs a slug." };
  const known = new Set(["--brain", "--all", "--dry", "--apply", slug ?? ""]);
  const stray = args.find((a) => !known.has(a));
  if (stray !== undefined) return { ok: false, why: "Unknown argument." };
  return { ok: true, brain: slug ?? null, apply };
}

const counts = (c: Record<string, number>) => c;

function line(n: number, mode: string, plan: Plan, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    brain: n,
    mode,
    release: plan.releaseCount,
    hold: plan.holdCount,
    release_by_reason: counts(plan.releaseBy),
    hold_by_reason: counts(plan.holdBy),
    open_score_items: plan.openScore,
    files: plan.files.length,
    open_cards: plan.openCards,
    ...extra,
  });
}

export async function engineRelease(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
): Promise<number> {
  const read = readReleaseArgs(args);
  if (!read.ok) {
    say(`${read.why} ${USE}`);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  const config = readSorterConfig();
  const pool = nodePool(url, say);
  try {
    const brains = await work(pool, (tx) =>
      tx.query<{ id: string; slug: string; life: string }>(
        "select id::text, slug, life from brain order by created_at, id",
      ),
    );
    const chosen = brains.filter((b) =>
      read.brain === null ? !isClosedLife(b.life as never) : b.slug === read.brain,
    );
    if (chosen.length === 0) {
      say("There is no such Brain.");
      return 1;
    }
    let failed = 0;
    let n = 0;
    for (const b of chosen) {
      n += 1;
      const plan = await work(pool, (tx) => releasePlan(tx, b.id, config));
      if (!read.apply) {
        say(line(n, "dry", plan));
        continue;
      }
      const before = plan.openCards;
      let released = 0;
      let skipped = 0;
      let refused = 0;
      for (const file of plan.files) {
        try {
          const r = await workAgain(pool, (tx) =>
            releaseFile(tx, b.id, file.recordId, file.release, config),
          );
          released += r.released;
          skipped += r.skipped;
        } catch {
          refused += 1;
        }
      }
      failed += refused;
      const after = await work(pool, (tx) => openCards(tx, b.id));
      say(
        line(n, "apply", plan, {
          released,
          skipped,
          files_failed: refused,
          open_cards_before: before,
          open_cards_after: after,
        }),
      );
    }
    return failed > 0 ? 1 : 0;
  } finally {
    await pool.end();
  }
}

/** Every open Brain, for the deploy's workflow step: dry run or write. */
export const engineReleaseAll = (
  env: NodeJS.ProcessEnv,
  write: boolean,
  say: (line: string) => void,
): Promise<number> => engineRelease(env, ["--all", write ? "--apply" : "--dry"], say);

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineRelease(process.env, process.argv.slice(2), (l) => console.log(l)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
