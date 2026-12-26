// Tries the first fill of the test copy's database (scripts/lib/test-copy-first.ts) on an empty database of this machine:
//   pnpm exec tsx scripts/test-copy-try-fill.ts
// The server in DATABASE_URL must be Postgres 18, as Neon's, and docker must be there. The database is dropped at the end.

import { createScratchDatabase, databaseUrl } from "./lib/db.js";
import { ensureLogins, loginUrls } from "./lib/logins.js";
import { fillDatabase } from "./lib/test-copy.js";
import { fillBeside } from "./lib/test-copy-first.js";
import { lookAt, MARK } from "./lib/test-copy-keys.js";
import { fillSamples } from "./lib/test-copy-samples.js";

const PERSON = "kisi@ornek.example";
const fill = async (url: string) => {
  // The logins belong to the whole server, so they keep the passwords they have on this machine.
  const added = await fillDatabase(url, PERSON, (at) => ensureLogins(at));
  const { ACCESS_DATABASE_URL } = loginUrls(url);
  return { added, samples: await fillSamples(url, ACCESS_DATABASE_URL, PERSON) };
};

const empty = await createScratchDatabase(databaseUrl());
try {
  await fillBeside(empty.url, async (beside) => {
    await fill(beside);
  });
  const { tables, mark } = await lookAt(empty.url);
  const next = await fill(empty.url);
  console.log(
    `tables ${tables} | mark ${mark} | the next deploy adds ${next.added}, samples ${next.samples}`,
  );
  if (tables < 100 || mark !== MARK || next.added !== 0 || next.samples !== "there")
    process.exitCode = 1;
} finally {
  await empty.drop();
}
