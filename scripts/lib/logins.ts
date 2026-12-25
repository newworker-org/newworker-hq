// The four accounts the services sign in to the database with. "pnpm db:logins" makes them.
//
//   hq_access    the access service           a member of hq_app only
//   hq_guest     share-link requests          a member of hq_share only
//   hq_record    the record service           a member of hq_ingest only
//   hq_customer  a customer's person in the hub  a member of hq_hub only
//
// Each holds no rights of its own. A transaction steps into the one group with SET LOCAL ROLE.
// No login is a member of hq_maint or of the owner, so a share-link request cannot leave
// hq_share whatever SQL it runs. Accounts belong to the whole server, not to one database:
// they are made once, a second database finds them there, and nothing here ever drops one.

import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import pg from "pg";
import { withClient } from "./db.js";

export const LOGINS = [
  {
    login: "hq_access",
    group: "hq_app",
    passwordEnv: "HQ_ACCESS_DB_PASSWORD",
    urlEnv: "ACCESS_DATABASE_URL",
  },
  {
    login: "hq_guest",
    group: "hq_share",
    passwordEnv: "HQ_GUEST_DB_PASSWORD",
    urlEnv: "GUEST_DATABASE_URL",
  },
  {
    login: "hq_record",
    group: "hq_ingest",
    passwordEnv: "HQ_RECORD_DB_PASSWORD",
    urlEnv: "RECORD_DATABASE_URL",
  },
  {
    login: "hq_customer",
    group: "hq_hub",
    passwordEnv: "HQ_HUB_DB_PASSWORD",
    urlEnv: "HUB_DATABASE_URL",
  },
] as const;
/**
 * The one account a copy may lack. Away from this machine it is made only when its password is given: a copy that has
 * none runs as before, and its hub is closed.
 */
const MAY_LACK = "HQ_HUB_DB_PASSWORD";
const lacks = (ownerUrl: string, login: Login, env: NodeJS.ProcessEnv) =>
  login.passwordEnv === MAY_LACK && !env[MAY_LACK] && !isLocalDatabase(ownerUrl);

export type Login = (typeof LOGINS)[number];
type Urls = Record<Exclude<Login["urlEnv"], "HUB_DATABASE_URL">, string> & {
  HUB_DATABASE_URL?: string;
};
export type LoginResult = { login: string; group: string; did: string[]; defaultPassword: boolean };

/**
 * The host the driver will really connect to for this address. The driver's own reading is
 * asked, not the text of the address: "?host=" in an address wins over the part after "@",
 * and an address without a host takes PGHOST.
 */
export function databaseHost(url: string): string {
  return String(new pg.Client({ connectionString: url }).host ?? "");
}

/**
 * True for a database on this machine: the host is "localhost", 127.0.0.1 or ::1, or a folder
 * (a socket on this machine). Only there may a login's password be its own name.
 */
export function isLocalDatabase(url: string): boolean {
  const host = databaseHost(url).toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host.startsWith("/");
}

/** The same server and database, signed in as one of the logins. */
export function loginUrl(ownerUrl: string, login: string, password: string): string {
  const u = new URL(ownerUrl);
  u.username = login;
  u.password = encodeURIComponent(password);
  return u.toString();
}

/**
 * The password of a login: from its environment variable, or on a local database its own name.
 * Away from this machine a missing password stops the script.
 */
export function loginPassword(
  ownerUrl: string,
  login: Login,
  env: NodeJS.ProcessEnv = process.env,
): { password: string; isDefault: boolean } {
  const given = env[login.passwordEnv];
  if (given) return { password: given, isDefault: false };
  if (!isLocalDatabase(ownerUrl)) {
    throw new Error(
      `${login.passwordEnv} is not set. Only a database on this machine may use the stand-in ` +
        `password (the login's own name). Set ${LOGINS.map((l) => l.passwordEnv).join(", ")}.`,
    );
  }
  return { password: login.login, isDefault: true };
}

/**
 * What PostgreSQL stores for a password (SCRAM-SHA-256). Sending this, not the password,
 * keeps the password out of the statement and so out of the server's log.
 */
