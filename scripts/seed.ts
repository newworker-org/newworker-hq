// pnpm db:seed  -  loads config/ into the database in DATABASE_URL and makes the own Brain.
// pnpm db:seed --overwrite  -  also resets model routes and budgets to the files.

import { databaseUrl, printable } from "./lib/db.js";
import { seedHubTemplates } from "./lib/hub-templates.js";
import { seed } from "./lib/seed.js";

const overwrite = process.argv.includes("--overwrite");
const url = databaseUrl();
const n = await seed(url, { overwrite });
console.log(
  `seed: ${n.section} sections, ${n.question} questions, ${n.thing_type} thing types, ${n.model_route} model routes, ` +
    `${n.model_price} prices, ${n.budget} budgets, ${n.own_brain} own Brain (${printable(url)})`,
);
const templates = await seedHubTemplates(url);
console.log(`seed: ${templates} templates of a plan added, the others were there`);
if (!overwrite) {
  console.log(
    "seed: routes and budgets already in the database were kept. --overwrite resets them.",
  );
}
