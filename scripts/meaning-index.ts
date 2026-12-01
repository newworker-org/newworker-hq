// pnpm exec tsx scripts/meaning-index.ts <brain-slug>
//
// Makes one Brain's own meaning index on passages (task B2: above 20,000 passages the meaning search uses it).
// It signs in as the OWNER (DATABASE_URL), because a schema object is made outside db/migrations for now (the
// review of B2 asks for a ruling in docs/contracts). A partial index "where brain_id = <this Brain>", on the
// vectors as 16-bit numbers (halfvec), named by the Brain's id. The id is a uuid read from the database and is
// quoted by the driver: this statement takes no parameters (CLAUDE.md, rule 5).
//
// It builds with CREATE INDEX CONCURRENTLY, so writes to passage (every Brain's) go on while it builds; that
// statement cannot run inside a transaction, and this script runs it on its own. A build that is cut leaves an
// INVALID index behind: the next run finds it (it needs indisvalid and indisready, as the search does), drops
// it (drop index concurrently) and builds again. Safe to repeat: a valid index is left as it is.
// HQ_INDEX_MEMORY (default 1GB) sets maintenance_work_mem for the build.

import pg from "pg";
import { MEANING_INDEX_CAST, meaningIndexName } from "../services/access/src/data/passages.js";

export type IndexResult = "made" | "exists" | "remade" | "no_brain";

/** Makes the Brain's meaning index with a client signed in as the owner. Answers what it did. */
export async function buildMeaningIndex(
  c: pg.Client,
  slug: string,
  say: (line: string) => void,
  memory = "1GB",
): Promise<IndexResult> {
  // The owner is held by the seal: say out loud that this statement may read every Brain.
  await c.query("begin");
  await c.query("set local hq.all_brains = 'on'");
  const found = await c.query<{ id: string; n: number }>(
    `select b.id::text, (select count(*)::int from passage p where p.brain_id = b.id) as n from brain b where b.slug = $1`,
    [slug],
  );
  await c.query("commit");
  const brain = found.rows[0];
  if (!brain) {
    say(`There is no Brain "${slug}".`);
    return "no_brain";
  }
  const name = meaningIndexName(brain.id);
  const has = await c.query<{ ok: boolean }>(
    `select (i.indisvalid and i.indisready) as ok
       from pg_class c join pg_index i on i.indexrelid = c.oid where c.relname = $1 and c.relkind = 'i'`,
    [name],
  );
  if (has.rows[0]?.ok === true) {
    say(`${name} exists already. Nothing was done.`);
    return "exists";
  }
  const leftover = has.rows.length > 0;
  if (leftover) {
    say(`${name} is there but not valid (a build was cut). Dropping it and building again.`);
    await c.query(`drop index concurrently if exists ${c.escapeIdentifier(name)}`);
  }
  const t0 = Date.now();
  await c.query("select set_config('maintenance_work_mem', $1, false)", [memory]);
  await c.query("set max_parallel_maintenance_workers = 3");
  await c.query(
    `create index concurrently if not exists ${c.escapeIdentifier(name)} on passage using hnsw ((meaning::${MEANING_INDEX_CAST}) halfvec_cosine_ops) where brain_id = ${c.escapeLiteral(brain.id)}`,
  );
  say(`${name} made over ${brain.n} passages in ${Math.round((Date.now() - t0) / 1000)} s.`);
  return leftover ? "remade" : "made";
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const slug = process.argv[2];
  const url = process.env.DATABASE_URL?.trim();
  if (!slug || !url) {
    console.log(
      "Use: DATABASE_URL=<owner url> pnpm exec tsx scripts/meaning-index.ts <brain-slug>",
    );
    process.exit(2);
  }
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const done = await buildMeaningIndex(
      c,
      slug,
      (l) => console.log(l),
      process.env.HQ_INDEX_MEMORY?.trim() || "1GB",
    );
    process.exit(done === "no_brain" ? 1 : 0);
  } finally {
    await c.end();
  }
}