export function scramVerifier(password: string, salt: Buffer = randomBytes(16)): string {
  const rounds = 4096;
  const salted = pbkdf2Sync(password.normalize("NFKC"), salt, rounds, 32, "sha256");
  const clientKey = createHmac("sha256", salted).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest();
  const serverKey = createHmac("sha256", salted).update("Server Key").digest();
  return `SCRAM-SHA-256$${rounds}:${salt.toString("base64")}$${storedKey.toString("base64")}:${serverKey.toString("base64")}`;
}

/**
 * The text that goes after "password" in "create role" and "alter role", before quoting.
 * On this machine: the SCRAM-SHA-256 verifier, so the password never reaches the server's log.
 * Anywhere else: the password itself. Neon, the hosted database, refuses a hashed password
 * ("Passwords must be supplied in plain text but are encrypted when stored. Hashed passwords
 * are not supported", neon.com/docs/manage/roles, read 2026-11-27). The server hashes it with
 * SCRAM before it keeps it. Either way it goes through the driver's own quoting (escapeLiteral):
 * a statement that sets a password takes no parameters (CLAUDE.md rule 5).
 */
export function passwordToSend(ownerUrl: string, password: string): string {
  return isLocalDatabase(ownerUrl) ? scramVerifier(password) : password;
}

// Another database on the same server may make or change the same account at the same moment.
// These are the errors that say so. The work is then simply done again.
const AT_THE_SAME_MOMENT = new Set(["42710", "23505", "XX000", "40001", "40P01"]);

async function again<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (cause) {
      const code = (cause as { code?: string }).code ?? "";
      if (attempt >= 5 || !AT_THE_SAME_MOMENT.has(code)) throw cause;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
}

type RoleRow = {
  rolcanlogin: boolean;
  rolsuper: boolean;
  rolbypassrls: boolean;
  rolcreaterole: boolean;
  rolcreatedb: boolean;
  rolinherit: boolean;
};
type MemberRow = {
  role: string;
  inherit_option: boolean;
  set_option: boolean;
  admin_option: boolean;
};

// Account names and the stored password cannot be sent as parameters of "create role".
// The names are the fixed words above, and both go through the driver's own quoting.
async function ensureOne(
  client: pg.Client,
  ownerUrl: string,
  login: Login,
  env: NodeJS.ProcessEnv,
) {
  const did: string[] = [];
  const { password, isDefault } = loginPassword(ownerUrl, login, env);
  const name = client.escapeIdentifier(login.login);
  const group = client.escapeIdentifier(login.group);
  const stored = () => client.escapeLiteral(passwordToSend(ownerUrl, password));

  const groupThere = await client.query("select 1 from pg_roles where rolname = $1", [login.group]);
  if (groupThere.rowCount === 0) {
    throw new Error(`The role ${login.group} is missing. Run "pnpm db:migrate" first.`);
  }

  const find = () =>
    client.query<RoleRow>(
      `select rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolinherit
         from pg_roles where rolname = $1`,
      [login.login],
    );
  let role = (await find()).rows[0];
  if (!role) {
    await client.query(
      `create role ${name} login noinherit nocreatedb nocreaterole password ${stored()}`,
    );
    did.push(isDefault ? "made, with the stand-in password" : "made");
    role = (await find()).rows[0];
  } else if (!isDefault) {
    await client.query(`alter role ${name} password ${stored()}`);
    did.push("password set");
  }
  if (!role) throw new Error(`The login ${login.login} could not be made.`);
  if (role.rolsuper || role.rolbypassrls || role.rolcreaterole || role.rolcreatedb) {
    throw new Error(
      `The login ${login.login} may do too much on this server (superuser, skip row rules, ` +
        "create roles or create databases). A service must not sign in with it. Fix the account by hand.",
    );
  }
  if (!role.rolcanlogin || role.rolinherit) {
    await client.query(`alter role ${name} login noinherit`);
    did.push("set to sign in and to hold no rights of its own");
  }

  // A member of exactly one group: may step into it, holds nothing until it does, cannot pass it on.
  const members = await client.query<MemberRow>(
    `select g.rolname as role, bool_or(m.inherit_option) as inherit_option,
            bool_and(m.set_option) as set_option, bool_or(m.admin_option) as admin_option
       from pg_auth_members m join pg_roles g on g.oid = m.roleid join pg_roles r on r.oid = m.member
      where r.rolname = $1 group by g.rolname`,
    [login.login],
  );
  for (const m of members.rows) {
    if (m.role === login.group) continue;
    await client.query(`revoke ${client.escapeIdentifier(m.role)} from ${name}`);
    did.push(`taken out of ${m.role}`);
  }
  const own = members.rows.find((m) => m.role === login.group);
  if (!own || own.inherit_option || !own.set_option) {
    await client.query(`grant ${group} to ${name} with inherit false, set true`);
    did.push(`put into ${login.group}`);
  }
  if (own?.admin_option) {
    await client.query(`revoke admin option for ${group} from ${name}`);
    did.push(`may no longer hand out ${login.group}`);
  }
  const left = await client.query<{ role: string }>(
    `select g.rolname as role from pg_auth_members m
       join pg_roles g on g.oid = m.roleid join pg_roles r on r.oid = m.member
      where r.rolname = $1 and (g.rolname <> $2 or m.inherit_option or m.admin_option)`,
    [login.login, login.group],
  );
  if (left.rowCount) {
    throw new Error(
      `The login ${login.login} is still a member of ${left.rows.map((r) => r.role).join(", ")} ` +
        `in a way this account cannot undo. It must be a member of ${login.group} only. Fix it by hand.`,
    );
  }
  return { login: login.login, group: login.group, did, defaultPassword: isDefault };
}

