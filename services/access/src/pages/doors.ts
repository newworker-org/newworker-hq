// Which sites the page reader may open. Pure: no network, no database.
//
// A site opened for a second brand is a standing source, and a standing source needs a line that says when somebody read
// its terms and what they allow. Without that line it stays shut from the second brand on.
// "ask" and "closed" hold for the first brand too, and for the brand's own site.

import type { SITE_VERDICTS } from "@hq/contracts";

/** What the line of a site says: "ask" allows no program until somebody asked and got a yes. */
export type SiteLine = { host: string; verdict: (typeof SITE_VERDICTS)[number] };

/** What is known of the sites before a run begins. */
export type Lines = {
  /** Hosts nobody opens: the house's and the team's (closed_hosts). */
  closed: readonly string[];
  /** The sites whose terms somebody has read. */
  sites: readonly SiteLine[];
  /** The brand's own sites. */
  own: readonly string[];
  /** The sites whose terms a program read. A person's line wins over one of these, and so does an own site. */
  read?: readonly SiteLine[];
};
export type Doors = Lines & {
  /**
   * Asked for a site nobody has read the terms of, right before its first page: whether this is the first brand to open
   * it. A yes is kept, so of two brands that ask at the same moment one gets it. Null: no brand opens such a site, which
   * is how a customer's run reads.
   */
  first: ((host: string) => Promise<boolean>) | null;
};

/**
 * How many sites one search may name: https://docs.parallel.ai/resources/source-policy, read on 2026-12-25. A list with
 * more to search on is refused when it is loaded, so no run meets it.
 */
export const SEARCH_SITES_MOST = 200;

/** Why a site stays shut: it is closed, its terms want a permission first, or nobody has read them. */
export type Shut = "closed" | "ask" | "terms";

export const bareHost = (host: string) =>
  host
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^www\./, "");
/** Whether a host is this one or stands below it. */
const under = (host: string, top: string) => host === top || host.endsWith(`.${top}`);

/** Of these, the one that speaks of a host: its own before that of the site it stands under. */
export const lineFor = <L extends { host: string }>(hostname: string, all: readonly L[]) =>
  all
    .filter((s) => under(bareHost(hostname), bareHost(s.host)))
    .toSorted((a, b) => bareHost(b.host).length - bareHost(a.host).length)[0];

/** "unread": it has no line and is not the brand's own, so only the first brand may open it. */
export function doorOf(hostname: string, lines: Lines): "open" | "closed" | "ask" | "unread" {
  const host = bareHost(hostname);
  if (lines.closed.some((h) => under(host, bareHost(h)))) return "closed";
  const lineIn = (all: readonly SiteLine[]) => lineFor(host, all)?.verdict;
  const said = lineIn(lines.sites);
  if (said) return said;
  if (lines.own.some((h) => under(host, bareHost(h)))) return "open";
  return lineIn(lines.read ?? []) ?? "unread";
}
