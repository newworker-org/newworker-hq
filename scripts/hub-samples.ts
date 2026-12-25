// pnpm hub:samples  -  loads the two invented customers of the hub into the database in DATABASE_URL, on this machine only.
//
// Again without harm: a customer that is there stays as it is, with the dates it was loaded with. "pnpm db:reset" and this
// again gives a fresh one. What the files are: scripts/lib/hub-samples.ts.

import { databaseUrl, printable } from "./lib/db.js";
import { loadHubSamples } from "./lib/hub-samples.js";
import { isLocalDatabase } from "./lib/logins.js";

const url = databaseUrl();
if (!isLocalDatabase(url) || process.env.HQ_ENV?.trim() === "production") {
  console.error(
    "hub:samples: the customers are invented, so they go only into a database on this machine.",
  );
  process.exit(1);
}
const { loaded, alreadyThere } = await loadHubSamples(url);
for (const name of loaded) console.log(`hub:samples: loaded ${name}`);
for (const name of alreadyThere)
  console.log(`hub:samples: ${name} is there already, left as it is`);
console.log(`hub:samples: done (${printable(url)})`);