/**
 * Migration 0002 takes away the right of every role to make temporary tables. That line is kept
 * with the database, not with its tables: a database restored from a dump, or copied from another,
 * comes back without it. So it is said again here. Returns true when it had to be said.
 */
async function closeTemporaryTables(client: pg.Client): Promise<boolean> {
  const open = () =>
    client.query<{ open: boolean; name: string }>(
      `select has_database_privilege('public', current_database(), 'temporary') as open,
              current_database() as name`,
    );
  const before = (await open()).rows[0];
  if (!before?.open) return false;
  const name = client.escapeIdentifier(before.name);
  await client.query(`revoke temporary on database ${name} from public`);
  if ((await open()).rows[0]?.open) {
    throw new Error(
      `Every role may make temporary tables in the database ${before.name}, and this account ` +
        `cannot change that. Sign in as the owner of the database and run: ` +
        `revoke temporary on database ${name} from public`,
    );
  }
  return true;
}

/**
 * Makes the logins, or brings them in line. Safe to run again, and safe when two
 * databases on one server run it at the same moment. Signs in as the owner (DATABASE_URL).
 * "say" gets one line for anything else it had to put right.
 */
export async function ensureLogins(
  ownerUrl: string,
  env: NodeJS.ProcessEnv = process.env,
  say: (line: string) => void = () => {},
): Promise<LoginResult[]> {
  return withClient(ownerUrl, async (client) => {
    const results: LoginResult[] = [];
    for (const login of LOGINS) {
      if (lacks(ownerUrl, login, env)) {
        say(
          `${login.login} not made: ${login.passwordEnv} is not set, so the customer's hub stays closed`,
        );
        continue;
      }
      results.push(await again(() => ensureOne(client, ownerUrl, login, env)));
    }
    if (await closeTemporaryTables(client)) {
      say("no role may make temporary tables in this database (said again: it was open)");
    }
    return results;
  });
}

/** The addresses for one database, keyed by their environment variable. Without the hub's when that account is not made. */
export function loginUrls(ownerUrl: string, env: NodeJS.ProcessEnv = process.env): Urls {
  const urls = {} as Record<Login["urlEnv"], string>;
  for (const login of LOGINS) {
    if (lacks(ownerUrl, login, env)) continue;
    urls[login.urlEnv] = loginUrl(
      ownerUrl,
      login.login,
      loginPassword(ownerUrl, login, env).password,
    );
  }
  return urls;
}
