// The file-name rules of the migration runner, and how it reads a file for changes to sealed
// tables. They need no database.
// The rules that need one (order, a file that ends its own transaction) are in scripts/check-db.ts.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrationFiles, sqlParts, unsaidSealedChanges } from "./migrate.js";

const root = mkdtempSync(join(tmpdir(), "hq-migrate-test-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function folder(name: string, files: string[]): string {
  const dir = join(root, name);
  mkdirSync(dir);
  for (const file of files) writeFileSync(join(dir, file), "select 1;\n");
  return dir;
}

describe("migrationFiles", () => {
  it("lists the real folder, in order", () => {
    const files = migrationFiles();
    expect(files[0]).toBe("0001_core.sql");
    expect(files).toEqual([...files].sort());
  });

  it("takes good names in order and leaves other kinds of file alone", () => {
    const dir = folder("good", ["0002_more.sql", "0001_core.sql", "README.md", "notes.txt"]);
    expect(migrationFiles(dir)).toEqual(["0001_core.sql", "0002_more.sql"]);
  });

  it.each([
    "2_short_number.sql",
    "0002-dashes.sql",
    "0002_Capital.sql",
    "0002_upper.SQL",
    "0002.sql",
    "notes.sql",
    "0002_copy (1).sql",
  ])("refuses the name %s", (name) => {
    const dir = folder(`bad-${name}`, ["0001_core.sql", name]);
    expect(() => migrationFiles(dir)).toThrow(`${name} is not a migration name`);
  });

  it("refuses two files with the same number", () => {
    const dir = folder("twins", ["0001_core.sql", "0002_one.sql", "0002_two.sql"]);
    expect(() => migrationFiles(dir)).toThrow("0002_one.sql and 0002_two.sql have the same number");
  });
});

describe("unsaidSealedChanges", () => {
  const sealed = ["record", "passage", "thing", "claim", "claim_tie", "section_summary"];
  const line = "set local hq.all_brains = 'on';\n";

  it.each([
    ["a plain update", "update claim set body = body;", ["claim"]],
    ["capitals and a schema", "UPDATE public.claim SET short = 'x';", ["claim"]],
    ["quoted names", 'update "public"."claim" set body = body;', ["claim"]],
    ["a space before the dot", "update public . claim set body = body;", ["claim"]],
    ["only", "update only \"claim\" set short = 'x';", ["claim"]],
    ["a delete", "delete from record where kind = 'web';", ["record"]],
    ["two tables", "update claim set short = 'x'; delete from record;", ["record", "claim"]],
    [
      "reading only",
      "insert into audit (action, object) select 'x', id::text from claim;",
      ["claim"],
    ],
    ["a table made from one", "create table ornek as select * from claim;", ["claim"]],
    [
      "another table changed from one",
      "update task set handover = c.body from claim c where c.task_id = task.id;",
      ["claim"],
    ],
    [
      "a delete inside with",
      "with gone as (delete from claim_tie returning 1) select 1;",
      ["claim_tie"],
    ],
    ["truncate", "truncate claim_tie;", ["claim_tie"]],
    [
      "a changed column",
      "alter table claim alter column short type text using upper(short);",
      ["claim"],
    ],
    ["a new check", "alter table claim add constraint c check (body <> '');", ["claim"]],
    ["a new index", "create index on claim (lower(body));", ["claim"]],
    ["inside a body", "do $$ begin update claim set body = body; end $$;", ["claim"]],
    [
      "inside quoted text",
      "do $$ begin execute 'upd' || 'ate claim set body = body'; end $$;",
      ["claim"],
    ],
    ["the line after the update", `update claim set body = body;\n${line}`, ["claim"]],
    ["the line in a comment", `-- ${line}update claim set short = 'x';`, ["claim"]],
    ["the line in a block comment", `/* ${line} */ update claim set short = 'x';`, ["claim"]],
    [
      "the line inside quoted text",
      `select 'x'; select '${line.replaceAll("'", "''")}'; update claim set body = body;`,
      ["claim"],
    ],
    [
      "the line inside a body",
      `do $$ begin ${line} end $$; update claim set body = body;`,
      ["claim"],
    ],
    [
      "the line switched off again",
      `${line}set local hq.all_brains = '';\nupdate claim set body = body;`,
      ["claim"],
    ],
    ["the line put back", `${line}reset hq.all_brains;\nupdate claim set body = body;`, ["claim"]],
    [
      "the line undone by set_config",
      `${line}select set_config('hq.all_brains', '', true);\nupdate claim set body = body;`,
      ["claim"],
    ],
    ["not local", "set hq.all_brains = 'on';\nupdate claim set body = body;", ["claim"]],
    [
      "the value in capitals, which the database does not take for on",
      "SET LOCAL hq.all_brains = 'ON';\nupdate claim set body = body;",
      ["claim"],
    ],
    [
      "by set_config",
      "select set_config('hq.all_brains','on',true);\nupdate claim set body = body;",
      ["claim"],
    ],
    ["two dashes inside quoted text", "select '--'; update claim set body = body;", ["claim"]],
    [
      "a comment mark inside quoted text",
      "select '/*'; update claim set body = body; select '*/';",
      ["claim"],
    ],
  ])("asks for the line: %s", (_name, sql, tables) => {
    expect(unsaidSealedChanges(sql, sealed)).toEqual(tables);
  });

  it.each([
    ["the line first", `${line}update claim set short = 'x';`],
    ["the line after comments", `-- why\n/* and\n more */\n${line}update claim set short = 'x';`],
    [
      "the line in capitals, with to",
      "SET LOCAL hq.all_brains TO 'on';\nupdate claim set short = 'x';",
    ],
    [
      "the setting used inside a body",
      `${line}create function f() returns void language plpgsql as $$ begin perform set_config('hq.all_brains', 'on', true); update claim set short = short; end $$;`,
    ],
    ["another table with a longer name", "update claim_note set short = 'x';"],
    ["a table that is not sealed", "update section set name = 'x';"],
    ["a sealed name only in a comment", "-- update claim set short = 'x';\nselect 1; /* claim */"],
    ["a column with a longer name", "alter table task add column claim_id uuid;"],
  ])("lets through: %s", (_name, sql) => {
    expect(unsaidSealedChanges(sql, sealed)).toEqual([]);
  });

  it("every migration in the real folder that names a sealed table starts with the line", () => {
    for (const file of migrationFiles().slice(1)) {
      const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
      expect(unsaidSealedChanges(sql, sealed), file).toEqual([]);
    }
  });
});

describe("sqlParts", () => {
  it("keeps quoted text and bodies whole, and drops comments", () => {
    const parts = sqlParts(
      "select 'a;--b', $x$ c; -- d $x$ -- e\n; /* f /* g */ h */ select E'i\\'j';",
    );
    expect(parts.map((p) => `${p.kind}:${p.text}`)).toEqual([
      "code:select ",
      "string:'a;--b'",
      "code:, ",
      "body:$x$ c; -- d $x$",
      "code:  \n;   select E",
      "string:'i\\'j'",
      "code:;",
    ]);
  });
});
