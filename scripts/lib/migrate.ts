// The migration runner. Applies db/migrations/*.sql in name order, each file in one
// transaction, and writes each applied file into schema_migrations.
// Safe to run again: applied files are skipped.
// Safe to run from two places at once: each transaction takes a lock first. The lock lasts
// only for that transaction, so the runner also works through a connection pooler.
//
// What it refuses, with the file's name:
//   - a .sql file whose name is not four digits, an underscore and a short name
//   - two files with the same number
//   - a new file that sorts before one already applied
//   - a file that was edited after it was applied, or that is gone
//   - a file that ends the transaction itself ("commit" or "rollback" in it)
//   - a file that changes rows of a sealed table without "set local hq.all_brains = 'on'".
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

const SAYS_ALL_BRAINS = /set\s+local\s+hq\.all_brains\s*(=|to)\s*'on'/i;

/**
 * The sealed tables that the file changes rows of without saying "set local hq.all_brains = 'on'".
 * It reads the words of the file, with comments taken out, so it can be wrong in one way only:
 * it may name a table that the file changes inside a function. Adding the line costs nothing.
 */
export function unsaidSealedChanges(sql: string, sealed: string[]): string[] {
  const words = sql.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  if (SAYS_ALL_BRAINS.test(words)) return [];
  return sealed.filter((table) =>
    new RegExp(
      `\\b(update|delete\\s+from|insert\\s+into|merge\\s+into|copy)\\s+(only\\s+)?(public\\.)?"?${table}"?(?![\\w"])`,
      "i",
    ).test(words),
  );
}

/** Runs the work in one transaction, after taking the runner's lock. */
async function locked<T>(client: pg.Client, work: () => Promise<T>): Promise<T> {
  await client.query("begin");
  try {
    await client.query("select pg_advisory_xact_lock($1)", [LOCK]);
    const result = await work();
    await client.query("commit");
    return result;
  } catch (cause) {
    await client.query("rollback");
    throw cause;
  }
}

export async function migrate(url: string, dir: string = MIGRATIONS_DIR): Promise<MigrateResult> {
  return withClient(url, async (client) => {
    await locked(client, () =>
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
      const applied = await locked(client, async () => {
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
            `${name} changes rows of a sealed table (${unsaid.join(", ")}) and does not say ` +
              `"set local hq.all_brains = 'on';" first. Without that line the owner of the ` +
              "tables sees no row there, and the change would do nothing. " +
              'See docs/contracts/data.md, "The owner and migrations".',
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
