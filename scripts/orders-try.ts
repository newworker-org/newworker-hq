// The small paid try, on the test copy's database (docs/test-copy.md): two real models read a page that gives orders. Run by
// .github/workflows/test-copy-orders.yml, after the look at the five keys:
//   pnpm exec tsx scripts/orders-try.ts
//
// It costs money: at most what scripts/lib/orders-try.ts says for one try, counted in the copy like every other call.
//
// THE LOG IS PUBLIC: numbers and our own words, never a name, an address or what a model said.
//
// Exit status: 0 it holds, 1 it doesn't or could not be tried.

import { customers } from "../services/access/src/data/customer/index.js";
import { createData } from "../services/access/src/data/index.js";
import { createModel } from "../services/access/src/model/index.js";
import { readMonthZone } from "../services/access/src/model/month-zone.js";
import { realProvider } from "../services/access/src/model/real.js";
import { nodeClock, nodePool } from "../services/access/src/platform/node.js";
import { loginUrls } from "./lib/logins.js";
import { told, tryPage } from "./lib/orders-try.js";
import { PEOPLE, passwords, Stop } from "./lib/test-copy.js";
import { lookAt, MARK } from "./lib/test-copy-keys.js";

const say = (line: string) => console.log(line);
function need(name: "TEST_DATABASE_URL" | "TEST_ANTHROPIC_API_KEY"): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Stop(`${name} is not there`);
  if (process.env.GITHUB_ACTIONS) say(`::add-mask::${value}`);
  return value;
}

async function main(): Promise<number> {
  const owner = need("TEST_DATABASE_URL");
  const key = need("TEST_ANTHROPIC_API_KEY");
  const { tables, mark } = await lookAt(owner);
  if (tables === 0 || mark !== MARK)
    throw new Stop("This database is not the test copy's, or the copy was never put online");

  const pool = nodePool(loginUrls(owner, passwords(owner)).ACCESS_DATABASE_URL, () => {});
  try {
    await createData(pool).checkLogin();
    const provider = realProvider(key);
    const monthZone = readMonthZone();
    const tried = await tryPage({
      ...{ db: customers(pool, nodeClock), clock: nodeClock, us: PEOPLE.robot },
      modelOf: (data, signal) =>
        createModel({
          ...{ data, signal, provider, monthZone, clock: nodeClock, totalNeeded: true },
          // The agents of a customer's team have no worker card, and the log is public.
          ...{ cards: { get: async () => null }, log: () => {} },
        }),
    });
    const { status, lines } = told(tried);
    for (const line of lines) say(line);
    return status;
  } finally {
    await pool.end();
  }
}

main().then(
  (status) => process.exit(status),
  (cause: unknown) => {
    // Only our own words. Another error's may hold an address or a name.
    say(`wrong ${cause instanceof Stop ? cause.message : "The try broke in a way nobody planned"}`);
    process.exit(1);
  },
);
