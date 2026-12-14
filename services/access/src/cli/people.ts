// pnpm people:add <email> <name> [role]   add a person, or switch one back on
// pnpm people:off <email>                 switch a person off and end their sessions
// (deploy only) robot <email>              add the robot's person (Robot, engineer) once; never change one that exists
//
// It signs in as the access service's own login (ACCESS_DATABASE_URL), never as the owner, and
// writes through the service's data module. The role is founder (the default), engineer or guest.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { PERSON_ROLES, type PersonRole } from "@hq/contracts";
import { createData } from "../data/index.js";
import { normalEmail } from "../email.js";
import { nodeClock, nodePool } from "../platform/node.js";

/** The robot's own address: the deploy's default for HQ_ROBOT_PERSON_EMAIL. */
export const ROBOT_EMAIL = "robot@invalid.example";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USAGE =
  "usage: pnpm people:add <email> <name> [founder|engineer|guest]\n       pnpm people:off <email>";

/** Runs one command. Returns the exit status; "say" gets each line to print. */
export async function people(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  say: (line: string) => void,
): Promise<number> {
  const [command, typed, name, role, ...extra] = args;
  // The outer ends of what was typed may be trimmed. Inside, the address must already be in its
  // one form apart from capitals A to Z: a space, a tab or a line break is refused, not removed.
  const email = typed === undefined ? null : normalEmail(typed.trim());
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  const good =
    extra.length === 0 &&
    email !== null &&
    EMAIL.test(email) &&
    ((command === "add" && Boolean(name?.trim()) && (role === undefined || isRole(role))) ||
      ((command === "off" || command === "robot") && name === undefined));
  if (!good || email === null) {
    say(USAGE);
    return 2;
  }

  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    if (command === "robot") {
      // Added once, never written again: a robot that was switched off stays off, and a setting that names
      // someone else's address never renames, re-roles or switches on that person.
      const there = await data.personByEmail(email);
      if (there) {
        if (there.role !== "engineer") {
          // The robot's own address (the default of HQ_ROBOT_PERSON_EMAIL) belongs to the robot alone:
          // nobody signs in as it through Access, so a row there with more power is lowered to an
          // engineer, which only takes power away. Any other address, proof@invalid.example (a founder
          // by esad's yes, E6) among them, is left as it is.
          if (email === ROBOT_EMAIL) {
            const was = await data.lowerToEngineer(email);
            say(
              `robot: ${email} was a ${was ?? there.role}; now an engineer (name and on/off kept)`,
            );
            return 0;
          }
          say(
            `robot: ${email} is a ${there.role}, not an engineer: not changed, and the robot cannot sign in. Name another address, or make that row an engineer by hand.`,
          );
          return 0;
        }
        say(`robot: already there (${there.disabled_at ? "switched off" : "on"}), left as it is`);
        return 0;
      }
      const result = await data.addPerson({ email, name: "Robot", role: "engineer" });
      say(`robot: added ${result.person.email}, engineer`);
      return 0;
    }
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
      say(`no person with the e-mail ${email}`);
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
