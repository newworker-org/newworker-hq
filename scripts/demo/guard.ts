// The made-up model and web of "pnpm demo" must never stand where real work does. Two things keep that:
//   - they live in scripts/demo/ and services/access/test/, which no Worker and no container image takes in;
//   - the program asks here first, and starts nothing when this says why not.

import { isLocalDatabase } from "../lib/logins.js";

/** Why the demo may not start with these settings, or null. */
export function whyNot(databaseUrl: string, env: Readonly<NodeJS.ProcessEnv>): string | null {
  if (!URL.canParse(databaseUrl)) return "DATABASE_URL is not an address.";
  if (!isLocalDatabase(databaseUrl))
    return "DATABASE_URL is not a database on this machine. The demo's model and web are made up, so it starts only on a local database.";
  if (env.HQ_ENV?.trim() === "production")
    return "HQ_ENV is production. The demo never runs there.";
  return null;
}
