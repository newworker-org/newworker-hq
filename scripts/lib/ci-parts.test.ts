import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { partsToRun } from "./ci-parts.js";
import { REPO_ROOT } from "./config.js";

const all = { "unit-ts": true, "unit-py": true, db: true };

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
    });
  });

  it("runs the TypeScript part, where the bench's browser test lives, for a change to apps/hq/e2e only", () => {
    expect(partsToRun(["apps/hq/e2e/bench.ts"])).toEqual({
      "unit-ts": true,
      "unit-py": false,
      db: false,
    });
  });

  it("skips the TypeScript unit tests for a change to the record service only", () => {
    expect(partsToRun(["services/record/src/record/read.py"])).toEqual({
      "unit-ts": false,
      "unit-py": true,
      db: true,
    });
  });

  it("skips the Python tests for a change to the access service only", () => {
    expect(partsToRun(["services/access/src/routes/reports.ts"])).toEqual({
      "unit-ts": true,
      "unit-py": false,
      db: true,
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
      "newfolder/a.ts",
      ".github/workflows/ci.yml",
      "scripts/check.sh",
      "scripts/lib/ci-parts.ts",
    ]) {
      expect(partsToRun(["apps/hq/src/a.tsx", "services/record/a.py", f])).toEqual(all);
    }
  });

  it("does not take a folder for one that only starts the same way", () => {
    expect(partsToRun(["apps-old/a.ts"])).toEqual(all);
    expect(partsToRun(["services/recorder/a.ts"])["unit-ts"]).toBe(true);
  });

  it("answers as the workflow reads it, when run with plain Node", () => {
    const out = execFileSync(process.execPath, [join(REPO_ROOT, "scripts/lib/ci-parts.ts")], {
      input: "apps/hq/src/router.tsx\n",
      encoding: "utf8",
    });
    expect(out).toBe("unit-ts=true\nunit-py=false\ndb=false\n");
  });
});
