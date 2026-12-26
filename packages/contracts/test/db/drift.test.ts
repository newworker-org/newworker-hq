// The drift test: the database and the contracts package must say the same thing about
// tables, columns, column types, which columns may be empty, and every check.
// It needs a migrated database in DATABASE_URL. "pnpm check" gives it a fresh one.
// On its own: pnpm with-db pnpm --filter @hq/contracts test:db

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CHECKED_VALUES, EXPECTED_CHECKS, tables } from "../../src/index.js";

/** The migration runner's own table. It is not part of the contract. */
const NOT_CONTRACT = ["schema_migrations"];

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("The drift test needs DATABASE_URL. Run it through: pnpm check");
}

type Column = {
  table_name: string;
  column_name: string;
  is_nullable: "YES" | "NO";
  udt_name: string;
  character_maximum_length: number | null;
};
type Check = { table_name: string; def: string };
type Field = { safeParse: (value: unknown) => { success: boolean; data?: unknown } };

/**
 * For each database type: a value as the "pg" driver returns it (the field must take it),
 * and values the driver never returns for that type (the field must refuse each).
 * "reads" says what the good value must come out as, where two types take the same value.
 * A type that is not listed fails the test: add it here when a migration first uses it.
 */
type Samples = { good: unknown[]; bad: unknown[]; reads?: (out: unknown) => boolean };
const SAMPLES: Record<string, Samples> = {
  uuid: { good: ["00000000-0000-0000-0000-000000000001"], bad: ["x", 42] },
  // The good text is chosen per column: an allowed value where the column has a list.
  text: { good: ["x", "A1"], bad: [42, true, ["x"]] },
  int2: { good: [1], bad: ["1", "x", 1.5] },
  int4: { good: [1], bad: ["1", "x", 1.5] },
  int8: { good: ["1"], bad: ["x", "1.5", true] }, // the driver returns bigint as text
  xid8: { good: ["1"], bad: ["x", "1.5", true] }, // a transaction id (0068), as text like int8
  numeric: { good: ["1.50"], bad: ["x", true] }, // the driver returns numeric as text
  float4: { good: [0.5], bad: ["0.5", "x"] },
  bytea: { good: [new Uint8Array([137])], bad: ["x", 42] }, // the driver returns a Buffer
  bool: { good: [true], bad: ["true", 1] },
  timestamptz: {
    good: [new Date(2026, 10, 26, 10, 0, 0)],
    bad: ["x", 42],
    reads: (out) => out instanceof Date,
  },
  // The driver returns a date as a Date at local midnight. A row holds it as text.
  date: { good: [new Date(2026, 10, 26)], bad: ["x", 42], reads: (out) => out === "2026-11-26" },
  // Any JSON value is possible, so nothing is "never returned". A list for a column held to one (answer.known).
  jsonb: { good: [{ a: 1 }, ["x"]], bad: [] },
  tsvector: { good: ["'a':1"], bad: [] }, // a word list, read as text (0008)
  // A meaning, read as text (0009). The good value is any text: the database holds the size.
  vector: { good: ["[0.1,0.2]"], bad: [42, true] },
  _text: { good: [["x"]], bad: ["x", [1]] },
  _int4: { good: [[1]], bad: ["x", ["x"], [1.5]] },
  _timestamptz: { good: [[new Date(2026, 10, 26, 10, 0, 0)]], bad: ["x", ["x"], [1]] }, // 0110
  _uuid: { good: [["00000000-0000-0000-0000-000000000001"]], bad: ["x", ["x"], [1]] },
};

const client = new pg.Client({ connectionString: url });
let columns: Column[] = [];
let checks: Check[] = [];

