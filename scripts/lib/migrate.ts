// The migration runner. Applies db/migrations/*.sql in name order, each file in one
// transaction, and writes each applied file into schema_migrations.
// Safe to run again: applied files are skipped.
// Safe to run from two places at once: each transaction takes a lock first. The lock lasts
// only for that transaction, so the runner also works through a connection pooler.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { REPO_ROOT } from "./config.js";
import { withClient } from "./db.js";

export const MIGRATIONS_DIR = join(REPO_ROOT, "db", "migrations");
const LOCK = 4_815_162_342; // any fixed number: one runner at a time per database

export type MigrateResult = { applied: string[]; skipped: string[] };

export function migrationFiles(dir: string = MIGRATIONS_DIR): string[] {
  return readdirSync(dir)
    .filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))
    .sort();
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
        try {
          await client.query(sql);
        } catch (cause) {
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
