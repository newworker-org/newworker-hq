// The set-up of the files in OWN_DATABASE (vitest.config.ts): each gets a database of its own,
// made the way "pnpm with-db" makes one (migrated, seeded, with the three logins), on the same
// server as the database it was given. It runs in the file's own worker before the file is
// loaded, so support.ts and the file read the new addresses. When the file ends, the drift
// check of 0012 runs over the Brains it left, as scripts/check-db.ts does for the shared one,
// and the database is dropped: a file that leaves a connection open fails here, after 15 s.
//
// Why: these files change rows every other file reads, assert sums over every task, or run the
// loop's rounds over every Brain (the rule is at the head of vitest.config.ts). Beside other
// files in one database they failed by chance: a cap of 0 refused another file's calls, another
// file's steps moved a month sum, another file's sweep released a hold that was half made, and a
// first tick waited for the owner round over every record other files had left.

import { afterAll, expect } from "vitest";
import { createScratchDatabase, databaseUrl } from "../../../../scripts/lib/db.js";
import { ensureLogins, loginUrls } from "../../../../scripts/lib/logins.js";
import { migrate } from "../../../../scripts/lib/migrate.js";
import { seed } from "../../../../scripts/lib/seed.js";
import { seenDriftCommand } from "../../src/cli/seen-drift.js";

if (!process.env.DATABASE_URL || !process.env.ACCESS_DATABASE_URL) {
  throw new Error(
    "These tests need a database. Run them through: pnpm with-db pnpm --filter @hq/access test:db",
  );
}

const own = await createScratchDatabase(databaseUrl());
try {
  await migrate(own.url);
  await seed(own.url);
  await ensureLogins(own.url);
} catch (e) {
  // afterAll is not registered yet: drop the database here, or it stays until dropStale.
  await own.drop();
  throw e;
}
Object.assign(process.env, { DATABASE_URL: own.url, ...loginUrls(own.url) });

afterAll(async () => {
  // The owner's kept connections (support.ts) end first, so the drop below does not wait on them. Imported here, not
  // above: support.ts reads the addresses when it loads, and they are only set a few lines up.
  await (await import("./support.js")).closeOwner();
  try {
    const said: string[] = [];
    const drift = await seenDriftCommand(process.env, [], (l) => said.push(l));
    expect(drift, said.join("\n")).toBe(0);
  } finally {
    await own.drop();
  }
}, 120_000);
