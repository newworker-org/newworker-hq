import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { partsToRun } from "./ci-parts.js";
import { REPO_ROOT } from "./config.js";

const all = { "unit-ts": true, "unit-py": true, db: true, pictures: true };

describe("partsToRun", () => {
  it("runs everything when it is told no file", () => {
    expect(partsToRun([])).toEqual(all);
    expect(partsToRun(["", "  "])).toEqual(all);
  });

  it("skips the Python tests and the database step for a change to the HQ page only", () => {
    expect(partsToRun(["apps/hq/src/router.tsx", "design/README.md"])).toEqual({
      "unit-ts": true,
      "unit-py": false,
      db: false,
      pictures: false,
    });
  });

  it("runs the TypeScript part, where the bench's browser test lives, for a change to apps/hq/e2e only", () => {
    expect(partsToRun(["apps/hq/e2e/bench.ts"])).toEqual({
      "unit-ts": true,
      "unit-py": false,
      db: false,
      pictures: false,
    });
  });

  it("skips the TypeScript unit tests for a change to the record service only", () => {
    expect(partsToRun(["services/record/src/record/read.py"])).toEqual({
      "unit-ts": false,
      "unit-py": true,
      db: true,
      pictures: false,
    });
  });

  it("skips the Python tests for a change to the access service only", () => {
    expect(partsToRun(["services/access/src/routes/reports.ts"])).toEqual({
      "unit-ts": true,
      "unit-py": false,
      db: true,
      pictures: false,
    });
  });

  it("runs the Python tests when config, migrations, eval or the contracts change", () => {
    for (const f of [
      "config/fetch.yaml",
      "db/migrations/0028_x.sql",
      "eval/sets/a.yaml",
      "packages/contracts/src/x.ts",
    ]) {
      expect(partsToRun(["apps/hq/src/a.tsx", f])["unit-py"]).toBe(true);
    }
  });

  it("runs everything for a root file, a new folder, or the check itself", () => {
    for (const f of [
      "package.json",
      "pnpm-lock.yaml",
      ".github/workflows/ci.yml",
      "scripts/check.sh",
      "scripts/lib/ci-parts.ts",
    ]) {
      expect(partsToRun(["apps/hq/src/a.tsx", "services/record/a.py", f])).toEqual(all);
    }
    // A new folder runs every part but the frozen pictures, which read only what they list.
    expect(partsToRun(["newfolder/a.ts"])).toEqual({ ...all, pictures: false });
  });

  it("runs the frozen pictures only for the screen book, its walk, a root file or the check", () => {
    for (const f of [
      "design/screen-book/sitting-1/index.html",
      "design/screen-book/sitting-1/pictures/1536/a1-hq.webp",
      "scripts/screen-book.ts",
      "scripts/lib/pictures.ts",
      "apps/hq/package.json",
      "pnpm-lock.yaml",
      ".github/workflows/ci.yml",
      "scripts/lib/ci-parts.ts",
    ]) {
      expect(partsToRun(["services/record/a.py", f]).pictures).toBe(true);
    }
    for (const f of [
      "design/README.md",
      "design/screen-book-old/a.html",
      "apps/hq/src/a.tsx",
      "scripts/lib/pictures.test.ts",
      "docs/a.md",
    ]) {
      expect(partsToRun([f]).pictures).toBe(false);
    }
  });

  it("does not take a folder for one that only starts the same way", () => {
    expect(partsToRun(["apps-old/a.ts"])).toEqual({ ...all, pictures: false });
    expect(partsToRun(["services/recorder/a.ts"])["unit-ts"]).toBe(true);
  });

  it("answers as the workflow reads it, when run with plain Node", () => {
    const out = execFileSync(process.execPath, [join(REPO_ROOT, "scripts/lib/ci-parts.ts")], {
      input: "apps/hq/src/router.tsx\n",
      encoding: "utf8",
    });
    expect(out).toBe("unit-ts=true\nunit-py=false\ndb=false\npictures=false\n");
  });
});
