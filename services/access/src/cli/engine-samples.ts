// pnpm engine:samples draw --brain <slug> --sets <set map file> --out <folder> [--seed <n>]
// pnpm engine:samples read --marks <folder>
//
// The samples for the other three numbers (task E6, spec section 7). "draw" picks, by code and from
// a fixed seed: 100 Checked facts over sets A, B and C by their share (at most 5 a source) plus 20
// Broken, 50 pairs of things, and 10 text pieces, and writes a sheet for each to fill in. "read"
// prints what the filled sheets say. No model call, so no key. Signs in as the access login.
//
// The set map is a file that task E7's load writes: see src/exam/sets.ts for its form.

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createExamData } from "../data/exam.js";
import { createSampleData } from "../data/exam-samples.js";
import { createData } from "../data/index.js";
import { FIXED_SEED } from "../exam/random.js";
import { drawSamples, readFacts, readPairs, readPieces } from "../exam/samples.js";
import { nodePool } from "../platform/node.js";
import { readSharedLocalParts } from "../work/match-config.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USAGE = [
  "Use:",
  "  pnpm engine:samples draw --brain <slug> --sets <set map file> --out <folder> [--seed <n>]",
  "  pnpm engine:samples read --marks <folder>",
];

export async function engineSamples(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
): Promise<number> {
  const [command, ...tail] = args;
  const values = new Map<string, string>();
  for (let i = 0; i < tail.length; i += 2) {
    const k = tail[i] ?? "";
    const v = tail[i + 1];
    if (!["--brain", "--sets", "--out", "--seed", "--marks"].includes(k) || v === undefined) {
      for (const l of USAGE) say(l);
      return 2;
    }
    values.set(k, v);
  }
  if (command === "read") {
    const marks = values.get("--marks");
    if (!marks) {
      for (const l of USAGE) say(l);
      return 2;
    }
    const facts = await readFacts(marks);
    const pairs = await readPairs(marks);
    const pieces = await readPieces(marks);
    say(
      facts
        ? `Facts: Checked ${facts.checked.marked} of ${facts.checked.items} marked, ${facts.checked.right} right. Broken ${facts.broken.marked} of ${facts.broken.items} marked, ${facts.broken.wrongly} wrongly killed. Both markers: ${facts.both.same} of ${facts.both.items} alike.`
        : "Facts: no sample in this folder.",
    );
    say(
      pairs
        ? `Pairs: ${pairs.marked} of ${pairs.pairs} marked, ${pairs.agree} agree with the engine, ${pairs.wrongMerges} wrong hard-key merge(s).`
        : "Pairs: no sample in this folder.",
    );
    say(
      pieces
        ? `Pieces: ${pieces.done} of ${pieces.pieces} done, ${pieces.caught} of ${pieces.listed} listed facts caught.`
        : "Pieces: no sample in this folder.",
    );
    return 0;
  }
  const brain = values.get("--brain");
  const sets = values.get("--sets");
  const out = values.get("--out");
  const seedText = values.get("--seed");
  const seed = seedText === undefined ? FIXED_SEED : Number(seedText);
  if (command !== "draw" || !brain || !sets || !out || !Number.isInteger(seed)) {
    for (const l of USAGE) say(l);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  if (!existsSync(sets)) {
    say(`nothing at ${sets}`);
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
    const done = await drawSamples(
      { exam: createExamData(pool), samples: createSampleData(pool) },
      {
        brainId: found.id,
        setMapText: await readFile(sets, "utf8"),
        seed,
        out,
        shared: readSharedLocalParts(),
      },
    );
    if (!done.ok) {
      say("The set map is not in the form:");
      for (const p of done.problems) say(`  ${p}`);
      return 1;
    }
    const s = done.summary;
    say(`Seed ${seed}. Files in ${out}`);
    say(
      `Facts: ${s.facts.checked} Checked, ${s.facts.broken} Broken. ${s.facts.outsideMap} Checked facts have no set in the map and are left out.`,
    );
    for (const [set, q] of Object.entries(s.facts.quotas))
      say(`  set ${set}: asked for ${q.asked}, drew ${q.got}`);
    say(
      `Pairs: ${s.pairs.merged} merged on a hard key, ${s.pairs.suggested} suggested, ${s.pairs.apart} kept apart.`,
    );
    say(`Pieces: ${s.pieces}.`);
    say(
      "Give the markers only the sheets: facts.marker-1.yaml, facts.marker-2.yaml, pairs.sheet.yaml, pieces.sheet.yaml. Never the manifests.",
    );
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineSamples(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
