// "Bu mu?" (task R3.1; design page 1, part 4 step 1; ruling R1): a name and a site give the site's own card, or up to
// three candidates for a name alone. The service reads the company's own pages and makes at most one web search. It
// calls no model, so it spends no model money before the person confirms one.
//
// It never confirms by itself. "one" only when a site was given and carries the name typed (or no name was typed);
// a name alone always gives candidates to pick from, never one. A candidate found by a search must carry the name on
// its own front page, so a directory or a same-word site does not stand in for the company.

import type { IdentityCandidate, IdentityReply } from "@hq/contracts";
import type { SearchResult } from "../search/types.js";
import type { IdentityConfig } from "./config.js";
import { type Fetched, fetchPage, readable, type SiteFetch } from "./fetch-site.js";
import {
  carriesName,
  letterOf,
  nameWords,
  type PageRead,
  pickLegal,
  plain,
  readPage,
  sectorOf,
} from "./page.js";

export type DoorDeps = {
  config: IdentityConfig;
  fetch: SiteFetch;
  /** One priced web search, or null when none can be made here (no key). Null from it: the search failed. */
  search: ((query: string) => Promise<{ results: SearchResult[]; usd: number } | null>) | null;
  /** The Brain that already has this domain, if one does. */
  brainOfDomain: (domain: string) => Promise<{ slug: string; name: string } | null>;
  /** Today in yyyy-mm-dd: a page's dates are not after it. */
  today: string;
};

export type DoorInput = { name?: string | undefined; site?: string | undefined };

/** What reading one site gave: its front page and, when the front page has no legal name, a few of its own pages. */
type SiteRead = {
  domain: string;
  address: string;
  front: PageRead;
  legal: string | null;
  legalAt: string | null;
};

const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");
const within = (host: string, root: string) => host === root || host.endsWith(`.${root}`);
const cut = (s: string | null, n: number) =>
  s === null ? null : Array.from(s).slice(0, n).join("").trimEnd() || null;

async function readSite(
  start: string,
  deps: DoorDeps,
  robots: Map<string, Promise<string>>,
): Promise<SiteRead | null> {
  // A news site, a marketplace or a social page is never a company's own: typed, it is not read as one either.
  const asked = readable(start, deps.config);
  if (asked === null || deps.config.notOwnHosts.some((h) => within(bare(asked.hostname), h)))
    return null;
  const got: Fetched = await fetchPage(start, deps.config, deps.fetch, robots);
  if (!got.ok) return null;
  const front = readPage(got.html, got.address, deps.config, deps.today);
  let legal = pickLegal(front.legal);
  let legalAt = legal === null ? null : got.address;
  for (const link of front.legalLinks.slice(0, deps.config.morePages)) {
    if (legal !== null) break;
    const page = await fetchPage(link, deps.config, deps.fetch, robots);
    if (!page.ok) continue;
    const read = readPage(page.html, page.address, deps.config, deps.today);
    legal = pickLegal(read.legal);
    if (legal !== null) legalAt = page.address;
    if (front.since === null && read.since !== null) front.since = read.since;
    if (!front.units && read.units) front.units = true;
  }
  return {
    domain: bare(new URL(got.address).hostname),
    address: got.address,
    front,
    legal,
    legalAt,
  };
}

/** The host of a page outside the site that writes the legal name, from the search's results; null when none does. */
export function outsideOf(
  legal: string | null,
  domain: string,
  results: readonly SearchResult[],
  endings: readonly string[],
): string | null {
  if (legal === null) return null;
  const words = nameWords(legal, endings);
  // A one-word name ("Örnek A.Ş.") is too common to be confirmed by a search.
  if (words.length < 2) return null;
  const phrase = ` ${words.join(" ")} `;
  for (const r of results) {
    let host: string;
    try {
      host = bare(new URL(r.url).hostname);
    } catch {
      continue;
    }
    if (within(host, domain) || within(domain, host)) continue;
    const hay = ` ${plain(`${r.title} ${r.snippet ?? ""}`).replace(/[^a-z0-9]+/g, " ")} `;
    if (hay.includes(phrase)) return host;
  }
  return null;
}

