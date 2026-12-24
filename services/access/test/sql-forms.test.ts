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
  // Any other setting (hnsw.*, enable_*, timeouts): a statement that starts with "set" and is not "set local" lasts
  // for the whole connection. Only a statement's start counts (after a quote or a ";"), so "update … set x = …" passes.
  [
    /(?:^|[;"'`])\s*set\s+(?!local\b)(?!transaction\b)[a-z_][\w.]*\s*(?:=|\bto\b)/i,
    '"set …" of a setting without "local"',
  ],
  // At these levels a revoked share link keeps reading, and a writer can keep an old, lower level.
  [/\brepeatable\s+read\b/i, '"repeatable read"'],
  [/\bserializable\b/i, '"serializable"'],
  // A piece of work that was made read only is never made to write again.
  [/\bread\s+write\b/i, '"read write"'],
];

/** The copy's statement, word for word (data/copies.ts COPY_MOMENT). */
const COPY_MOMENT_TEXT = '"set transaction isolation level repeatable read, read only"';

/** A file's text with the one allowed exception taken out: only in data/copies.ts. */
function allowed(path: string, text: string): string {
  const copies = join(SRC, "data", "copies.ts");
  return path === copies ? text.split(COPY_MOMENT_TEXT).join('""') : text;
}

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
    "set hnsw.iterative_scan = 'strict_order'",
    "SET enable_seqscan TO off",
    "begin; set statement_timeout = '5s'",
    "select set_config('hnsw.iterative_scan', 'strict_order', false)",
    "select set_config('hq.brain', $1, false)",
    "select set_config('hq.share_token_sha256', $1,\n  false)",
    "begin isolation level repeatable read",
    "set transaction isolation level serializable",
    "set transaction read write",
  ])("the test sees: %s", (sql) => {
    expect(problems(sql)).not.toEqual([]);
  });

  it.each([
    "set local role hq_app",
    "SET LOCAL ROLE hq_share",
    "select set_config('hq.brain', $1, true)",
    "select set_config('hq.share_token_sha256', $1, true)",
    "set local hq.all_brains = 'on'",
    "set local hnsw.ef_search = 100",
    "select set_config('hnsw.iterative_scan', 'strict_order', true)",
    "update task\n   set wake_at = now() where id = $1",
    "insert into person (id) values ($1) on conflict (id) do update set name = excluded.name",
    "set transaction isolation level read committed",
  ])("the test lets through: %s", (sql) => {
    expect(problems(sql)).toEqual([]);
  });

  it("no source file of the access service uses another form", () => {
    const found = sourceFiles(SRC).flatMap((path) =>
      problems(allowed(path, readFileSync(path, "utf8"))).map((words) => `${path}: ${words}`),
    );
    expect(found).toEqual([]);
  });

  // The seal of a customer's rows is as good as the few lines that name the customer (0093). They stand in one file.
  it("a customer is named, and a writer, in data/customer/tx.ts alone", () => {
    const naming = /hq\.customer/;
    const found = sourceFiles(SRC).filter((path) => naming.test(readFileSync(path, "utf8")));
    expect(found).toEqual([join(SRC, "data", "customer", "tx.ts")]);
  });

  // The one exception (data.md, "Levels"): a copy's reading is one moment, read only, in data/copies.ts alone. It
  // writes nothing and runs as hq_app, never a share link's account, so neither reason for the rule applies.
  it("lets the copy's one read-only moment through in data/copies.ts, and nowhere else", () => {
    const copies = join(SRC, "data", "copies.ts");
    const text = readFileSync(copies, "utf8");
    expect(text.split(COPY_MOMENT_TEXT).length - 1).toBe(1);
    expect(problems(COPY_MOMENT_TEXT)).not.toEqual([]);
    expect(problems(allowed(copies, COPY_MOMENT_TEXT))).toEqual([]);
    expect(problems(allowed(join(SRC, "data", "index.ts"), COPY_MOMENT_TEXT))).not.toEqual([]);
    // Without "read only" it is not the exception.
    const writing = "set transaction isolation level repeatable read";
    expect(problems(allowed(copies, writing))).not.toEqual([]);
  });
});
