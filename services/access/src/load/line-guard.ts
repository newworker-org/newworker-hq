// A whole swap of meanings with the line of context (task S3) is a tool for a test copy. The Brain keeps no mark of
// which build made a meaning (that needs a migration), so on a product Brain it would mix old and new. Every command
// with --line therefore needs --test-copy <database name>, and the name must be the database it is signed in to.

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { readShare } from "./shares.js";

/** The sentence that refuses, or null when "--test-copy <db>" names the database the pool is signed in to. */
export async function lineRefusal(
  testCopy: string | null,
  pool: { query: (sql: string) => Promise<{ rows: { db: string }[] }> },
): Promise<string | null> {
  if (!testCopy) {
    return "--line works on a test copy only: add --test-copy <the database's name>. Nothing was done.";
  }
  const got = await pool.query("select current_database() as db");
  const db = got.rows[0]?.db ?? "";
  return db === testCopy
    ? null
    : `--test-copy says "${testCopy}" but this login is signed in to "${db}". Nothing was done.`;
}

/** The sentence that refuses when a share to be imported was not made with the text build asked, else null. */
export function textBuildRefusal(
  dir: string,
  expected: string | undefined,
  only: string[],
): string | null {
  const folder = join(dir, "shares");
  let files: string[] = [];
  try {
    files = readdirSync(folder).filter((f) => /^share-\d{3,}\.jsonl$/.test(f));
  } catch {
    return null;
  }
  for (const f of files) {
    if (only.length > 0 && !only.includes(f.replace(/\.jsonl$/, ""))) continue;
    const got = readShare(join(folder, f)).header.textBuild;
    if (got !== expected)
      return `${f} was made with text build "${got ?? "none"}", this import is for "${expected ?? "none"}". Nothing was done.`;
  }
  return null;
}
