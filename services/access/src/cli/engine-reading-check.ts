// pnpm engine:reading-check --brain <slug> [--files]
//
// The free check of how files were read and cut, from the stored passages alone (task C1). Counts
// by file format, and with --files one line per file. No model call, no key, nothing is written,
// and no passage text is printed. It is not a full measure: see measure/reading-check.ts.
// Signs in as the access service's own login.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { createReadingCheckData } from "../data/reading-check.js";
import {
  checkRecord,
  formatOf,
  type RecordCheck,
  totals,
  totalsLine,
} from "../measure/reading-check.js";
import { nodePool } from "../platform/node.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USAGE = "Use: pnpm engine:reading-check --brain <slug> [--files]";

export async function engineReadingCheck(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
): Promise<number> {
  const files = args.includes("--files");
  const rest = args.filter((a) => a !== "--files");
  const slug = rest[0] === "--brain" ? rest[1] : undefined;
  if (!slug || rest.length !== 2) {
    say(USAGE);
    return 2;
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
    const brain = await data.brainBySlug(slug);
    if (!brain) {
      say(`There is no Brain "${slug}".`);
      return 1;
    }
    const reading = createReadingCheckData(pool);
    const byFormat = new Map<string, RecordCheck[]>();
    const all: RecordCheck[] = [];
    for (const record of await reading.records(brain.id)) {
      const check = checkRecord(await reading.passagesOf(brain.id, record.id));
      const format = formatOf(record.mime);
      byFormat.set(format, [...(byFormat.get(format) ?? []), check]);
      all.push(check);
      if (files) {
        say(
          `  ${format} ${record.file ?? record.id}: ${check.passages} passages, gaps ${check.gap_chars} chars ` +
            `(biggest ${check.biggest_gaps[0]?.[0] ?? 0}), ligatures ${check.ligature_passages}, ` +
            `hyphens ${check.hyphen_break_passages}, soft ${check.soft_hyphen_passages}, ` +
            `repeated lines ${check.repeated_lines}`,
        );
      }
    }
    say(`Reading check of Brain ${brain.slug}, from stored passages only (not a full measure).`);
    say(totalsLine("All", totals(all)));
    for (const [format, list] of [...byFormat].sort())
      say(totalsLine(`Format ${format}`, totals(list)));
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineReadingCheck(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
