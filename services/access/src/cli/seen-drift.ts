// pnpm db:seen-drift [--brain <slug>]
//
// The drift check of migration 0012: in every Brain (or the one named), the stored rows that say who may see a
// record's passages (record_seen) must equal the rule worked out again from the facts and things, record by record
// and passage by passage. Prints counts only, never text. Exit 0 when nothing differs, 1 when something does
// (the deploy stops), 2 when it cannot run. Signs in as hq_access (ACCESS_DATABASE_URL), like the service.
// Run it after every migration and every restore (README, docs/deploy.md).

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { nodePool } from "../platform/node.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

export async function seenDriftCommand(
  env: NodeJS.ProcessEnv,
  argv: string[],
  say: (line: string) => void,
): Promise<number> {
  const slug = argv[0] === "--brain" ? argv[1] : undefined;
  const fits = argv.length === 0 || (argv.length === 2 && slug && !slug.startsWith("--"));
  if (!fits) {
    say("Use: pnpm db:seen-drift [--brain <slug>]");
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set (see .env.example). Nothing was checked.");
    return 2;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const all = await data.brainsForDrift();
    const brains = slug ? all.filter((b) => b.slug === slug) : all;
    if (slug && brains.length === 0) {
      say(`There is no Brain "${slug}".`);
      return 2;
    }
    let bad = 0;
    for (const b of brains) {
      const d = await data.seenDrift(b.id);
      const off = d.rowsDiffer + d.passagesDiffer;
      say(
        `${off === 0 ? "ok  " : "DRIFT"} ${b.slug}: ${d.records} records, ${d.passages} passages; ` +
          `rows that differ ${d.rowsDiffer}; ${d.askers} askers, passages that differ ${d.passagesDiffer}`,
      );
      for (const x of d.differ) {
        say(
          `      level ${x.level}, areas [${x.areas.join(",")}]: rule ${x.before}, stored ${x.stored}`,
        );
      }
      if (off > 0) bad += 1;
    }
    say(
      bad === 0
        ? `seen-drift: ${brains.length} Brains, no drift`
        : `seen-drift: ${bad} of ${brains.length} Brains drifted. Nothing was changed. The owner's repair is in docs/contracts/data.md ("Who may see a passage").`,
    );
    return bad === 0 ? 0 : 1;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  seenDriftCommand(process.env, process.argv.slice(2), (l) => console.log(l)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(2);
    },
  );
}
