// The job of the small paid try (.github/workflows/test-copy-orders.yml): it costs money, so it starts only when somebody
// asks for it, and its log is public. What it counts: services/access/test/db/orders-try.test.ts.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./config.js";

const file = readFileSync(join(REPO_ROOT, ".github", "workflows", "test-copy-orders.yml"), "utf8");
type Step = { run?: string; uses?: string; env?: Record<string, string> };
type Job = { if?: string; needs?: string; environment?: string; steps: Step[] };
const job = load(file) as { on: unknown; permissions: unknown; jobs: Record<string, Job> };
const branch = "claude/project-thread-1xk1os";
const START = ".github/try-page-with-orders.txt";

describe("the job of the small paid try", () => {
  it("starts only when one small file on our branch changes", () => {
    expect(job.on).toEqual({ push: { branches: [branch], paths: [START] } });
  });

  it("looks at the environment first, from a job that is not in it and sees no key", () => {
    const { place, orders } = job.jobs;
    expect(Object.keys(job.jobs)).toEqual(["place", "orders"]);
    expect(place?.environment).toBeUndefined();
    expect(JSON.stringify(place)).not.toContain("secrets.");
    expect(place?.if).toBe(`github.ref == 'refs/heads/${branch}'`);
    expect(orders).toMatchObject({ needs: "place", environment: "test" });
    expect(orders?.if).toBe("needs.place.outputs.ready == 'true'");
  });

  it("refuses a wrong account or database before it pays, and pays with two keys only", () => {
    const steps = job.jobs.orders?.steps.filter((s) => s.run?.includes("scripts/")) ?? [];
    expect(steps.map((s) => s.run)).toEqual([
      "pnpm exec tsx scripts/test-copy-keys.ts keys",
      "pnpm exec tsx scripts/orders-try.ts",
    ]);
    expect(Object.keys(steps[1]?.env ?? {})).toEqual([
      "TEST_DATABASE_URL",
      "TEST_ANTHROPIC_API_KEY",
    ]);
    expect(job.permissions).toEqual({ contents: "read", actions: "read" });
    for (const { uses } of Object.values(job.jobs).flatMap((j) => j.steps))
      if (uses) expect(uses).toMatch(/@[0-9a-f]{40}$/);
    expect(existsSync(join(REPO_ROOT, "scripts", "orders-try.ts"))).toBe(true);
  });
});
