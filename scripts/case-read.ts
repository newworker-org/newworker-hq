// pnpm case:read <file> --by <who>
//
// Puts a case that pnpm case:write wrote into the database of DATABASE_URL (the owner, see scripts/lib/case-read.ts). The
// customer must be there: pnpm customer:load. <who> is ours:<id>, the person who reads it back. It adds a case and never
// changes one. Prints an id and counts, never a name.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { readBack } from "./lib/case-read.js";
import { databaseUrl } from "./lib/db.js";

const { values, positionals } = parseArgs({
  options: { by: { type: "string" } },
  allowPositionals: true,
});
const [file, ...more] = positionals;
if (!file || more.length > 0 || !/^ours:[0-9a-f-]{36}$/.test(values.by ?? "")) {
  console.error("usage: pnpm case:read <file> --by ours:<id>");
  process.exit(2);
}
try {
  const c = await readBack(databaseUrl(), readFileSync(file, "utf8"), values.by ?? "");
  console.log(`case ${c.no}, ${c.id}: ${c.lines} log lines, ${c.versions} team versions added`);
  if (c.no !== c.was) console.log(`Number ${c.was} is taken here, so it is case ${c.no} now`);
  if (c.renumbered) console.log("Its team versions got the next free numbers here as well");
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exit(1);
}
