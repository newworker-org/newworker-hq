// The Brain and the role are named for one transaction only (docs/contracts/data.md, "For the
// developer"). A form that lasts for the whole connection would carry one request's Brain into
// the next request on a reused connection. This test reads every source file of the service and
// fails when such a form appears.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");

/** What may not appear, with the words to show when it does. */
const FORBIDDEN: readonly [RegExp, string][] = [
  [/(?<!\blocal\s+)\bset\s+(session\s+)?role\b/i, '"set role" without "local"'],
  [/\breset\s+role\b/i, '"reset role"'],
  [/\bset\s+session\b/i, '"set session"'],
  [/(?<!\blocal\s+)\bset\s+hq\./i, '"set hq.…" without "local"'],
  [/set_config\s*\([^;]*,\s*false\s*\)/i, "set_config(…, false)"],
  // At these levels a revoked share link keeps reading, and a writer can keep an old, lower level.
  [/\brepeatable\s+read\b/i, '"repeatable read"'],
  [/\bserializable\b/i, '"serializable"'],
];

function problems(text: string): string[] {
  return FORBIDDEN.filter(([pattern]) => pattern.test(text)).map(([, words]) => words);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|sql)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe("the Brain and the role are named for one transaction only", () => {
  it.each([
    "set role hq_app",
    "SET ROLE hq_share",
    "set session role hq_app",
    "reset role",
    "set session authorization hq_guest",
    "set hq.brain = '00000000-0000-0000-0000-00000000000a'",
    "select set_config('hq.brain', $1, false)",
    "select set_config('hq.share_token_sha256', $1,\n  false)",
    "begin isolation level repeatable read",
    "set transaction isolation level serializable",
  ])("the test sees: %s", (sql) => {
    expect(problems(sql)).not.toEqual([]);
  });

  it.each([
    "set local role hq_app",
    "SET LOCAL ROLE hq_share",
    "select set_config('hq.brain', $1, true)",
    "select set_config('hq.share_token_sha256', $1, true)",
    "set local hq.all_brains = 'on'",
  ])("the test lets through: %s", (sql) => {
    expect(problems(sql)).toEqual([]);
  });

  it("no source file of the access service uses another form", () => {
    const found = sourceFiles(SRC).flatMap((path) =>
      problems(readFileSync(path, "utf8")).map((words) => `${path}: ${words}`),
    );
    expect(found).toEqual([]);
  });
});
