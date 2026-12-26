// The database half of the test copy's deploy (scripts/lib/test-copy.ts), on real databases of this machine.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createScratchDatabase, databaseUrl, withClient } from "../../../../scripts/lib/db.js";
import { ensureLogins, loginUrls } from "../../../../scripts/lib/logins.js";
import { fillDatabase, moneyLimit, PEOPLE } from "../../../../scripts/lib/test-copy.js";
import { fillSamples, LOOKS_AS } from "../../../../scripts/lib/test-copy-samples.js";

/** Accounts belong to the whole server, so the other tests' logins keep their passwords here. */
const logins = (url: string) => ensureLogins(url);
const people = (url: string) =>
  withClient(url, async (c) => (await c.query("select id, email, role from person")).rows);

describe("the test copy's database", () => {
  let empty: Awaited<ReturnType<typeof createScratchDatabase>>;
  beforeAll(async () => {
    empty = await createScratchDatabase(databaseUrl());
  });
  afterAll(() => empty.drop());

  it("an empty one gets our mark, every table, and its two people", async () => {
    const done = await fillDatabase(empty.url, "Kisi@Ornek.example", logins);
    expect(done).toBeGreaterThan(80);
    const mark = await withClient(empty.url, (c) =>
      c.query(
        "select shobj_description(oid, 'pg_database') as mark from pg_database where datname = current_database()",
      ),
    );
    expect(mark.rows[0]?.mark).toBe("hq-test");
    expect(await people(empty.url)).toEqual([
      { id: PEOPLE.founder.id, email: "kisi+newworker@ornek.example", role: "founder" },
      { id: PEOPLE.robot.id, email: PEOPLE.robot.email, role: "engineer" },
    ]);
  });

  it("the next deploy changes nothing, and a new address of the person stays the same person", async () => {
    expect(await fillDatabase(empty.url, "yeni@ornek.example", logins)).toBe(0);
    expect(await people(empty.url)).toContainEqual({
      id: PEOPLE.founder.id,
      email: "yeni+newworker@ornek.example",
      role: "founder",
    });
  });

  it("holds the most the copy may ever spend, and the next deploy puts a changed limit in", async () => {
    const total = async () =>
      (
        await withClient(empty.url, (c) =>
          c.query("select usd::float8 as usd from budget where scope = 'total'"),
        )
      ).rows;
    expect(await total()).toEqual([{ usd: moneyLimit() }]);
    await withClient(empty.url, (c) =>
      c.query("update budget set usd = 5000 where scope = 'total'"),
    );
    await fillDatabase(empty.url, "yeni@ornek.example", logins);
    expect(await total()).toEqual([{ usd: moneyLimit() }]);
  });

  it("gets the invented customers once, each of their people behind an address of the one person", async () => {
    const access = loginUrls(empty.url, {}).ACCESS_DATABASE_URL;
    expect(await fillSamples(empty.url, access, "kisi@ornek.example")).toBe("loaded");
    expect(await fillSamples(empty.url, access, "yeni@ornek.example")).toBe("there");
    const theirs = (await people(empty.url)).filter((p) => p.role === "customer");
    const words = LOOKS_AS.map(
      ([, word]) => `yeni${word === null ? "" : `+${word}`}@ornek.example`,
    );
    expect(theirs.map((p) => p.email)).toEqual(expect.arrayContaining(words));
    // A real runner would take up what is left open, and look for invented brands with real money.
    const open = await withClient(empty.url, (c) =>
      c.query("select state from case_run where state in ('waiting', 'queued', 'running')"),
    );
    expect(open.rows).toEqual([]);
  }, 60_000);

  it("one that holds tables without our mark is left as it is", async () => {
    const other = await createScratchDatabase(databaseUrl());
    try {
      await withClient(other.url, (c) => c.query("create table ornek (id int)"));
      await expect(fillDatabase(other.url, "kisi@ornek.example", logins)).rejects.toThrow(
        "This database is not the test copy's. Nothing was changed",
      );
      const tables = await withClient(other.url, (c) =>
        c.query("select tablename from pg_tables where schemaname = 'public'"),
      );
      expect(tables.rows).toEqual([{ tablename: "ornek" }]);
    } finally {
      await other.drop();
    }
  });
});
