// pnpm exec tsx services/access/src/cli/engine-split.ts sort   --brain <slug> --questions <file> --out <file> [--go]
// pnpm exec tsx services/access/src/cli/engine-split.ts search --brain <slug> --questions <file> --sorts <file> --out <file> [--flags <file>]
// Task P11's measure (src/measure/split.ts). "sort" makes paid small-model calls inside an open run; "search" is free.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { createMeasureData } from "../data/measure.js";
import { splitSearch, splitSort } from "../measure/split.js";
import { httpMeaning } from "../model/meaning.js";
import { realProvider } from "../model/real.js";
import { nodeClock, nodePool } from "../platform/node.js";
import { readModelSettings } from "../settings.js";
import { createHandlers } from "../work/handlers.js";
import { readSearchConfig } from "../work/search-config.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

async function main(env: NodeJS.ProcessEnv, args: string[], say: (l: string) => void) {
  const go = args.includes("--go");
  const [command, ...tail] = args.filter((a) => a !== "--go");
  const v = new Map<string, string>();
  for (let i = 0; i < tail.length; i += 2) v.set(tail[i] ?? "", tail[i + 1] ?? "");
  const slug = v.get("--brain");
  const questions = v.get("--questions");
  const out = v.get("--out");
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!slug || !questions || !out || !url || !existsSync(questions)) {
    say(
      "Use: sort|search --brain <slug> --questions <file> --out <file> [--sorts <file>] [--flags <file>] [--go]; needs ACCESS_DATABASE_URL.",
    );
    return 2;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const parts = { data, measure: createMeasureData(pool) };
    if (command === "search") {
      const sorts = v.get("--sorts");
      const meaningUrl = env.HQ_MEANING_URL?.trim();
      if (!sorts || !meaningUrl) {
        say("search needs --sorts and HQ_MEANING_URL.");
        return 2;
      }
      return await splitSearch(
        parts,
        httpMeaning(meaningUrl),
        { slug, file: questions, sorts, out, flags: v.get("--flags") },
        say,
      );
    }
    if (command === "sort") {
      const settings = readModelSettings(env);
      if (go && settings.anthropicApiKey === null) {
        say(`${settings.missing} No call was made.`);
        return 2;
      }
      if (go && (await data.openRun()) === null) {
        say("No run is open. Open one first: pnpm engine:run start <name> --cap <dollars>.");
        return 1;
      }
      const loop = {
        data,
        provider: realProvider(settings.anthropicApiKey ?? ""),
        clock: nodeClock,
        log: say,
        handlers: createHandlers(data),
        meaning: null,
        search: readSearchConfig(),
      };
      return await splitSort(parts, loop, { slug, file: questions, out, go }, say);
    }
    say("Use sort or search.");
    return 2;
  } finally {
    await pool.end();
  }
}

const envFile = join(REPO_ROOT, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);
main(process.env, process.argv.slice(2), (l) => console.log(l)).then(
  (s) => process.exit(s),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  },
);
