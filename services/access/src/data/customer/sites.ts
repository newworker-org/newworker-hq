// The sites whose terms somebody read. The terms bind us, whoever we work for, so the list is one for all teams and names
// no customer. Never changed: each load is a row, and the newest counts.

import { type SourcesFile, sourcesFaults } from "../../customer/forms.js";
import type { ReadLine } from "../../customer/shut-sites.js";
import type { TermsLine } from "../../pages/types.js";
import type { DbPool } from "../../platform/types.js";
import { sha256 } from "../../sha256.js";
import type { Tx } from "../tx.js";
import { asWriter, everyCustomer, inCustomer, refuse } from "./tx.js";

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
  return asWriter(pool, who, async (tx) => {
    // Two lists at the same moment get two numbers.
    await tx.query("select pg_advisory_xact_lock(hashtextextended('site_list', 0))");
    const known = await tx.query("select 1 where customer_who_exists($1, null)", [who]);
    if (known.length === 0) refuse("--by: nobody of ours has this id");
    const last = await newestSites(tx);
    if (last?.sha256 === sha) return { id: last.id, n: last.n, added: false };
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

// ---------- what a program read ----------
/** The one who writes them. */
export const TERMS_READER = "rule:site_terms";

/** The lines a program wrote in the last so many days, the newest of each site. */
export const termsLines = (tx: Tx, days: number) =>
  tx.query<{ host: string; verdict: TermsLine["verdict"] }>(
    `select distinct on (host) host, verdict from site_terms
      where at > clock_timestamp() - make_interval(days => $1) order by host, at desc, id`,
    [days],
  );

/** The newest line a program wrote on each of these hosts or a site above it, however old: the page of a case tells of it. */
export const termsOf = (tx: Tx, hosts: readonly string[]) =>
  tx.query<ReadLine>(
    `select distinct on (host) host, verdict, why, address, sentence, to_char(at at time zone 'UTC', 'YYYY-MM-DD') as day
       from site_terms where host = any($1) or exists (select 1 from unnest($1::text[]) h where right(h, length(host) + 1) = '.' || host)
      order by host, at desc, id`,
    [hosts],
  );

export type NewTerms = {
  /** The site, and the one its home page leads to, when that has no line either. */
  hosts: readonly string[];
  line: TermsLine;
  /** Each page that was asked for, and how it opened. */
  looked: readonly { address: string; opened: string }[];
  /** The model that was asked. Null: code alone decided. */
  model: string | null;
};
export async function keepTerms(tx: Tx, t: NewTerms): Promise<void> {
  for (const host of t.hosts)
    await tx.query(
      `insert into site_terms (host, verdict, why, address, sentence, looked, model)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [
        ...[host, t.line.verdict, t.line.why, t.line.address, t.line.sentence],
        ...[JSON.stringify(t.looked), t.model],
      ],
    );
}
