// pnpm exec tsx scripts/wipe.ts <step>  -  the wipe to day 0 (board W1), run by .github/workflows/wipe.yml.
//
//   count     read only: how many rows each table would lose, what stays, and how many kept files lie under
//             "brains/" in the two buckets (when CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are given)
//   db        deletes every Brain and everything under it in DATABASE_URL (the owner), in one transaction, and
//             checks that nothing is left (scripts/lib/wipe.ts). Refused unless WIPE_CONFIRM is "WIPE"
//   files     deletes every object under "brains/" in hq-files and hq-copies (scripts/lib/wipe-files.ts).
//             Refused unless WIPE_CONFIRM is "WIPE". A copy still locked is counted, not a failure
//   check     after the seed: every planned table is empty but our own new Brain's shell, and what stays is there
//
// Prints counts and table names only, never a key, a name or a value: the repository's run logs are public.

import { databaseUrl, printable, withClient } from "./lib/db.js";
import { keptCounts, wipe, wipeCounts, wipePlan } from "./lib/wipe.js";
import { WIPE_BUCKETS, wipeBucket } from "./lib/wipe-files.js";

const step = process.argv[2];
const say = (line: string) => console.log(line);

function confirmed() {
  if (process.env.WIPE_CONFIRM !== "WIPE") {
    console.error(
      'The wipe is refused: type WIPE in the box "confirm" of the run. Nothing was changed.',
    );
    process.exit(1);
  }
}

async function files(remove: boolean) {
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim() ?? "";
  const account = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() ?? "";
  if (!token || !account) {
    if (remove) {
      console.error(
        "CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are needed to delete the kept files.",
      );
      process.exit(1);
    }
    say("files: not counted (no Cloudflare token given)");
    return;
  }
  let bad = 0;
  for (const bucket of WIPE_BUCKETS) {
    const n = await wipeBucket({ fetcher: fetch, token, account, bucket, remove });
    say(
      remove
        ? `files: ${bucket} ${n.found} found, ${n.deleted} deleted, ${n.locked} locked, ${n.failed} failed`
        : `files: ${bucket} ${n.found} under brains/`,
    );
    bad += n.failed;
  }
  if (bad > 0) {
    console.error(
      `${bad} files were not deleted. Run the wipe again with "files" only; it deletes what is left.`,
    );
    process.exit(1);
  }
}

const url = databaseUrl();

switch (step) {
  case "count": {
    await withClient(url, async (client) => {
      await client.query("begin read only");
      await client.query("select set_config('hq.all_brains', 'on', true)");
      const plan = await wipePlan(client);
      const counts = await wipeCounts(client, plan);
      const total = [...counts.values()].reduce((a, b) => a + b, 0);
      for (const [t, n] of counts) if (n > 0) say(`would delete: ${t} ${n}`);
      say(
        `would delete: ${total} rows in ${plan.length} tables (${printable(url).replace(/^.*@/, "")})`,
      );
      for (const [t, n] of await keptCounts(client)) say(`stays: ${t} ${n}`);
      await client.query("rollback");
    });
    await files(false);
    break;
  }
  case "db": {
    confirmed();
    await withClient(url, async (client) => {
      const gone = await wipe(client, say);
      const total = [...gone.values()].reduce((a, b) => a + b, 0);
      say(`wipe: ${total} rows deleted, every Brain gone; checked zero before the commit`);
      await client.query("begin read only");
      await client.query("select set_config('hq.all_brains', 'on', true)");
      for (const [t, n] of await keptCounts(client)) say(`stays: ${t} ${n}`);
      await client.query("rollback");
    });
    break;
  }
  case "files": {
    confirmed();
    await files(true);
    break;
  }
  case "check": {
    await withClient(url, async (client) => {
      await client.query("begin read only");
      await client.query("select set_config('hq.all_brains', 'on', true)");
      const plan = await wipePlan(client);
      const counts = await wipeCounts(client, plan);
      // The seed makes our own Brain again: its row, its package and, per migration, what a new Brain starts with.
      const own = await client.query<{ n: string; others: string }>(
        `select (select count(*) from public.brain where kind = 'own')::text as n,
                (select count(*) from public.brain where kind <> 'own')::text as others`,
      );
      const left = [...counts].filter(([, n]) => n > 0);
      for (const [t, n] of left) say(`after the seed: ${t} ${n}`);
      say(`after the seed: ${own.rows[0]?.n} own Brain, ${own.rows[0]?.others} other Brains`);
      for (const [t, n] of await keptCounts(client)) say(`stays: ${t} ${n}`);
      await client.query("rollback");
      if (own.rows[0]?.n !== "1" || own.rows[0]?.others !== "0") {
        console.error("After the seed there must be our own Brain and no other.");
        process.exit(1);
      }
    });
    break;
  }
  default:
    console.error("usage: tsx scripts/wipe.ts count|db|files|check");
    process.exit(2);
}
