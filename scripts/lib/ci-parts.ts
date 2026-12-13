// Which parts of the check a pull request must run, from the files it changes.
// .github/workflows/ci.yml runs this on every pull request: node scripts/lib/ci-parts.ts < files
// (one path a line). It prints "unit-ts=true" and the like, for $GITHUB_OUTPUT. On main every
// part always runs, and the workflow does not ask this file.
//
// The rule leans to running: a part is skipped only when every changed file sits in a folder
// that part cannot read. A new folder, a root file or the check itself runs everything.
// The lint, types and build part is quick and always runs, so it is not listed here.
//
// No imports, and only TypeScript that Node can strip: the workflow runs it with plain Node,
// before any install.

export const PARTS = ["unit-ts", "unit-py", "db", "pictures"] as const;
export type Part = (typeof PARTS)[number];

// The screen book's frozen pictures (job "pictures") work the other way round: they run only when
// a file they read changes. These are the files and folders they read, besides a root file
// (package.json, pnpm-lock.yaml, .nvmrc: the browser, sharp and Node) and the check itself.
const PICTURES_READ = [
  "design/screen-book/",
  "scripts/screen-book.ts",
  "scripts/lib/pictures.ts",
  "apps/hq/package.json", // the Archivo files come from its @fontsource/archivo
];

// Folders each part cannot read, found by searching what its tests open (10 Dec 2026). Before
// a folder joins a list, check that no test of that part reads a file in it.
const OUT_OF_REACH: Record<Exclude<Part, "pictures">, string[]> = {
  // The TypeScript part also runs the bench's browser test (apps/hq/e2e/, scripts/check.sh step
  // 5), so a change there runs it. The TypeScript tests read services/record/ only through what the record service writes
  // into the database, or not at all. infra/record/ is read by scripts/lib/*.test.ts: not here.
  "unit-ts": ["services/record/"],
  // The record service's Python tests read their own folder, config/, db/, eval/ and
  // packages/contracts. Everything else is out of reach.
  "unit-py": [
    "apps/",
    "services/access/",
    "design/",
    "docs/",
    "reports/",
    "workers/",
    "infra/meaning/",
  ],
  // The database step reads migrations, config, docs, eval and worker cards. Only the HQ page
  // and the look are out of its reach.
  db: ["apps/", "design/"],
};

// These always run everything: the check itself and this file.
const RUNS_ALL = [".github/workflows/ci.yml", "scripts/check.sh", "scripts/lib/ci-parts.ts"];

export function partsToRun(files: string[]): Record<Part, boolean> {
  const changed = files.map((f) => f.trim()).filter((f) => f !== "");
  const result = {} as Record<Part, boolean>;
  for (const part of PARTS) {
    if (part === "pictures") {
      result[part] =
        changed.length === 0 ||
        changed.some(
          (f) =>
            RUNS_ALL.includes(f) ||
            !f.includes("/") ||
            PICTURES_READ.some((p) => (p.endsWith("/") ? f.startsWith(p) : f === p)),
        );
      continue;
    }
    result[part] =
      changed.length === 0 ||
      changed.some(
        (f) => RUNS_ALL.includes(f) || !OUT_OF_REACH[part].some((folder) => f.startsWith(folder)),
      );
  }
  return result;
}

// Run as a command: the changed files on standard input, the answer on standard output.
if (process.argv[1]?.endsWith("ci-parts.ts")) {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const files = Buffer.concat(chunks).toString("utf8").split("\n");
  const parts = partsToRun(files);
  for (const part of PARTS) console.log(`${part}=${parts[part]}`);
}
