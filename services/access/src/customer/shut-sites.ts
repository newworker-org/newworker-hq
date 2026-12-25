// The sites a case was kept out of, and why: what a person or a program read in their terms, or what a page answered.
// The page of the case shows them, so its reader sees that we looked and where nobody of ours did. Pure.

import { bareHost, doorOf, lineFor } from "../pages/doors.js";
import type { TermsLine, TermsWhy } from "../pages/types.js";
import type { SourcesFile } from "./forms.js";

export type ShutWhy =
  | Exclude<TermsWhy, "nothing_said" | "no_terms">
  /** A person's line: its terms want a permission first, or let no program in. */
  | ("ask" | "closed")
  /** One of the team's closed hosts. */
  | "house"
  /** Its terms couldn't be read this time. */
  | "terms"
  | ("robots_unread" | "pause");
export type ShutSite = {
  host: string;
  /** The brand's own. */
  own: boolean;
  why: ShutWhy;
  /** The page that says it, its words, and the day somebody read them. */
  address: string | null;
  sentence: string | null;
  day: string | null;
};

/** A page that was asked for. Of a site that led elsewhere the last address counts. */
export type AskedPage = {
  address: string;
  final: string | null;
  opened: string;
  why: string | null;
};
export type ReadLine = TermsLine & { host: string; day: string };
export type Known = {
  closed: readonly string[];
  sites: SourcesFile["sources"];
  read: readonly ReadLine[];
  /** The brand's own hosts, once a run worked on the case. */
  own: readonly string[];
};

/** Why a page stayed shut that has nothing to do with a line of the site. */
const OF_THE_PAGE = ["robots", "robots_unread", "pause", "terms"] as const;

/** Each site once: the brand's own first, then as they were asked for. "pages": the oldest first. */
export function shutSites(pages: readonly AskedPage[], known: Known): ShutSite[] {
  const isOwn = (host: string) =>
    lineFor(
      host,
      known.own.map((h) => ({ host: h })),
    ) !== undefined;
  /** What stands against a site today, or what the page answered. Null: nothing any more. */
  const about = (host: string, page: string | null): Omit<ShutSite, "own"> | null => {
    const none = { address: null, sentence: null, day: null };
    if (doorOf(host, { closed: known.closed, sites: [], own: [] }) === "closed")
      return {
        ...none,
        host:
          lineFor(
            host,
            known.closed.map((h) => ({ host: h })),
          )?.host ?? host,
        why: "house",
      };
    const person = lineFor(host, known.sites);
    if (person && person.verdict !== "open")
      return {
        ...{ host: person.host, why: person.verdict, day: person.read_on },
        ...{ address: person.terms, sentence: person.quote ?? null },
      };
    const program = person ? undefined : lineFor(host, known.read);
    if (program && program.why !== "nothing_said" && program.why !== "no_terms") {
      const { host, why, address, sentence, day } = program;
      return { host, why, address, sentence, day };
    }
    const why = OF_THE_PAGE.find((w) => w === page);
    if (why === undefined || (why === "terms" && (person ?? program))) return null;
    return { ...none, host, why };
  };

  const last = new Map<string, AskedPage | null>(known.own.map((h) => [bareHost(h), null]));
  for (const p of pages) {
    const host = URL.parse(p.final ?? p.address)?.hostname;
    if (host && p.why !== "address") last.set(bareHost(host), p);
  }
  const found = new Map<string, ShutSite>();
  for (const [host, page] of last) {
    const site = page && page.opened !== "shut" ? null : about(host, page?.why ?? null);
    if (site && !found.has(site.host)) found.set(site.host, { ...site, own: isOwn(host) });
  }
  return [...found.values()].toSorted((a, b) => Number(b.own) - Number(a.own));
}
