// The first fill of the test copy's database. Loading the invented customers takes some 20,000 small statements, one
// after the other. From the machine of the job to Frankfurt each needs about a tenth of a second, so it would take longer
// than half an hour, and stop half way when the line breaks.
//
// So everything is made in a database beside the job, in docker, and sent over whole. That is one transaction: the real
// database is empty before it and full after it, and never between the two. Later deploys go the usual way.

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import pg from "pg";
import { withClient } from "./db.js";
import { MARK } from "./test-copy-keys.js";

/** The server of the job's own database, and its pg_dump. The same major number as Neon's. */
const SERVER =
  "pgvector/pgvector@sha256:63e9cea029fb69c2afb405eadc3e39e40d0619028d7745d203c04fd3352d3f2d"; // pg18
/** The roles that the migrations make (0002, 0108). A copy of a database does not hold them. */
const GROUPS = ["hq_app", "hq_ingest", "hq_share", "hq_maint", "hq_hub"];

const docker = async (...args: string[]) =>
  (await promisify(execFile)("docker", args, { maxBuffer: 2 ** 28 })).stdout.trim();

/** What has to be there before the copy: the extensions, the roles, and our mark on the database. */
export function before(database: string): string {
  const { escapeIdentifier: name, escapeLiteral: text } = pg;
  return [
    ...["pgcrypto", "pg_trgm", "vector"].map((e) => `create extension if not exists ${name(e)};`),
    ...GROUPS.flatMap((g) => [
      `do $$ begin create role ${name(g)} nologin; exception when duplicate_object then null; end $$;`,
      `grant ${name(g)} to current_user with inherit false, set true;`,
    ]),
    `comment on database ${name(database)} is ${text(MARK)};`,
    "",
  ].join("\n");
}

/**
 * Has `fill` fill a new database on this machine and sends all of it to `owner`, which must be empty. `fill` gets the
 * address of the one on this machine, whose owner has the same name and may do the same as Neon's.
 */
export async function fillBeside(
  owner: string,
  fill: (url: string) => Promise<void>,
): Promise<void> {
  const real = new URL(owner);
  const login = decodeURIComponent(real.username);
  const database = decodeURIComponent(real.pathname.slice(1));
  const password = randomBytes(18).toString("hex");
  const id = await docker(
    ...["run", "--detach", "--rm", "--publish", "127.0.0.1::5432"],
    ...["--env", `POSTGRES_PASSWORD=${password}`, SERVER, "-c", "fsync=off"],
  );
  try {
    const port = (await docker("port", id, "5432/tcp")).split(":").at(-1);
    const url = (who: string, db: string) =>
      `postgres://${encodeURIComponent(who)}:${password}@127.0.0.1:${port}/${encodeURIComponent(db)}`;
    await answers(url("postgres", "postgres"));
    await withClient(url("postgres", "postgres"), async (c) => {
      const who = c.escapeIdentifier(login);
      await c.query(
        `create role ${who} login createrole bypassrls password ${c.escapeLiteral(password)}`,
      );
      await c.query(`create database ${c.escapeIdentifier(database)} owner ${who} template template0
        locale_provider builtin builtin_locale 'C.UTF-8' locale 'C.UTF-8'`);
    });
    await withClient(url("postgres", database), (c) => c.query("create extension vector"));
    await fill(url(login, database));
    await send(id, owner, database);
  } finally {
    await docker("rm", "--force", id);
  }
}

/** The first server of the image only sets up and goes away again, so it must answer from outside. */
async function answers(url: string): Promise<void> {
  for (let i = 0; ; i++) {
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 2000 });
    client.on("error", () => {});
    try {
      await client.connect();
      await client.end();
      return;
    } catch (cause) {
      if (i >= 60) throw new Error("The database beside the job does not answer", { cause });
      await pause(500);
    }
  }
}

/**
 * The whole copy as SQL text, sent in five questions: one statement at a time would again take minutes. pg_dump empties
 * the search path, and then "is distinct from" on a vector (a trigger's condition) finds no operator, so that line is
 * left out. The two lines that start with a backslash are for psql.
 */
async function send(id: string, owner: string, database: string): Promise<void> {
  const parts = await Promise.all(
    ["pre-data", "data", "post-data"].map((section) =>
      docker(
        ...["exec", id, "pg_dump", "--username", "postgres", "--no-owner", "--section", section],
        ...["--exclude-extension", "*", "--rows-per-insert", "200", "--dbname", database],
      ),
    ),
  );
  await withClient(owner, async (c) => {
    await c.query("begin");
    await c.query(before(database));
    for (const sql of parts)
      await c.query(
        sql
          .replace("SELECT pg_catalog.set_config('search_path', '', false);", "")
          .replace(/^\\(un)?restrict \w+$/gm, ""),
      );
    await c.query("commit");
  });
}
