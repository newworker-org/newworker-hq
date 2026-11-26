// pnpm db:logins  -  makes the three accounts the services sign in with (run after db:migrate).
//   hq_access (access service), hq_guest (share-link requests), hq_record (record service)
// Signs in as the owner, from DATABASE_URL. Passwords come from HQ_ACCESS_DB_PASSWORD,
// HQ_GUEST_DB_PASSWORD and HQ_RECORD_DB_PASSWORD. On a database on this machine a missing
// password becomes the login's own name. Anywhere else a missing password stops the script.
// It also takes away, once more, the right of every role to make temporary tables: a database
// restored from a dump comes back without that line. Safe to run again. It never drops an account.

import { databaseUrl, printable } from "./lib/db.js";
import { ensureLogins } from "./lib/logins.js";

const url = databaseUrl();
for (const r of await ensureLogins(url, process.env, (line) => console.log(`logins: ${line}`))) {
  const did = r.did.length > 0 ? r.did.join(", ") : "already as it should be";
  console.log(`logins: ${r.login} (steps into ${r.group}): ${did}`);
  if (r.defaultPassword) {
    console.log(
      `logins: ${r.login} uses the stand-in password "${r.login}", because this database is on this machine.`,
    );
  }
}
console.log(`logins: done (${printable(url)})`);
