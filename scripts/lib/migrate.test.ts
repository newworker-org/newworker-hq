// The file-name rules of the migration runner, and how it reads a file for changes to sealed
// tables. They need no database.
// The rules that need one (order, a file that ends its own transaction) are in scripts/check-db.ts.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrationFiles, unsaidSealedChanges } from "./migrate.js";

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
  const sealed = ["claim", "claim_tie", "record"];
  const says = "set local hq.all_brains = 'on';\n";

  it.each([
    ["update claim set short = 'x';", ["claim"]],
    ["UPDATE public.claim SET short = 'x';", ["claim"]],
    ["update only \"claim\" set short = 'x';", ["claim"]],
    ["delete from record where kind = 'web';", ["record"]],
    ["insert into claim_tie (from_id, to_id, kind) select 1, 2, 'x';", ["claim_tie"]],
    ["update claim set short = 'x'; delete from record;", ["claim", "record"]],
    ["-- set local hq.all_brains = 'on';\nupdate claim set short = 'x';", ["claim"]],
    ["/* set local hq.all_brains = 'on'; */ update claim set short = 'x';", ["claim"]],
  ])("names the table in: %s", (sql, tables) => {
    expect(unsaidSealedChanges(sql, sealed)).toEqual(tables);
  });

  it.each([
    `${says}update claim set short = 'x';`,
    "SET LOCAL hq.all_brains TO 'on';\nupdate claim set short = 'x';",
    "alter table claim add column note text;",
    "update claim_note set short = 'x';",
    "update section set name = 'x';",
    "-- update claim set short = 'x';\nselect 1;",
    "create index claim_short on claim (short);",
  ])("lets through: %s", (sql) => {
    expect(unsaidSealedChanges(sql, sealed)).toEqual([]);
  });

  it("every migration in the real folder that changes a sealed table says so", () => {
    const tables = ["claim", "claim_tie", "passage", "record", "section_summary", "thing"];
    for (const file of migrationFiles().slice(1)) {
      const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
      expect(unsaidSealedChanges(sql, tables), file).toEqual([]);
    }
  });
});
