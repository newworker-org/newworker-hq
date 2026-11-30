// pnpm exec tsx scripts/meaning-index.ts <brain-slug>
//
// Makes one Brain's own meaning index on passages (task B2: above 20,000 passages the meaning search uses it).
// It signs in as the OWNER (DATABASE_URL), because a schema object is made outside db/migrations for now (the
// review of B2 asks for a ruling in docs/contracts). A partial index "where brain_id = <this Brain>", on the
// vectors as 16-bit numbers (halfvec), named by the Brain's id. The id is a uuid read from the database and is
// quoted by the driver: this statement takes no parameters (CLAUDE.md, rule 5). It runs outside a transaction.
// Safe to repeat: an index that exists is left as it is.

import pg from "pg";
import { MEANING_INDEX_CAST, meaningIndexName } from "../services/access/src/data/passages.js";

const slug = process.argv[2];
const url = process.env.DATABASE_URL?.trim();
if (!slug || !url) {
  console.log("Use: DATABASE_URL=<owner url> pnpm exec tsx scripts/meaning-index.ts <brain-slug>");
  process.exit(2);
}
const c = new pg.Client({ connectionString: url });
await c.connect();
try {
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
    console.log(`There is no Brain "${slug}".`);
    process.exit(1);
  }
  const name = meaningIndexName(brain.id);
  const has = await c.query("select 1 from pg_class where relname = $1 and relkind = 'i'", [name]);
  if (has.rowCount) {
    console.log(`${name} exists already. Nothing was done.`);
  } else {
    const t0 = Date.now();
    await c.query("set maintenance_work_mem = '2GB'");
    await c.query("set max_parallel_maintenance_workers = 3");
    await c.query(
      `create index ${c.escapeIdentifier(name)} on passage using hnsw ((meaning::${MEANING_INDEX_CAST}) halfvec_cosine_ops) where brain_id = ${c.escapeLiteral(brain.id)}`,
    );
    console.log(
      `${name} made over ${brain.n} passages in ${Math.round((Date.now() - t0) / 1000)} s.`,
    );
  }
} finally {
  await c.end();
}
