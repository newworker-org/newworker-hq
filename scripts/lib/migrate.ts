// The migration runner. Applies db/migrations/*.sql in name order, each file in one
// transaction, and writes each applied file into schema_migrations.
// Safe to run again: applied files are skipped.
// Safe to run from two places at once: each transaction takes a lock first. The lock lasts
// only for that transaction, so the runner also works through a connection pooler. It waits
// 30 seconds for the lock, then stops and says which session holds it.
//
// What it refuses, with the file's name:
//   - a .sql file whose name is not four digits, an underscore and a short name
//   - two files with the same number
//   - a new file that sorts before one already applied
//   - a file that was edited after it was applied, or that is gone
//   - a file that ends the transaction itself ("commit" or "rollback" in it)
//   - a file that names a sealed table and does not start with "set local hq.all_brains = 'on';".
//     The owner of the tables is held to the Brain seal too, so such a change would touch
//     no row and say nothing (and touch every row on a server where the owner skips the seal)
// What it cannot do: a statement that may not run in a transaction, such as
// "create index concurrently".

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { REPO_ROOT } from "./config.js";
import { withClient } from "./db.js";

export const MIGRATIONS_DIR = join(REPO_ROOT, "db", "migrations");
const LOCK = 4_815_162_342; // any fixed number: one runner at a time per database

export type MigrateResult = { applied: string[]; skipped: string[] };

const FILE_NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;

/** Every .sql file in the folder, in the order they run. A wrong name stops here. */
export function migrationFiles(dir: string = MIGRATIONS_DIR): string[] {
  const files = readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith(".sql"))
    .sort();
  const byNumber = new Map<string, string>();
  for (const name of files) {
    const number = FILE_NAME.exec(name)?.[1];
    if (!number) {
      throw new Error(
        `${name} is not a migration name. Use four digits, an underscore, then small letters, ` +
          "digits or underscores, like 0002_add_notes.sql",
      );
    }
    const twin = byNumber.get(number);
    if (twin) {
      throw new Error(
        `${twin} and ${name} have the same number. Give the newer one the next free number.`,
      );
    }
    byNumber.set(number, name);
  }
  return files;
}

type SqlPart = { kind: "code" | "string" | "body"; text: string };

/**
 * A SQL file cut into plain code, quoted text ('...') and bodies ($$...$$), with comments taken
 * out. It knows that "--" inside quoted text is not a comment, and that comments can nest.
 */
export function sqlParts(sql: string): SqlPart[] {
  const parts: SqlPart[] = [];
  let code = "";
  const flush = () => {
    if (code) parts.push({ kind: "code", text: code });
    code = "";
  };
  let i = 0;
  while (i < sql.length) {
    const two = sql.slice(i, i + 2);
    const ch = sql[i] as string;
    if (two === "--") {
      const end = sql.indexOf("\n", i);
      i = end === -1 ? sql.length : end;
      code += " ";
    } else if (two === "/*") {
      let depth = 1;
      i += 2;
      while (i < sql.length && depth > 0) {
        if (sql.startsWith("/*", i)) {
          depth++;
          i += 2;
        } else if (sql.startsWith("*/", i)) {
          depth--;
          i += 2;
        } else i++;
      }
      code += " ";
    } else if (ch === "'") {
      const escapes = /(^|[^A-Za-z0-9_$])[eE]$/.test(code); // E'...' takes backslashes
      let j = i + 1;
      while (j < sql.length) {
        if (escapes && sql[j] === "\\") j += 2;
        else if (sql[j] === "'" && sql[j + 1] === "'") j += 2;
        else if (sql[j] === "'") break;
        else j++;
      }
      flush();
      parts.push({ kind: "string", text: sql.slice(i, j + 1) });
      i = j + 1;
    } else if (ch === '"') {
      let j = i + 1;
      while (j < sql.length && !(sql[j] === '"' && sql[j + 1] !== '"')) j += sql[j] === '"' ? 2 : 1;
      code += sql.slice(i, j + 1); // a quoted name is still a name
      i = j + 1;
    } else if (ch === "$" && !/[A-Za-z0-9_$]$/.test(code)) {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 80))?.[0];
      if (!tag) {
        code += ch;
        i++;
        continue;
      }
      const end = sql.indexOf(tag, i + tag.length);
      const stop = end === -1 ? sql.length : end + tag.length;
      flush();
      parts.push({ kind: "body", text: sql.slice(i, stop) });
      i = stop;
    } else {
      code += ch;
      i++;
    }
  }
  flush();
  return parts;
}

