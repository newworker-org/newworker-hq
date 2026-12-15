// pnpm file:totals [--brain <slug>]  -  the repair of the running totals of files (Dosyalar, migration 0089;
// docs/contracts/data.md "Running totals of files", "Drift and repair").
//
// Works every row of `file_total` of a Brain (or of every Brain) out again from the records, their passages, their
// parts and their Reader tasks, and replaces the rows, in one transaction, as the owner (DATABASE_URL) with
// hq.all_brains on. Run it once after migration 0089 (the table starts empty), after every restore of the database
// or of a Brain, and whenever the totals are thought to have drifted. Prints counts only, never a name.

import { rebuildFileTotals } from "../services/access/src/data/file-totals.js";
import { databaseUrl, withClient } from "./lib/db.js";

const argv = process.argv.slice(2);
const slug = argv[0] === "--brain" ? argv[1] : undefined;
if (!(argv.length === 0 || (argv.length === 2 && slug && !slug.startsWith("--")))) {
  console.error("Use: pnpm file:totals [--brain <slug>]");
  process.exit(2);
}

await withClient(databaseUrl(), async (client) => {
  await client.query("begin");
  try {
    await client.query("select set_config('hq.all_brains', 'on', true)");
    let brainId: string | null = null;
    if (slug) {
      const found = await client.query<{ id: string }>(
        "select id::text from public.brain where slug = $1",
        [slug],
      );
      brainId = found.rows[0]?.id ?? null;
      if (!brainId) {
        console.error(`There is no Brain "${slug}".`);
        await client.query("rollback");
        process.exit(2);
      }
    }
    const tx = {
      query: async (sql: string, values?: unknown[]) => (await client.query(sql, values)).rows,
    };
    const n = await rebuildFileTotals(tx, brainId);
    await client.query("commit");
    console.log(`file:totals: ${n.brains} Brains, ${n.rows} rows, ${n.files} files counted`);
  } catch (e) {
    await client.query("rollback");
    throw e;
  }
});
