// Reads what a site says of its terms, before a program reads anything else on it: its home page, its site map, and up to
// four pages that speak of terms. The page reader's rules hold for each of them, robots.txt first. What the words mean is
// not decided here (terms.ts, ../case-run/site.ts).

import { gunzipSync } from "node:zlib";
import { textOf } from "../identity/fetch-site.js";
import { bareHost, type Doors } from "./doors.js";
import type { Bring, See } from "./reader.js";
import { mapIn, mapsWorthAsking, type SiteMap, type TermsLink, termsLinksIn } from "./terms.js";
import type { Look, TermsSeen } from "./types.js";

const PAGES_MOST = 4;
/** How many maps are asked for: a shop has one for every thousand goods. */
const MAPS_MOST = 4;
/** What one map may hold once it is unpacked. */
const MAP_BYTES = 20_000_000;

type Reader = {
  bring: Bring;
  page: See<Look>;
  /** The maps that a site's robots.txt names. */
  mapsOf(origin: string): Promise<string[]>;
};

export async function readTerms(
  { bring, page, mapsOf }: Reader,
  address: string,
  doors: Doors,
  stopped?: AbortSignal,
): Promise<TermsSeen> {
  const links: TermsLink[] = [];
  const front: See<Look> = (got, url, there) => {
    const look = page(got, url, there);
    if (!(look instanceof URL) && got.file === undefined)
      links.push(
        ...termsLinksIn(textOf(got.body, got.headers["content-type"] ?? "text/html"), url),
      );
    return look;
  };
  const start = URL.parse(address);
  const home = await bring(start ? `${start.origin}/` : address, doors, front, stopped);
  if (home.opened === "shut" || home.opened === "refused" || home.opened === "failed")
    return { home, map: "part", pages: [] };

  const site = new URL(home.final);
  const maps = await readMaps(site);
  links.push(...maps.terms);
  const isAway = (l: TermsLink) =>
    Number(bareHost(new URL(l.address).hostname) !== bareHost(site.hostname));
  // A page of terms on another site may be the provider's of a form on this one. So its own come first.
  const wanted = links
    .toSorted((x, y) => isAway(x) - isAway(y) || x.rank - y.rank)
    .filter((l, i, all) => all.findIndex((x) => keyOf(x) === keyOf(l)) === i);
  const pages: Look[] = [];
  for (const { address } of wanted.filter((l) => l.rank < 4).slice(0, PAGES_MOST)) {
    if (stopped?.aborted) break;
    pages.push(await bring(address, doors, page, stopped));
  }
  // Another site's speaks of nothing here.
  const privacy = wanted.find((l) => l.rank >= 4 && !isAway(l));
  return {
    ...{ home, map: maps.seen, pages },
    ...(privacy ? { privacy: await bring(privacy.address, doors, page, stopped) } : {}),
  };

  async function readMaps(at: URL): Promise<{ seen: TermsSeen["map"]; terms: TermsLink[] }> {
    const { first: next, maybe } = mapsWorthAsking(await mapsOf(at.origin));
    if (next.length + maybe.length === 0) next.push(new URL("/sitemap.xml", at).href);
    const terms: TermsLink[] = [];
    let seen: TermsSeen["map"] = "none";
    for (let asked = 0; next.length + maybe.length > 0; asked += 1) {
      if (asked === MAPS_MOST || stopped?.aborted) return { seen: "part", terms };
      const map = await bring<{ map: SiteMap | null }>(
        (next.shift() ?? maybe.shift()) as string,
        doors,
        (got, _url) => ({ map: got.cut ? null : mapIn(unpacked(got.body)) }),
        stopped,
      );
      if ("opened" in map) {
        // No such file: it has none. Anything else, and we don't know what stands there.
        if (map.opened !== "refused" || (map.status !== 404 && map.status !== 410)) seen = "part";
        continue;
      }
      if (map.map === null) seen = "part";
      else if (map.map.kind === "pages") terms.push(...map.map.terms);
      else {
        next.push(...map.map.first);
        maybe.push(...map.map.maybe);
      }
      if (seen === "none") seen = "read";
    }
    return { seen, terms };
  }
}

/** One page, whether its address ends in "/" or not, and in whatever language: its terms are the same in each. */
const keyOf = (l: TermsLink) =>
  l.address
    .replace(/^https?:\/\/(www\.)?/, "")
    .replace(/\/$/, "")
    .replace(/^([^/]+)\/(tr|en|de|fr|es|it|ar|ru)([-_]\w\w)?(?=\/)/i, "$1");

/** A map may come as a packed file, whatever its name says. */
function unpacked(body: Buffer): string {
  if (body[0] !== 0x1f || body[1] !== 0x8b) return body.toString("utf8");
  try {
    return gunzipSync(body, { maxOutputLength: MAP_BYTES }).toString("utf8");
  } catch {
    return "";
  }
}
