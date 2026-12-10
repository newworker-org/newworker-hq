// Writing the company to a folder, and counting a written key. The key must never land in the repo.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Key, Made, QuestionKind } from "./maker.js";
import { CASE_KINDS, REPO_ROOT } from "./shape.js";

// Walk up to the nearest folder that exists, so a link cannot hide the repo.
function realish(path: string): string {
  let here = resolve(path);
  const tail: string[] = [];
  while (!existsSync(here)) {
    tail.unshift(here.slice(dirname(here).length + 1));
    here = dirname(here);
  }
  return join(realpathSync(here), ...tail);
}

export function assertOutsideRepo(out: string, repoRoot = REPO_ROOT): void {
  const target = realish(out);
  const root = realish(repoRoot);
  const rel = relative(root, target);
  const outside = rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);
  if (!outside) {
    throw new Error(
      `--out ${out} is inside the repository. The answer key must stay outside it. Pick a folder like /tmp/maker-1.`,
    );
  }
}

export function writeMade(made: Made, out: string, repoRoot = REPO_ROOT): void {
  assertOutsideRepo(out, repoRoot);
  const filesDir = join(resolve(out), "files");
  if (existsSync(filesDir) && readdirSync(filesDir).length > 0) {
    throw new Error(`${filesDir} already has files. Pick a new --out folder.`);
  }
  if (existsSync(join(resolve(out), "key.json"))) {
    throw new Error(`${join(resolve(out), "key.json")} already exists. Pick a new --out folder.`);
  }
  mkdirSync(filesDir, { recursive: true });
  for (const f of made.files) writeFileSync(join(filesDir, f.path), f.content);
  writeFileSync(join(resolve(out), "key.json"), `${JSON.stringify(made.key, null, 2)}\n`);
}

export function readKey(path: string): Key {
  const key = JSON.parse(readFileSync(path, "utf8")) as Key;
  if (key.version !== 1 || !Array.isArray(key.cases) || !Array.isArray(key.questions)) {
    throw new Error(`${path} is not an answer key from this maker`);
  }
  return key;
}

const fileKind = (f: { kind: string; scan: boolean }): string => (f.scan ? "scan" : f.kind);

// Planted counts by case kind and by file kind, and the question mix.
export function countKey(key: Key): string {
  const byPath = new Map(key.files.map((f) => [f.path, f]));
  const kinds = ["md", "txt", "csv", "scan"];
  const out: string[] = [];
  out.push(`company: ${key.company.name} (shape ${key.shape}, seed ${key.seed})`);
  const fileTotals = kinds.map((k) => `${k} ${key.files.filter((f) => fileKind(f) === k).length}`);
  out.push(`files: ${key.files.length} (${fileTotals.join(", ")})`);
  const tr = key.files.filter((f) => f.lang === "tr").length;
  out.push(`languages: tr ${tr}, en ${key.files.length - tr}`);
  out.push("");
  out.push(`planted cases by kind (${key.cases.length} in all), and the files that hold them:`);
  out.push(
    `  ${"kind".padEnd(20)}${"cases".padStart(6)}  ${kinds.map((k) => k.padStart(5)).join("")}`,
  );
  for (const kind of CASE_KINDS) {
    const mine = key.cases.filter((c) => c.kind === kind);
    const perFile = kinds.map((k) => {
      const n = mine.reduce(
        (sum, c) =>
          sum +
          c.files.filter((p) => fileKind(byPath.get(p) ?? { kind: "?", scan: false }) === k).length,
        0,
      );
      return String(n).padStart(5);
    });
    out.push(`  ${kind.padEnd(20)}${String(mine.length).padStart(6)}  ${perFile.join("")}`);
  }
  out.push("");
  const qKinds: QuestionKind[] = ["lookup", "count", "across", "over_time", "refusal"];
  const mix = qKinds.map((k) => `${k} ${key.questions.filter((q) => q.kind === k).length}`);
  out.push(`questions: ${key.questions.length} (${mix.join(", ")})`);
  out.push(`truth rows: ${key.truth.rows.length}, deals: ${key.truth.deals.length}`);
  return out.join("\n");
}
