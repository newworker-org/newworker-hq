// The test copy names nothing of the live HQ, and the live HQ's files nothing of it. The two lie in accounts of their own,
// so this is the second lock: a line copied from one to the other stops here.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const read = (...path: string[]) => readFileSync(join(ROOT, ...path), "utf8");
/** Without comments: they may say what the live HQ does. */
const lines = (text: string, comment: RegExp) =>
  text
    .split("\n")
    .filter((l) => !comment.test(l))
    .join("\n");

const settings = (file: string) => lines(read("infra", "test", file), /^\s*\/\//);
const flows = readdirSync(join(ROOT, ".github", "workflows")).filter((f) =>
  f.startsWith("test-copy"),
);

describe("the test copy's files", () => {
  it.each([
    ["wrangler.jsonc", "hq-test"],
    ["wrangler.small.jsonc", "hq-test-small"],
  ])("%s names one Worker, %s, and no address of ours", (file, name) => {
    const text = settings(file);
    expect(JSON.parse(text.replaceAll(/,(\s*[}\]])/g, "$1")).name).toBe(name);
    expect([...new Set(text.match(/\bhq-[a-z-]+/g))]).toEqual([name]);
    expect(text).not.toMatch(/newworker\.site|routes|hyperdrive|r2_buckets|crons/);
  });

  it.each(flows)(
    "%s takes only secrets that start with TEST_, and runs only on our branch",
    (f) => {
      const flow = lines(read(".github", "workflows", f), /^\s*#/);
      const secrets = [...flow.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1] ?? "");
      expect(secrets.filter((s) => !s.startsWith("TEST_"))).toEqual([]);
      expect(flow.match(/\bhq-(?!test\b)[a-z-]+/g) ?? []).toEqual([]);
      expect(flow).toMatch(/branches: \[claude\/project-thread-1xk1os\]/);
      expect(flow).not.toMatch(/vars\.|environment: production|workflow_dispatch|pull_request/);
    },
  );

  it("and the live HQ's files name no TEST_ secret, no hq-test and no robot that may write", () => {
    const live = [
      ...["deploy.yml", "deploy-staging.yml"].map((f) => read(".github", "workflows", f)),
      read("scripts", "deploy.ts"),
      read("scripts", "lib", "deploy.ts"),
      ...["work", "record", "watch"].map((f) => read("infra", f, "wrangler.jsonc")),
      read("services", "access", "wrangler.jsonc"),
    ].join("\n");
    expect(live).not.toMatch(/TEST_[A-Z]+_|\bhq-test\b|HQ_SETUP_ROBOT/);
  });
});