// The keywords may be in capitals. The value may not: the database compares it with 'on' exactly,
// so 'ON' would switch nothing on and the file would change no row.
const THE_LINE =
  /^\s*[sS][eE][tT]\s+[lL][oO][cC][aA][lL]\s+hq\.all_brains\s*(=|[tT][oO])\s*'on'\s*$/;

/**
 * The sealed tables that the file names without doing what such a file must do: its first
 * statement is "set local hq.all_brains = 'on';", and nothing after it touches that setting.
 * A name counts wherever it stands outside a comment: read or written, quoted, with a schema,
 * inside quoted text or a function body. So it can ask for the line where the file would also
 * work without it (a variable of the type "record", say). Adding the line costs nothing.
 * What it cannot see: a table name that is put together from pieces when the file runs.
 */
export function unsaidSealedChanges(sql: string, sealed: string[]): string[] {
  const parts = sqlParts(sql.replace(/^\uFEFF/, ""));
  const all = parts.map((p) => p.text).join("");
  const named = sealed.filter((table) =>
    new RegExp(`(?<![A-Za-z0-9_$])${table}(?![A-Za-z0-9_$])`, "i").test(all),
  );
  if (named.length === 0) return [];

  // The first statement: everything up to the first ";" that stands in plain code.
  let first = "";
  let rest: SqlPart[] = [];
  for (const [n, part] of parts.entries()) {
    const at = part.kind === "code" ? part.text.indexOf(";") : -1;
    if (at === -1) {
      first += part.text;
      continue;
    }
    first += part.text.slice(0, at);
    rest = [{ kind: "code", text: part.text.slice(at + 1) }, ...parts.slice(n + 1)];
    break;
  }
  if (!THE_LINE.test(first)) return named;

  // After the line, nothing at the top of the file may set the setting again or put it back.
  const bare = rest
    .map((p) => (p.kind === "code" ? p.text : p.kind === "string" ? "''" : "$$"))
    .join("");
  const flat = rest.map((p) => (p.kind === "body" ? "$$" : p.text)).join("");
  const again =
    /\b(set|reset)\b[^;]*\bhq\.all_brains\b/i.test(bare) ||
    /\b(reset|discard)\s+all\b/i.test(bare) ||
    /set_config\s*\(\s*'hq\.all_brains'/i.test(flat);
  return again ? named : [];
}

export const LOCK_WAIT_MS = 30_000;

/**
 * Takes the runner's lock, or gives up after "waitMs". Any account that can connect can take
 * the same lock and hold it, so the runner must not wait for ever. It says who holds it.
 */
async function takeLock(client: pg.Client, waitMs: number): Promise<void> {
  const started = Date.now();
  for (;;) {
    const got = await client.query<{ got: boolean }>(
      "select pg_try_advisory_xact_lock($1) as got",
      [LOCK],
    );
    if (got.rows[0]?.got) return;
    if (Date.now() - started >= waitMs) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const holders = await client.query<{ pid: number; account: string | null; since: string | null }>(
    `select l.pid, a.usename as account, a.backend_start::text as since
       from pg_locks l left join pg_stat_activity a on a.pid = l.pid
      where l.locktype = 'advisory' and l.granted
        and l.database = (select oid from pg_database where datname = current_database())
        and l.classid::bigint = ($1::bigint >> 32) and l.objid::bigint = ($1::bigint & 4294967295)
        and l.objsubid = 1`,
    [LOCK],
  );
  const who = holders.rows
    .map(
      (h) =>
        `pid ${h.pid}, account ${h.account ?? "unknown"}, connected since ${h.since ?? "unknown"}`,
    )
    .join("; ");
  throw new Error(
    `The migration lock was not free for ${Math.round(waitMs / 1000)} seconds. Nothing was applied. ` +
      `It is held by: ${who || "nobody the owner can see any more"}. ` +
      'If that is another "pnpm db:migrate", wait for it. If not, end that session ' +
      "(select pg_terminate_backend(<pid>), as its own account or the server's) and run this again.",
  );
}

/** Runs the work in one transaction, after taking the runner's lock. */
async function locked<T>(client: pg.Client, waitMs: number, work: () => Promise<T>): Promise<T> {
  await client.query("begin");
  try {
    await takeLock(client, waitMs);
    const result = await work();
    await client.query("commit");
    return result;
  } catch (cause) {
    await client.query("rollback");
    throw cause;
  }
}

export async function migrate(
  url: string,
  dir: string = MIGRATIONS_DIR,
  lockWaitMs: number = LOCK_WAIT_MS,
): Promise<MigrateResult> {
  return withClient(url, async (client) => {
    await locked(client, lockWaitMs, () =>
      client.query(`
        create table if not exists schema_migrations (
          name        text primary key,
          sha256      text not null,
          applied_at  timestamptz not null default now()
        )`),
    );

    const files = migrationFiles(dir);
    const known = await client.query<{ name: string }>("select name from schema_migrations");
    for (const { name } of known.rows) {
      if (!files.includes(name)) {
        throw new Error(`${name} was applied to this database but the file is gone.`);
      }
    }
    const done = new Set(known.rows.map((row) => row.name));
    const last = files.findLast((name) => done.has(name));
    const early = files.find((name) => !done.has(name) && last !== undefined && name < last);
    if (early) {
      throw new Error(
        `${early} sorts before ${last}, which is already applied. ` +
          "A new migration takes the next number after the last one.",
      );
    }

    const result: MigrateResult = { applied: [], skipped: [] };
    for (const name of files) {
      const sql = readFileSync(join(dir, name), "utf8");
      const sha256 = createHash("sha256").update(sql).digest("hex");
      const applied = await locked(client, lockWaitMs, async () => {
        // Looked up inside the lock: another runner may have applied it a moment ago.
        const before = await client.query<{ sha256: string }>(
          "select sha256 from schema_migrations where name = $1",
          [name],
        );
        const row = before.rows[0];
        if (row) {
          if (row.sha256 !== sha256) {
            throw new Error(
              `${name} changed after it was applied. Never edit an old migration: add a new one.`,
            );
          }
          return false;
        }
        // Sealed tables are the ones whose row rules are forced on their owner.
        const sealed = await client.query<{ name: string }>(
          `select c.relname as name from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
              and c.relrowsecurity and c.relforcerowsecurity`,
        );
        const unsaid = unsaidSealedChanges(
          sql,
          sealed.rows.map((r) => r.name),
        );
        if (unsaid.length > 0) {
          throw new Error(
            `${name} names a sealed table (${unsaid.join(", ")}). Its first statement must be ` +
              `"set local hq.all_brains = 'on';", and nothing after it may set that again. ` +
              "Without the line the owner of the tables sees no row there, and a change " +
              'would do nothing. See docs/contracts/data.md, "The owner, migrations and dumps".',
          );
        }
        // The transaction's number before and after: it changes when the file ends the
        // transaction itself. Then the file did not run as one piece and nothing can undo it.
        const xact = "select pg_current_xact_id()::text as id";
        const opened = (await client.query<{ id: string }>(xact)).rows[0]?.id;
        const failure = await client.query(sql).then(
          () => undefined,
          (cause: unknown) => ({ cause }),
        );
        // After a failure inside the transaction this question is refused too: then the
        // file never left the transaction, and the number counts as unchanged.
        const closed = await client.query<{ id: string }>(xact).then(
          (asked) => asked.rows[0]?.id,
          () => opened,
        );
        if (closed !== opened) {
          throw new Error(
            `${name} ended its own transaction: it has a "commit" or a "rollback" in it. ` +
              "The runner wraps each file in one transaction, so take those lines out. " +
              "What the file did before that line may now be in the database. It is not " +
              "recorded as applied: look at the database before you run it again.",
          );
        }
        if (failure) {
          const { cause } = failure;
          const why = cause instanceof Error ? cause.message : String(cause);
          throw new Error(`${name} failed and was rolled back: ${why}`, { cause });
        }
        await client.query("insert into schema_migrations (name, sha256) values ($1, $2)", [
          name,
          sha256,
        ]);
        return true;
      });
      (applied ? result.applied : result.skipped).push(name);
    }
    return result;
  });
}
