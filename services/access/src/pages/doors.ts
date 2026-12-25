// Which sites the page reader may open. Pure: no network, no database.
//
// A site opened for a second brand is a standing source, and a standing source needs a line that says when somebody read
// its terms and what they allow. Without that line it stays shut from the second brand on.
// "ask" and "closed" hold for the first brand too, and for the brand's own site.

import type { SITE_VERDICTS } from "@hq/contracts";

/** What the line of a site says: "ask" allows no program until somebody asked and got a yes. */
export type SiteLine = { host: string; verdict: (typeof SITE_VERDICTS)[number] };

export type Doors = {
  /** Hosts nobody opens: the house's and the team's (closed_hosts). */
  closed: readonly string[];
  /** The sites whose terms somebody has read. */
  sites: readonly SiteLine[];
  /** The brand's own sites. */
  own: readonly string[];
  /** Hosts opened before for another brand. */
  elsewhere: readonly string[];
};

/** Why a site stays shut: it is closed, its terms want a permission first, or nobody has read them. */
export type Shut = "closed" | "ask" | "terms";

export const bareHost = (host: string) =>
  host
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^www\./, "");
/** Whether a host is this one or stands below it. */
const under = (host: string, top: string) => host === top || host.endsWith(`.${top}`);

export function shutTo(hostname: string, doors: Doors): Shut | null {
  const host = bareHost(hostname);
  if (doors.closed.some((h) => under(host, bareHost(h)))) return "closed";
  const line = doors.sites
    .filter((s) => under(host, bareHost(s.host)))
    .toSorted((a, b) => bareHost(b.host).length - bareHost(a.host).length)[0];
  if (line) return line.verdict === "open" ? null : line.verdict;
  if (doors.own.some((h) => under(host, bareHost(h)))) return null;
  const met = doors.elsewhere.some((h) => under(host, bareHost(h)) || under(bareHost(h), host));
  return met ? "terms" : null;
}
