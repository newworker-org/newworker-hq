// The file-name rules of the migration runner. They need no database.
// The rules that need one (order, a file that ends its own transaction) are in scripts/check-db.ts.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { migrationFiles } from "./migrate.js";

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
