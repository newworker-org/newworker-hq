// The look at the test copy's database (scripts/lib/test-copy-keys.ts) on a real server: an empty one, one with tables of
// somebody else, and the test copy's own. It must leave nothing behind.

import { expect, it } from "vitest";
import { createScratchDatabase } from "../../../../scripts/lib/db.js";
import { lookAt, MARK } from "../../../../scripts/lib/test-copy-keys.js";
import { asOwner, OWNER_URL } from "./support.js";

it("an empty one: nothing refused, and nothing left behind", async () => {
  const empty = await createScratchDatabase(OWNER_URL);
  try {
    const facts = await lookAt(empty.url);
    expect(facts).toEqual({ version: facts.version, tables: 0, mark: null, refused: [] });
    expect(Math.floor(facts.version / 10_000)).toBe(16);
    // The second look finds what the first one found.
    expect(await lookAt(empty.url)).toEqual(facts);
    expect(await asOwner("select 1 from pg_roles where rolname = 'hq_test_key_look'")).toEqual([]);
  } finally {
    await empty.drop();
  }
});

it("one that holds tables without our mark is only counted", async () => {
  const facts = await lookAt(OWNER_URL);
  expect(facts.tables).toBeGreaterThan(50);
  expect(facts.mark).not.toBe(MARK);
});

it("a wrong password gives the code the job explains", async () => {
  const wrong = new URL(OWNER_URL);
  wrong.password = "yanlis";
  await expect(lookAt(wrong.href)).rejects.toMatchObject({ code: "28P01" });
});
