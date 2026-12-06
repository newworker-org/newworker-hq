// The set-up of the files in OWN_DATABASE (vitest.config.ts): each gets a database of its own,
// made the way "pnpm with-db" makes one (migrated, seeded, with the three logins), on the same
// server as the database it was given. It runs in the file's own worker before the file is
// loaded, so support.ts and the file read the new addresses. When the file ends, the drift
// check of 0012 runs over the Brains it left, as scripts/check-db.ts does for the shared one,
// and the database is dropped.
//
// Why: these files change rows that every other file reads (the month's cap, model routes and
// prices) and assert sums and sweeps over every task. Beside other files in one database they
// failed by chance: a cap of 0 refused another file's calls, another file's steps moved a month
// sum, another file's sweep released a hold that was half made.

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
await migrate(own.url);
await seed(own.url);
await ensureLogins(own.url);
Object.assign(process.env, { DATABASE_URL: own.url, ...loginUrls(own.url) });

afterAll(async () => {
  try {
    const said: string[] = [];
    const drift = await seenDriftCommand(process.env, [], (l) => said.push(l));
    expect(drift, said.join("\n")).toBe(0);
  } finally {
    await own.drop();
  }
}, 120_000);
