// pnpm with-db <command...>
// Runs a command against a fresh database: created, migrated, seeded, then dropped.
// The command gets it in DATABASE_URL. Use it for tests that write, so that two
// workers on the same machine never share rows.
//   pnpm with-db pnpm --filter @hq/access test
//   pnpm with-db bash -c "cd services/record && uv run pytest"
// Ctrl-C or "kill" stops the command and still drops the database.

import { createScratchDatabase, databaseUrl, run } from "./lib/db.js";
import { migrate } from "./lib/migrate.js";
import { seed } from "./lib/seed.js";

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("usage: pnpm with-db <command...>");
  process.exit(2);
}

const scratch = await createScratchDatabase(databaseUrl());
let status = 1;
try {
  await migrate(scratch.url);
  await seed(scratch.url);
  status = await run(command, args, { ...process.env, DATABASE_URL: scratch.url });
} finally {
  await scratch.drop();
}
process.exit(status);
