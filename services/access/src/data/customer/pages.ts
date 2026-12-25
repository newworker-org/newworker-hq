// The pages a case read, and which sites it may open (docs/page-reader.md; migration 0100).
//
// A page's words are somebody else's: they go after some days, and its address, title, day and fingerprint stay. A site
// nobody has read the terms of belongs to the first brand that opens it, whoever's customer that brand is.

import { type AskedPage, type ShutSite, shutSites } from "../../customer/shut-sites.js";
import { bareHost, type Doors, doorOf } from "../../pages/doors.js";
import type { Look } from "../../pages/types.js";
import type { DbPool } from "../../platform/types.js";
import { sha256 } from "../../sha256.js";
import { type Tx, workAgain } from "../tx.js";
import { newestVersion } from "./customer.js";
import { kept, keptAll } from "./kept.js";
import { caseOfMine, forgetTalks, type RunHeld } from "./runs.js";
import { newestSites, termsLines, termsOf } from "./sites.js";
import { type CustomerTx, everyCustomer, inCustomer, refuse } from "./tx.js";

/**
 * The sites a case may open, as they stand now, and the list they came from. "termsDays": the lines a program wrote count
 * for so many days. Left out, only those of people count.
 */
export async function linesOf(tx: CustomerTx, caseId: string, termsDays?: number) {
  const rows = await tx.query<{ product: string; address: string | null; site: string | null }>(
    `select c.product_id::text as product, c.address, u.site
       from customer_case c join customer u on u.id = c.customer_id where c.id = $1`,
    [caseId],
  );
  const c = rows[0] ?? refuse(`There is no such case: ${caseId}`);
  const { file } = await newestVersion(tx, c.product);
  const list = await newestSites(tx);
  const brand = c.address === null ? null : URL.parse(c.address)?.hostname;
  return {
    listId: list?.id ?? null,
    closed: file.team.closed_hosts,
    sites: (list?.file.sources ?? []).map(({ host, verdict }) => ({ host, verdict })),
    read: termsDays === undefined ? [] : await termsLines(tx, termsDays),
    own: [brand, c.site].filter((h) => typeof h === "string"),
  };
}

/** The sites this case was kept out of, and what stands in their terms (src/customer/shut-sites.ts). */
export async function shutFor(tx: CustomerTx, caseId: string): Promise<ShutSite[]> {
  const pages = await tx.query<AskedPage>(
    "select address, final_address as final, opened, why from case_page where case_id = $1 order by at, id",
    [caseId],
  );
  const [c] = await tx.query<{ address: string | null; product: string; ran: boolean }>(
    `select address, product_id::text as product, exists (select 1 from case_run where case_id = $1) as ran
       from customer_case where id = $1`,
    [caseId],
  );
  if (!c) return refuse(`There is no such case: ${caseId}`);
  const brand = c.ran && c.address !== null ? URL.parse(c.address)?.hostname : undefined;
  const hosts = pages.flatMap((p) => URL.parse(p.final ?? p.address)?.hostname ?? []);
  const own = brand ? [brand] : [];
  return shutSites(pages, {
    closed: (await newestVersion(tx, c.product)).file.team.closed_hosts,
    sites: (await newestSites(tx))?.file.sources ?? [],
    read: await termsOf(tx, [...new Set([...own, ...hosts].map(bareHost))]),
    own,
  });
}

/** Whether this case is the first to open a site without a line. A yes is kept, a no is counted. */
export function firstOn(pool: DbPool, caseId: string, host: string): Promise<boolean> {
  return workAgain(pool, async (tx) => {
    // One at a time: a site and the one above it are two rows of one house.
    await tx.query("select pg_advisory_xact_lock(hashtextextended('site_first', 0))");
    const others = await tx.query(
      `update site_first set wanted = wanted + 1
        where case_id <> $2 and (host = $1 or right(host, length($1) + 1) = '.' || $1 or right($1, length(host) + 1) = '.' || host)
       returning host`,
      [host, caseId],
    );
    if (others.length > 0) return false;
    await tx.query(
      "insert into site_first (host, case_id) values ($1, $2) on conflict (host) do nothing",
      [host, caseId],
    );
    return true;
  });
}

/** The sites opened for one brand that nobody has read the terms of yet. What a second brand wanted comes first. */
export function sitesToRead(pool: DbPool) {
  return workAgain(pool, async (tx: Tx) => {
    const sites = (await newestSites(tx))?.file.sources ?? [];
    const rows = await tx.query<{ host: string; opened_on: string; wanted: number }>(
      `select host, to_char(at at time zone 'UTC', 'YYYY-MM-DD') as opened_on, wanted
         from site_first order by wanted desc, at, host`,
    );
    return rows.filter((r) => doorOf(r.host, { closed: [], sites, own: [] }) === "unread");
  });
}

