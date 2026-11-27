// pnpm people:add <email> <name> [role]   add a person, or switch one back on
// pnpm people:off <email>                 switch a person off and end their sessions
//
// It signs in as the access service's own login (ACCESS_DATABASE_URL), never as the owner, and
// writes through the service's data module. The role is founder (the default), engineer or guest.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { PERSON_ROLES, type PersonRole } from "@hq/contracts";
import { createData } from "../data/index.js";
import { nodeClock, nodePool } from "../platform/node.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USAGE =
  "usage: pnpm people:add <email> <name> [founder|engineer|guest]\n       pnpm people:off <email>";

/** Runs one command. Returns the exit status; "say" gets each line to print. */
export async function people(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  say: (line: string) => void,
): Promise<number> {
  const [command, email, name, role, ...extra] = args;
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  const good =
    extra.length === 0 &&
    email !== undefined &&
    EMAIL.test(email) &&
    ((command === "add" && Boolean(name?.trim()) && (role === undefined || isRole(role))) ||
      (command === "off" && name === undefined));
  if (!good) {
    say(USAGE);
    return 2;
  }

  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    if (command === "add") {
      const result = await data.addPerson({
        email,
        name: (name ?? "").trim(),
        role: role && isRole(role) ? role : null,
      });
      const p = result.person;
      say(`${result.added ? "added" : "switched on"}: ${p.email}, ${p.name}, ${p.role}`);
      return 0;
    }
    const result = await data.switchOffPerson(email, nodeClock.now());
    if (!result) {
      say(`no person with the e-mail ${email.trim().toLowerCase()}`);
      return 1;
    }
    say(`switched off: ${result.person.email}. Sessions ended: ${result.sessionsEnded}`);
    return 0;
  } finally {
    await pool.end();
  }
}

function isRole(value: string): value is PersonRole {
  return (PERSON_ROLES as readonly string[]).includes(value);
}

// Run as a script: pnpm people:add / pnpm people:off
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(import.meta.dirname, "..", "..", "..", "..", ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  people(process.argv.slice(2), process.env, (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
