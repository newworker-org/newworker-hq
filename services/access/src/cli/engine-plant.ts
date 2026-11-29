// pnpm engine:plant make  --from-brain <slug> --out <folder> [--seed <n>]
// pnpm engine:plant score --brain <slug> --key <exam folder or key.yaml> [--out <file>]
//
// Planted facts (task P1). "make" copies about 60 passages of a loaded Brain, hides one made-up
// "Örnek" fact in 50 of them and one trap in 10, and writes <out>/files (to be loaded) and
// <out>/exam/key.yaml (the key; the load refuses a folder named exam). "score" counts what the
// Reader and Checker did with the plants, in the Brain the files were loaded into. No model call.
// The copies hold real text, so the output folder may not be inside the repository.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { CORE_SCHEMA, dump, load } from "js-yaml";
import { createData } from "../data/index.js";
import { createPlantData } from "../data/plant.js";
import { readNeverLoad, realPath, underNeverLoad } from "../exam/folders.js";
import { FIXED_SEED } from "../exam/random.js";
import { keySchema } from "../plant/key.js";
import { MIN_CHARS, makePlants } from "../plant/make.js";
import { type Score, score } from "../plant/score.js";
import { nodePool } from "../platform/node.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USAGE = [
  "Use:",
  "  pnpm engine:plant make --from-brain <slug> --out <folder> [--seed <n>]",
  "  pnpm engine:plant score --brain <slug> --key <exam folder or key.yaml> [--out <file>]",
];
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const list = (counts: Record<string, number>) =>
  Object.entries(counts)
    .map(([k, n]) => `${k} ${n}`)
    .join(", ") || "none";

/** The lines to print for a score. */
export function lines(s: Score): string[] {
  return [
    `Facts planted: ${s.facts}. Caught under the right thing ${s.caughtRight}, under a wrong thing ${s.caughtWrong}.`,
    `Not caught: ${list(Object.fromEntries(Object.entries(s.factResults).filter(([k]) => !k.startsWith("caught"))))}.`,
    `Refused by a Reader test, by reason: ${list(s.refusedBy)}.`,
    `Traps planted: ${s.traps}. Checked in the caught form: ${s.trapsCaughtForm} (the aim is 0). All traps: ${list(s.trapResults)}.`,
    `Catch share (right thing, of ${s.facts}): ${pct(s.catchShare)}`,
    `Wrong-thing share (of all caught): ${s.wrongThingShare === null ? "none caught" : pct(s.wrongThingShare)}`,
    `Trap count (Checked in the caught form): ${s.trapsCaughtForm}`,
  ];
}

export async function enginePlant(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
): Promise<number> {
  const [command, ...tail] = args;
  const values = new Map<string, string>();
  for (let i = 0; i < tail.length; i += 2) {
    const k = tail[i] ?? "";
    const v = tail[i + 1];
    if (!["--from-brain", "--brain", "--seed", "--out", "--key"].includes(k) || v === undefined) {
      for (const l of USAGE) say(l);
      return 2;
    }
    values.set(k, v);
  }
  const brainSlug = command === "make" ? values.get("--from-brain") : values.get("--brain");
  const seed = values.has("--seed") ? Number(values.get("--seed")) : FIXED_SEED;
  const out = values.get("--out");
  const key = values.get("--key");
  if (
    !["make", "score"].includes(command ?? "") ||
    !brainSlug ||
    !Number.isInteger(seed) ||
    (command === "make" ? !out : !key)
  ) {
    for (const l of USAGE) say(l);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  if (command === "make" && out) {
    const place = realPath(out);
    if (place === REPO_ROOT || place.startsWith(REPO_ROOT + sep)) {
      say("The copies hold real text. Choose a folder outside the repository.");
      return 1;
    }
    if (underNeverLoad(join(place, "files"), readNeverLoad()) !== null) {
      say(
        "That folder is inside a never-load folder, so the planted files could not be loaded. Choose another.",
      );
      return 1;
    }
  }
  const keyFile = key?.endsWith(".yaml") ? key : key ? join(key, "key.yaml") : "";
  if (command === "score" && !existsSync(keyFile)) {
    say(`nothing at ${keyFile}`);
    return 1;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const found = await data.brainBySlug(brainSlug);
    if (!found) {
      say(`There is no Brain "${brainSlug}".`);
      return 1;
    }
    const plant = createPlantData(pool);
    if (command === "make" && out) {
      const made = makePlants(await plant.candidates(found.id, MIN_CHARS), seed);
      await mkdir(join(out, "files"), { recursive: true });
      await mkdir(join(out, "exam"), { recursive: true });
      for (const f of made.files) await writeFile(join(out, "files", f.name), f.text, "utf8");
      await writeFile(
        join(out, "exam", "key.yaml"),
        dump({ seed, plants: made.plants }, { lineWidth: -1, noRefs: true }),
        "utf8",
      );
      say(
        `Seed ${seed}. ${made.files.length} files in ${join(out, "files")}; the key is in ${join(out, "exam", "key.yaml")}.`,
      );
      return 0;
    }
    const plants = keySchema.parse(
      load(await readFile(keyFile, "utf8"), { schema: CORE_SCHEMA }),
    ).plants;
    const records = await plant.recordsOfFiles(
      found.id,
      plants.map((p) => p.file),
    );
    const ids = records.map((r) => r.id);
    const claims = await plant.claimsOf(found.id, ids);
    const steps = await plant.refusedSteps(found.id, ids);
    const recordOf = new Map(records.map((r) => [r.file, r.id]));
    const result = score(
      plants,
      (p) => claims.filter((c) => c.record_id === recordOf.get(p.file)),
      (p) => steps.filter((s) => s.record === `record:${recordOf.get(p.file)}`),
    );
    const missing = plants.filter((p) => !recordOf.has(p.file)).length;
    if (missing > 0)
      say(`${missing} planted files are not in this Brain (they count as never written).`);
    for (const l of lines(result)) say(l);
    const file = values.get("--out") ?? join(keyFile, "..", "score.json");
    await writeFile(file, `${JSON.stringify({ brain: brainSlug, ...result }, null, 2)}\n`, "utf8");
    say(`Written: ${file}`);
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  enginePlant(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
