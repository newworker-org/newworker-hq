// pnpm engine:results --brain <slug> --marks <folder> --out <file.html>
//
// One plain page in Turkish: the four numbers with their aims, the numbers beside them, and the
// cost and time (task E6, spec sections 7 and 8). Every number is read from the database or from
// the mark files in <folder> (see src/exam/samples.ts). A number whose marks are not in says
// "henüz işaretlenmedi". No model call, so no key. Signs in as the access service's own login.

import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createExamData } from "../data/exam.js";
import { createSampleData, MixedExamRun } from "../data/exam-samples.js";
import { createData } from "../data/index.js";
import { readAims } from "../exam/aims.js";
import { gather, renderPage } from "../exam/results.js";
import { nodePool } from "../platform/node.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USAGE = "Use: pnpm engine:results --brain <slug> --marks <folder> --out <file.html>";

export async function engineResults(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  now: () => Date = () => new Date(),
): Promise<number> {
  const values = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i] ?? "";
    const v = args[i + 1];
    if (!["--brain", "--marks", "--out"].includes(k) || v === undefined) {
      say(USAGE);
      return 2;
    }
    values.set(k, v);
  }
  const brain = values.get("--brain");
  const marks = values.get("--marks");
  const out = values.get("--out");
  if (!brain || !marks || !out) {
    say(USAGE);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  if (!existsSync(marks)) {
    say(`nothing at ${marks}`);
    return 1;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const found = await data.brainBySlug(brain);
    if (!found) {
      say(`There is no Brain "${brain}".`);
      return 1;
    }
    let results: Awaited<ReturnType<typeof gather>>;
    try {
      results = await gather(
        { exam: createExamData(pool), samples: createSampleData(pool) },
        { brainId: found.id, slug: found.slug, marks, aims: readAims() },
      );
    } catch (cause) {
      if (!(cause instanceof MixedExamRun)) throw cause;
      say(
        `Run ${cause.runId} has marks for more than one exam (${cause.exams.join(", ")}). The page does not mix exams, so it was not written.`,
      );
      return 1;
    }
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, renderPage(results, now()));
    say(`Page written: ${out}`);
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineResults(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