async function candidateOf(
  site: SiteRead,
  typed: string | undefined,
  results: readonly SearchResult[],
  deps: DoorDeps,
): Promise<IdentityCandidate> {
  const { front } = site;
  const legal = cut(site.legal, 300);
  const fresh =
    front.newest !== null
      ? { date: front.newest, how: "date" as const }
      : front.copyright !== null
        ? { date: `${front.copyright}-01-01`, how: "year" as const }
        : null;
  const named =
    typed === undefined || typed.trim() === ""
      ? true
      : carriesName(
          typed,
          { domain: site.domain, title: front.title, name: front.name, legal, text: front.text },
          deps.config.legalEndings,
        );
  const unitsByName = legal !== null && /holding|grup|group/i.test(legal);
  return {
    domain: site.domain,
    address: site.address.slice(0, 600),
    title: cut(front.title, 200),
    name: cut(front.name, 200),
    sector: sectorOf(front.sectorText, deps.config.sectors),
    letter: letterOf(front.name, legal, front.title, site.domain),
    legal:
      legal === null || site.legalAt === null
        ? null
        : {
            name: legal,
            read_at: site.legalAt.slice(0, 600),
            outside: outsideOf(legal, site.domain, results, deps.config.legalEndings),
          },
    fresh,
    since: front.since,
    units: front.units || unitsByName,
    named,
    brain: await deps.brainOfDomain(site.domain),
  };
}

/** The candidates a search gives for a name: distinct own sites, in the search's order, whose front page carries it. */
async function fromSearch(
  typed: string,
  results: readonly SearchResult[],
  skip: string | null,
  room: number,
  deps: DoorDeps,
  robots: Map<string, Promise<string>>,
): Promise<IdentityCandidate[]> {
  const hosts: string[] = [];
  for (const r of results) {
    const url = readable(r.url, deps.config);
    if (url === null) continue;
    const host = bare(url.hostname);
    if (deps.config.notOwnHosts.some((h) => within(host, h))) continue;
    if (skip !== null && within(host, skip)) continue;
    if (!hosts.includes(host)) hosts.push(host);
    if (hosts.length >= room * 2) break;
  }
  const read = await Promise.all(hosts.map((h) => readSite(`https://${h}`, deps, robots)));
  const out: IdentityCandidate[] = [];
  for (const site of read) {
    if (site === null || out.length >= room) continue;
    const c = await candidateOf(site, typed, results, deps);
    if (c.named && !out.some((o) => o.domain === c.domain)) out.push(c);
  }
  return out;
}

export async function identify(input: DoorInput, deps: DoorDeps): Promise<IdentityReply> {
  const typed = input.name?.trim() || undefined;
  const given = input.site?.trim() || undefined;
  const robots = new Map<string, Promise<string>>();
  let usd = 0;
  let searched = false;
  const search = async (query: string): Promise<SearchResult[]> => {
    if (deps.search === null || searched) return [];
    searched = true;
    const answer = await deps.search(query);
    if (answer === null) return [];
    usd += answer.usd;
    return answer.results;
  };
  const reply = (
    found: IdentityReply["found"],
    candidates: IdentityCandidate[],
  ): IdentityReply => ({
    found: candidates.length === 0 ? "none" : found,
    candidates: candidates.slice(0, deps.config.candidates),
    searched,
    search_usd: usd,
  });

  const site = given === undefined ? null : await readSite(given, deps, robots);
  if (site !== null) {
    const named =
      typed === undefined ||
      carriesName(
        typed,
        {
          domain: site.domain,
          title: site.front.title,
          name: site.front.name,
          legal: site.legal,
          text: site.front.text,
        },
        deps.config.legalEndings,
      );
    if (named) {
      // The one search confirms the legal name outside the site.
      const results =
        site.legal !== null && nameWords(site.legal, deps.config.legalEndings).length >= 2
          ? await search(`"${site.legal}"`)
          : [];
      return reply("one", [await candidateOf(site, typed, results, deps)]);
    }
    // The site does not carry the name typed: it is shown, and so are the sites the name finds.
    const results = typed === undefined ? [] : await search(typed);
    const mine = await candidateOf(site, typed, results, deps);
    const more =
      typed === undefined
        ? []
        : await fromSearch(typed, results, site.domain, deps.config.candidates - 1, deps, robots);
    return reply("some", [mine, ...more]);
  }
  if (typed === undefined) return reply("none", []);
  const results = await search(typed);
  return reply(
    "some",
    await fromSearch(typed, results, null, deps.config.candidates, deps, robots),
  );
}
