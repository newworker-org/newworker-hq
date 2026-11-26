// The drift test: the database and the schemas in src/ must say the same thing.
// It needs a migrated database in DATABASE_URL. "pnpm check" gives it a fresh one.
// On its own: pnpm with-db pnpm --filter @hq/contracts test:drift

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CHECKED_VALUES, tables } from "../src/index.js";

/** The migration runner's own table. It is not part of the contract. */
const NOT_CONTRACT = ["schema_migrations"];

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("The drift test needs DATABASE_URL. Run it through: pnpm check");
}

type Column = { table_name: string; column_name: string; is_nullable: "YES" | "NO" };
type Check = { table_name: string; def: string };

const client = new pg.Client({ connectionString: url });
let columns: Column[] = [];
let checks: Check[] = [];

beforeAll(async () => {
  await client.connect();
  columns = (
    await client.query<Column>(
      `select table_name, column_name, is_nullable
         from information_schema.columns
        where table_schema = 'public' and table_name <> all ($1)
        order by table_name, ordinal_position`,
      [NOT_CONTRACT],
    )
  ).rows;
  checks = (
    await client.query<Check>(
      `select c.relname as table_name, pg_get_constraintdef(k.oid) as def
         from pg_constraint k
         join pg_class c on c.oid = k.conrelid
         join pg_namespace n on n.oid = c.relnamespace
        where k.contype = 'c' and n.nspname = 'public'`,
    )
  ).rows;
});

afterAll(async () => {
  await client.end();
});

const sorted = (list: Iterable<string>) => [...list].sort();

describe("the schemas mirror the database", () => {
  it("has the same tables", () => {
    const inDatabase = sorted(new Set(columns.map((c) => c.table_name)));
    expect(inDatabase.length).toBeGreaterThan(0);
    expect(sorted(Object.keys(tables))).toEqual(inDatabase);
  });

  it("has the same columns in every table", () => {
    const inDatabase: Record<string, string[]> = {};
    for (const c of columns) {
      inDatabase[c.table_name] = sorted([...(inDatabase[c.table_name] ?? []), c.column_name]);
    }
    const inSchemas: Record<string, string[]> = {};
    for (const [name, schema] of Object.entries(tables)) {
      inSchemas[name] = sorted(Object.keys(schema.shape));
    }
    expect(inSchemas).toEqual(inDatabase);
  });

  it("agrees on which columns may be empty", () => {
    const differ: string[] = [];
    for (const c of columns) {
      const shape: Record<string, { safeParse: (v: unknown) => { success: boolean } }> | undefined =
        tables[c.table_name as keyof typeof tables]?.shape;
      const field = shape?.[c.column_name];
      if (!field) continue; // reported by the test above
      const schemaTakesNull = field.safeParse(null).success;
      if (schemaTakesNull !== (c.is_nullable === "YES")) {
        differ.push(`${c.table_name}.${c.column_name}`);
      }
    }
    expect(differ).toEqual([]);
  });

  it("has the same allowed values for every checked column", () => {
    // PostgreSQL prints "kind in ('a', 'b')" as: CHECK ((kind = ANY (ARRAY['a'::text, 'b'::text])))
    const simple = /^CHECK \(\("?(\w+)"? = ANY \(ARRAY\[(.+)\]\)\)\)$/;
    const inDatabase: Record<string, string[]> = {};
    for (const check of checks) {
      const m = simple.exec(check.def);
      if (!m?.[1] || !m[2]) continue;
      const values = [...m[2].matchAll(/'((?:[^']|'')*)'::text/g)].map((v) => v[1] ?? "");
      inDatabase[`${check.table_name}.${m[1]}`] = sorted(values);
    }
    const inSchemas: Record<string, string[]> = {};
    for (const [key, values] of Object.entries(CHECKED_VALUES)) {
      inSchemas[key] = sorted(values);
    }
    expect(Object.keys(inDatabase).length).toBeGreaterThan(0);
    expect(inSchemas).toEqual(inDatabase);
  });
});
