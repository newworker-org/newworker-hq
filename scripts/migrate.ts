// pnpm db:migrate  -  applies db/migrations/*.sql to the database in DATABASE_URL.

import { databaseUrl, printable } from "./lib/db.js";
import { migrate } from "./lib/migrate.js";

const url = databaseUrl();
const { applied, skipped } = await migrate(url);
for (const name of applied) console.log(`applied  ${name}`);
console.log(
  `migrate: ${applied.length} applied, ${skipped.length} already there (${printable(url)})`,
);
