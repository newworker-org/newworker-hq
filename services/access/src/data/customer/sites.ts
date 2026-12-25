// The sites whose terms somebody read. The terms bind us, whoever we work for, so the list is one for all teams and names
// no customer. Never changed: each load is a row, and the newest counts.

import { type SourcesFile, sourcesFaults } from "../../customer/forms.js";
import type { DbPool } from "../../platform/types.js";
import { sha256 } from "../../sha256.js";
import { type Tx, workAgain } from "../tx.js";
import { everyCustomer, inCustomer, refuse } from "./tx.js";

export type NewSites = { file: SourcesFile; who: string };

export async function loadSites(pool: DbPool, { file, who }: NewSites) {
  if (!who.startsWith("ours:")) refuse("The list of sites is loaded by one of us: --by ours:<id>");
  const own: string[] = [];
  for (const id of await everyCustomer(pool)) {
    const rows = await inCustomer(pool, id, null, (tx) =>
      tx.query<{ site: string }>("select site from customer where site is not null"),
    );
    own.push(...rows.map((r) => r.site));
  }
  const faults = sourcesFaults(file, own);
  if (faults.length > 0) refuse(...faults);

  const text = JSON.stringify(file);
  const sha = await sha256(text);
  return workAgain(pool, async (tx) => {
    // Two lists at the same moment get two numbers.
    await tx.query("select pg_advisory_xact_lock(hashtextextended('site_list', 0))");
    const known = await tx.query("select 1 where customer_who_exists($1, null)", [who]);
    if (known.length === 0) refuse("--by: nobody of ours has this id");
    const last = await newestSites(tx);
    if (last?.sha256 === sha) return { id: last.id, n: last.n, added: false };
    await tx.query("select set_config('hq.customer_who', $1, true)", [who]);
    const n = (last?.n ?? 0) + 1;
    const rows = await tx.query<{ id: string }>(
      "insert into site_list (n, sha256, file) values ($1, $2, $3::jsonb) returning id::text",
      [n, sha, text],
    );
    return { id: rows[0]?.id ?? refuse("The list was not written"), n, added: true };
  });
}

/** The list that counts, or null before the first one. */
export async function newestSites(tx: Tx) {
  const rows = await tx.query<{ id: string; n: number; sha256: string; file: SourcesFile }>(
    "select id::text, n, sha256, file from site_list order by n desc limit 1",
  );
  return rows[0] ?? null;
}