// ---------- the pages ----------
const isAddress = (a: string | undefined): a is string =>
  a !== undefined && /^https?:\/\//.test(a) && URL.canParse(a) && a.length <= 2000;
/** The day a page gives for itself, as it wrote it. Null when there is no such day. */
function dayOf(date: string | null): string | null {
  const day = /^\d{4}-\d\d-\d\d/.exec(date ?? "")?.[0];
  const at = day === undefined ? null : new Date(`${day}T00:00:00Z`);
  return at && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(day ?? "")
    ? (day ?? null)
    : null;
}

export type ReadPage = {
  caseId: string;
  /** The agent that asked for it. */
  who: string;
  look: Look;
  listId?: string | null;
  /** The run it was read in, by the runner that has it. */
  run?: RunHeld | null;
};
/**
 * Keeps what the reader said of one page. Null for what is no address: those may be anybody's words. A page of a run
 * that was taken from its runner meanwhile leaves only the site it was on: its words may be those of somebody erased.
 */
export async function keepPage(tx: CustomerTx, p: ReadPage): Promise<string | null> {
  const { look } = p;
  if (!isAddress(look.address)) return null;
  const mine = !p.run || (await caseOfMine(tx, p.run)) === p.caseId;
  const seen = look.opened === "content" || look.opened === "part" ? look : null;
  const text = seen && kept(seen.text);
  const beside =
    seen &&
    keptAll({
      ...{ menu: seen.menu, links: seen.links, channels: seen.channels, films: seen.films },
      unseen: seen.unseen,
      ...{ pictures: seen.pictures, changed: seen.changed },
    });
  const final = mine && "final" in look && isAddress(look.final) ? look.final : null;
  const rows = await tx.query<{ id: string }>(
    `insert into case_page (customer_id, case_id, address, opened, why, status, final_address, title, page_day, text, beside, sha256, list_id, run_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11::jsonb, $12, $13, $14) returning id::text`,
    [
      ...[tx.customerId, p.caseId],
      ...[mine ? look.address : `${new URL(look.address).origin}/`, look.opened],
      ...["why" in look ? look.why : null, "status" in look ? look.status : null, final],
      ...(mine && seen
        ? [
            kept(seen.title.slice(0, 300)).trim() || null,
            dayOf(seen.date),
            text,
            JSON.stringify(beside),
          ]
        : [null, null, null, null]),
      ...[text === null ? null : await sha256(text), p.listId ?? null, p.run?.id ?? null],
    ],
  );
  return rows[0]?.id ?? refuse("The page was not kept");
}

/** All words we kept of a page: its text first, then its title and what stands beside it. Null when they are gone. */
export async function wordsOf(tx: CustomerTx, pageId: string): Promise<string[] | null> {
  const rows = await tx.query<{ text: string | null; title: string | null; beside: unknown }>(
    "select text, title, beside from case_page where id = $1",
    [pageId],
  );
  const p = rows[0];
  if (!p || p.text === null) return null;
  const all = (value: unknown): string[] =>
    typeof value === "string"
      ? [value]
      : value !== null && typeof value === "object"
        ? Object.values(value).flatMap(all)
        : [];
  return [p.text, ...all([p.title, p.beside])];
}

/** What the link to this address says, on the page of this run that was read last and has one. Null: none has. */
export async function linkWords(
  tx: CustomerTx,
  runId: string,
  address: string,
): Promise<string | null> {
  const rows = await tx.query<{ words: string }>(
    `select l ->> 'words' as words
       from case_page p, jsonb_array_elements((p.beside -> 'links') || (p.beside -> 'menu')) l
      where p.run_id = $1 and p.beside is not null and l ->> 'address' = $2 and l ->> 'words' <> ''
      order by p.at desc, p.id limit 1`,
    [runId, address],
  );
  return rows[0]?.words ?? null;
}

/**
 * Deletes the words of every page read that many days ago or earlier, and what was said in every run then, because a page
 * may stand in it. One line in the log for each case. Answers how many pages.
 */
export async function forgetPages(pool: DbPool, days: number, now: Date): Promise<number> {
  let all = 0;
  for (const id of await everyCustomer(pool))
    all += await inCustomer(pool, id, "rule:page_words", async (tx) => {
      const rows = await tx.query<{ n: number }>(
        `with gone as (
           update case_page set text = null, beside = null
            where text is not null and at <= $1::timestamptz - make_interval(days => $2) returning case_id),
         line as (
           insert into customer_log (customer_id, act, object, case_id, result)
           select $3, 'erased', 'page', case_id, $4 from gone group by case_id)
         select count(*)::int as n from gone`,
        [now.toISOString(), days, tx.customerId, `after_${days}_days`],
      );
      await forgetTalks(tx, days, now);
      return rows[0]?.n ?? 0;
    });
  return all;
}
