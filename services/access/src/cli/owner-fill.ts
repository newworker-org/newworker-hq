// pnpm owner:fill --brain <slug> [--again] [--hide-title --test-copy <db>]   (task O1)
//
// Finds whose paper each record is, by code, and writes it to record.meta.owner. Free: no model call. Without --again
// it takes only the records not done for their current file. --hide-title is the honesty run: the finder does not see
// the title or the first line of the first passage; it changes what is stored, so it needs a test copy.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { lineRefusal } from "../load/line-guard.js";
import { nodePool } from "../platform/node.js";
import { fillOwners } from "../work/owner-fill.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

export async function ownerFill(
  env: NodeJS.ProcessEnv,
  argv: string[],
  say: (line: string) => void,
): Promise<number> {
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    return i < 0 ? null : (argv[i + 1] ?? "");
  };
  const slug = flag("--brain");
  const hideTitle = argv.includes("--hide-title");
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!slug || !url) {
    say(
      "Use: pnpm owner:fill --brain <slug> [--again] [--hide-title --test-copy <db>] (ACCESS_DATABASE_URL must be set)",
    );
    return 2;
  }
  const pool = nodePool(url, say);
  try {
    if (hideTitle) {
      const no = await lineRefusal(flag("--test-copy"), pool);
      if (no) {
        say(no.replace("--line", "--hide-title"));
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
    await fillOwners({
      data,
      brainId: brain.id,
      again: argv.includes("--again") || hideTitle,
      hideTitle,
      say,
    });
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  ownerFill(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