beforeAll(async () => {
  await client.connect();
  columns = (
    await client.query<Column>(
      `select c.table_name, c.column_name, c.is_nullable, c.udt_name, c.character_maximum_length
         from information_schema.columns c
         join information_schema.tables t
           on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
        where c.table_schema = 'public' and c.table_name <> all ($1)
        order by c.table_name, c.ordinal_position`,
      [NOT_CONTRACT],
    )
  ).rows;
  checks = (
    await client.query<Check>(
      `select c.relname as table_name, pg_get_constraintdef(k.oid) as def
         from pg_constraint k
         join pg_class c on c.oid = k.conrelid
         join pg_namespace n on n.oid = c.relnamespace
        where k.contype = 'c' and n.nspname = 'public' and c.relname <> all ($1)`,
      [NOT_CONTRACT],
    )
  ).rows;
});

afterAll(async () => {
  await client.end();
});

const sorted = (list: Iterable<string>) => [...list].sort();
const show = (value: unknown) => (value instanceof Date ? "a Date" : JSON.stringify(value));

function fieldOf(column: Column): Field | undefined {
  const shape: Record<string, Field> | undefined =
    tables[column.table_name as keyof typeof tables]?.shape;
  return shape?.[column.column_name];
}

// PostgreSQL prints "kind in ('a', 'b')" as: CHECK ((kind = ANY (ARRAY['a'::text, 'b'::text])))
const PLAIN_LIST = /^CHECK \(\("?(\w+)"? = ANY \(ARRAY\[(.+)\]\)\)\)$/;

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
      const field = fieldOf(c);
      if (!field) continue; // reported by the test above
      if (field.safeParse(null).success !== (c.is_nullable === "YES")) {
        differ.push(`${c.table_name}.${c.column_name}`);
      }
    }
    expect(differ).toEqual([]);
  });

  it("agrees on the type of every column", () => {
    const problems: string[] = [];
    for (const c of columns) {
      const field = fieldOf(c);
      if (!field) continue; // reported by the test above
      const key = `${c.table_name}.${c.column_name}`;
      const samples = SAMPLES[c.udt_name];
      if (!samples) {
        problems.push(`${key}: no sample for the type ${c.udt_name}. Add one to SAMPLES.`);
        continue;
      }
      // A text column with a list takes a word from its list. One without a list of its own
      // may still point at a listed column (question.brain_kind), so any listed word will do.
      const good =
        c.udt_name === "text"
          ? (CHECKED_VALUES[key] ?? [...samples.good, ...Object.values(CHECKED_VALUES).flat()])
          : samples.good;
      const taken = good.map((value) => field.safeParse(value)).find((r) => r.success);
      if (!taken) {
        problems.push(`${key} is ${c.udt_name}, but the schema refuses ${show(good[0])}`);
      } else if (samples.reads && !samples.reads(taken.data)) {
        problems.push(`${key} is ${c.udt_name}, but the schema reads it as ${show(taken.data)}`);
      }
      for (const value of samples.bad) {
        if (field.safeParse(value).success) {
          problems.push(`${key} is ${c.udt_name}, but the schema takes ${show(value)}`);
        }
      }
      const max = c.character_maximum_length;
      if (max !== null) {
        if (!field.safeParse("x".repeat(max)).success) {
          problems.push(`${key} holds ${max} characters, but the schema refuses that many`);
        }
        if (field.safeParse("x".repeat(max + 1)).success) {
          problems.push(`${key} holds ${max} characters, but the schema takes ${max + 1}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("has the same allowed values for every checked column", () => {
    const inDatabase: Record<string, string[]> = {};
    for (const check of checks) {
      const m = PLAIN_LIST.exec(check.def);
      if (!m?.[1] || !m[2]) continue; // pinned by the next test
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

  it("has every other check, word for word (EXPECTED_CHECKS in src/checks.ts)", () => {
    const inDatabase: Record<string, string[]> = {};
    for (const check of checks) {
      if (PLAIN_LIST.test(check.def)) continue; // compared by the test above
      inDatabase[check.table_name] = sorted([...(inDatabase[check.table_name] ?? []), check.def]);
    }
    const expected: Record<string, string[]> = {};
    for (const [table, defs] of Object.entries(EXPECTED_CHECKS)) {
      expected[table] = sorted(defs);
    }
    expect(expected).toEqual(inDatabase);
  });
});
