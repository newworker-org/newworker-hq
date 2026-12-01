// pnpm engine:links <brain-slug> [--write]
//
// Task P9, Step A: finds the old-against-new links of a Brain from the papers' own words (no model, no money) and
// prints COUNTS. Without --write nothing is changed (a dry count). With --write each link is written as a draft
// `relation` claim, only where both records are seen alike (data/links-write.ts). Step B is not run here.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { findLinks } from "../links/find.js";
import { nodePool } from "../platform/node.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

export async function linksCommand(
  env: NodeJS.ProcessEnv,
  argv: string[],
  say: (l: string) => void,
): Promise<number> {
  const slug = argv[0];
  const write = argv.includes("--write");
  if (!slug || slug.startsWith("--") || argv.some((a) => a !== slug && a !== "--write")) {
    say("Use: pnpm engine:links <brain-slug> [--write]");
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
    const t0 = Date.now();
    const [records, replacePassages] = await Promise.all([
      data.scanRecords(brain.id),
      data.replaceWordPassages(brain.id, null),
    ]);
    const found = findLinks({
      records,
      replacePassages,
      own: new Set(await data.ownKeysOf(brain.id)),
    });
    say(
      `links: ${records.length} records, ${found.families} families with 2 or more, ${found.pairs} pairs; ` +
        `to link ${found.planned.length} (date ${found.planned.filter((p) => p.by === "date").length}, version ${found.planned.filter((p) => p.by === "version").length}, words ${found.planned.filter((p) => p.by === "words").length}); ` +
        `left as a gap ${found.gaps.length}; for Step B ${found.needsModel.length}; ${Date.now() - t0} ms`,
    );
    if (!write) return 0;
    const counts: Record<string, number> = {};
    for (const p of found.planned) {
      const r = await data.writeLink(brain.id, { ...p, worker: "links", version: 1, taskId: null });
      const k = r.written ? "written" : r.why;
      counts[k] = (counts[k] ?? 0) + 1;
    }
    say(
      `links written: ${
        Object.entries(counts)
          .map(([k, n]) => `${k} ${n}`)
          .join(", ") || "none"
      }`,
    );
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  linksCommand(process.env, process.argv.slice(2), (l) => console.log(l)).then(
    (s) => process.exit(s),
    (c: unknown) => {
      console.error(c instanceof Error ? c.message : String(c));
      process.exit(2);
    },
  );
}
