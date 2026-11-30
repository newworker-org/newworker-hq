// pnpm file:title-facts <brain-slug> --test-brain <brain-slug> [--section <code>]
//
// For the test Brain only (the slug must be given twice, so a customer's Brain is never done by a slip): gives each passages-only record (pnpm file:keep --passages-only) ONE fact, its title
// line quoted word for word from its first passage, so that the rule for who sees a passage shows it. Made by
// code. No model call, no money. Run again at any time: a record that has a fact gets no second one.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { loadTitleFacts } from "../load/title-facts.js";
import { nodePool } from "../platform/node.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

export async function titleFacts(
  env: NodeJS.ProcessEnv,
  argv: string[],
  say: (line: string) => void,
): Promise<number> {
  const slug = argv[0];
  const at = argv.indexOf("--section");
  const section = at >= 0 ? argv[at + 1] : undefined;
  const url = env.ACCESS_DATABASE_URL?.trim();
  const tb = argv.indexOf("--test-brain");
  if (!slug || slug.startsWith("--") || (at >= 0 && !section) || tb < 0 || !argv[tb + 1]) {
    say("Use: pnpm file:title-facts <brain-slug> --test-brain <brain-slug> [--section <code>]");
    return 2;
  }
  if (argv[tb + 1] !== slug) {
    say(`--test-brain must name the same Brain as the first word ("${slug}"). Nothing was done.`);
    return 2;
  }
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
    const done = await loadTitleFacts({ data, brainId: brain.id, section, say });
    say(
      `${done.written} title facts written in area ${done.section}; ${done.noTitle} records had no title line and got none.`,
    );
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  titleFacts(process.env, process.argv.slice(2), (l) => console.log(l)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
