// pnpm engine:index --brain <slug> --questions <file> [--level <1-4>] [--sections <B3,C1>] [--label <name>]
//                   [--ef 100,200,500,1000] [--depth 100,200,500] [--weights 1,0.5,0.25,0] [--no-exact]
//
// Task I1. Free: no model call, no key. Reads the meaning index at each ef_search and list length, and the exact list
// beside it, and writes the places of the right passage and the seconds to <questions>.index.<label>.yaml.
// Needs ACCESS_DATABASE_URL and HQ_MEANING_URL. See measure/index-read.ts.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { createMeasureData } from "../data/measure.js";
import { indexRead, indexSplit, settingsOf } from "../measure/index-read.js";
import { labelOf } from "../measure/ranks.js";
import { tagsOrStop } from "../measure/run.js";
import { httpMeaning } from "../model/meaning.js";
import { nodePool } from "../platform/node.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const FLAGS = [
  "--tags",
  "--flags-from",
  "--flags-out",
  "--brain",
  "--questions",
  "--level",
  "--sections",
  "--label",
  "--ef",
  "--depth",
  "--weights",
];
const USAGE =
  "Use: pnpm engine:index --brain <slug> --questions <file> [--level <1-4>] [--sections <B3,C1>] [--label <name>] [--ef 100,200,500,1000] [--depth 100,200,500] [--weights 1,0.5,0.25,0] [--no-exact] [--split --tags <file.tsv> [--flags-out <file>] [--flags-from <file>]]";

const numbers = (s: string | undefined, fallback: number[]) =>
  s === undefined ? fallback : s.split(",").map((x) => Number(x.trim()));

export async function engineIndex(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
): Promise<number> {
  const exact = !args.includes("--no-exact");
  const split = args.includes("--split");
  const tail = args.filter((a) => a !== "--no-exact" && a !== "--split");
  const v = new Map<string, string>();
  for (let i = 0; i < tail.length; i += 2) {
    const k = tail[i] ?? "";
    const x = tail[i + 1];
    if (!FLAGS.includes(k) || x === undefined) {
      say(USAGE);
      return 2;
    }
    v.set(k, x);
  }
  const brain = v.get("--brain");
  const questions = v.get("--questions");
  const efs = numbers(v.get("--ef"), [100, 200, 500, 1000]);
  const depths = numbers(v.get("--depth"), [100]);
  const weights = numbers(v.get("--weights"), [1]);
  const level = v.has("--level") ? Number(v.get("--level")) : undefined;
  if (
    !brain ||
    !questions ||
    [...efs, ...depths, ...weights].some((x) => !Number.isFinite(x) || x < 0) ||
    depths.some((d) => d < 1 || !Number.isInteger(d)) ||
    (level !== undefined && !(level >= 1 && level <= 4))
  ) {
    say(USAGE);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  const meaningUrl = env.HQ_MEANING_URL?.trim();
  if (!url || !meaningUrl) {
    say("ACCESS_DATABASE_URL and HQ_MEANING_URL must be set.");
    return 2;
  }
  if (!existsSync(questions)) {
    say(`nothing at ${questions}`);
    return 1;
  }
  try {
    labelOf(v.get("--label"));
  } catch (e) {
    say(e instanceof Error ? e.message : "bad label");
    return 2;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    if (split) {
      const tags = tagsOrStop(v.get("--tags"), say);
      if (tags === null || tags === "stop") {
        say("--split needs --tags <file.tsv>.");
        return 1;
      }
      return await indexSplit(
        { data, measure: createMeasureData(pool) },
        httpMeaning(meaningUrl),
        {
          slug: brain,
          file: questions,
          level,
          sections: v
            .get("--sections")
            ?.split(",")
            .map((x) => x.trim())
            .filter(Boolean),
          tags,
          settings: settingsOf(efs, depths, exact),
          weight: weights[0] ?? 1,
          flagsFrom: v.get("--flags-from"),
          flagsOut: v.get("--flags-out"),
        },
        say,
      );
    }
    return await indexRead(
      { data, measure: createMeasureData(pool) },
      httpMeaning(meaningUrl),
      {
        slug: brain,
        file: questions,
        level,
        sections: v
          .get("--sections")
          ?.split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        label: v.get("--label"),
        efs,
        depths,
        weights,
        exact,
      },
      say,
    );
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineIndex(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
