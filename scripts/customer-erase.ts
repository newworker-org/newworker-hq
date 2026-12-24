// pnpm case:erase-person <case> <label> [--name <name>]... --by ours:<id>
// pnpm customer:erase <customer id> [--short <its short name>] --by ours:<id>
//
// Erases a person from a case, or a customer with everything it has, in the database of DATABASE_URL (the owner, see
// scripts/lib/customer-erase.ts). Without --short the second only counts. There is no way back from either. They print
// numbers and counts, never a name.

import { eraseCommand } from "./lib/customer-erase.js";
import { databaseUrl } from "./lib/db.js";

eraseCommand(process.argv.slice(2), databaseUrl(), (line) => console.log(line)).then(
  (status) => process.exit(status),
  (cause: unknown) => {
    console.error(cause instanceof Error ? cause.message : String(cause));
    process.exit(1);
  },
);
