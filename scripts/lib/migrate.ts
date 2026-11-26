// The migration runner. Applies db/migrations/*.sql in name order, each file in one
// transaction, and writes each applied file into schema_migrations.
// Safe to run again: applied files are skipped. Safe to run from two places at once: it takes a lock.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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

export async function migrate(url: string, dir: string = MIGRATIONS_DIR): Promise<MigrateResult> {
  return withClient(url, async (client) => {
    await client.query("select pg_advisory_lock($1)", [LOCK]);
    await client.query(`
      create table if not exists schema_migrations (
        name        text primary key,
        sha256      text not null,
        applied_at  timestamptz not null default now()
      )`);
    const rows = await client.query<{ name: string; sha256: string }>(
      "select name, sha256 from schema_migrations",
    );
    const done = new Map(rows.rows.map((r) => [r.name, r.sha256]));
    const files = migrationFiles(dir);

    for (const name of done.keys()) {
      if (!files.includes(name)) {
        throw new Error(`${name} was applied to this database but the file is gone.`);
      }
    }

    const result: MigrateResult = { applied: [], skipped: [] };
    for (const name of files) {
      const sql = readFileSync(join(dir, name), "utf8");
      const sha256 = createHash("sha256").update(sql).digest("hex");
      const before = done.get(name);
      if (before !== undefined) {
        if (before !== sha256) {
          throw new Error(
            `${name} changed after it was applied. Never edit an old migration: add a new one.`,
          );
        }
        result.skipped.push(name);
        continue;
      }
      await client.query("begin");
      try {
        await client.query(sql);
        await client.query("insert into schema_migrations (name, sha256) values ($1, $2)", [
          name,
          sha256,
        ]);
        await client.query("commit");
      } catch (cause) {
        await client.query("rollback");
        const why = cause instanceof Error ? cause.message : String(cause);
        throw new Error(`${name} failed and was rolled back: ${why}`, { cause });
      }
      result.applied.push(name);
    }
    return result;
  });
}
