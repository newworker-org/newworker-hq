// Which looks of a person could still move the score of a case (docs/contracts/customer-files.md, "The page of a case").
// Pure, and no word of the page in it: what to look at, the address, and how many points hang on it.

import { isPerson } from "./current.js";
import type { Signal } from "./forms.js";

type Fact = {
  id: string;
  question: string;
  who: string;
  mark: "sourced" | "guess" | "unknown";
  text: string | null;
  source_address: string | null;
  looked_at: { address: string; opened: string }[] | null;
  erased_at: string | null;
};
/** An answer of the score, with the claims it named. */
type Line = {
  key: string;
  answer: string;
  held_back: string | null;
  proven: number;
  possible: number;
  claims: readonly string[];
};
export type Look<C> = {
  /** What it would answer. Several signals can wait on one look. */
  signals: Signal[];
  /** What we say about it: what nobody could find, or the page the checker couldn't open. */
  claim: C | null;
  address: string | null;
  /** A site the claim names and none of us knows. It stands as plain words: a page may have put it there. */
  place: string | null;
  points: number;
};
/** What is known of the brand, and of the sites one of us wrote down. */
export type Known = {
  /** The brand's own names. */
  names: readonly string[];
  /** Its web address. */
  home: string | null;
  sites: readonly string[];
};

/** A site's name in running text: "ornek.example’de". A capital after the dot is the next sentence. */
const SITE = /(?<![\p{L}\w@.-])(?:[\w-]+\.)+[a-z]{2,}(?![\p{L}\w-]|\.\w)/gu;
/** The sites a sentence names, as they stand there. */
export const sitesIn = (text: string): string[] => text.match(SITE) ?? [];
const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");
const hostOf = (address: string | null) => bare(URL.parse(address ?? "")?.host ?? "");

/**
 * The page a person should open: the one the checker couldn't, or the one the claim's words send them to. Which other page
 * stayed shut for us says nothing about where the answer stands. A brand may be called like its site ("Ornek.example").
 *
 * Nobody checks what an "unknown" says, and a page we read may have put a name into it. So it is a link only where we have
 * been, on the brand's own site, or on a site one of us wrote down, and otherwise a "place" in plain words.
 */
function whereOf(c: Fact, wasShut: boolean, known: Known): Pick<Look<Fact>, "address" | "place"> {
  const link = (address: string | null) => ({ address, place: null });
  if (c.mark !== "unknown") return link(wasShut ? c.source_address : null);
  const site = sitesIn(c.text ?? "").find((s) => !known.names.includes(s));
  if (site === undefined) return link(null);
  const host = bare(site);
  const page = c.looked_at?.find((l) => hostOf(l.address) === host);
  if (page) return link(page.address);
  const home = hostOf(known.home);
  const isOwn = home !== "" && (host === home || host.endsWith(`.${home}`));
  return isOwn || known.sites.some((s) => bare(s) === host)
    ? link(`https://${site.toLowerCase()}`)
    : { address: null, place: site };
}

/** The most points first. What no look can change today is left out. */
export function looksOf<C extends Fact>(
  signals: readonly Signal[],
  lines: readonly Line[],
  claims: readonly C[],
  known: Known,
): Look<C>[] {
  const looks = new Map<string, Look<C>>();
  for (const signal of signals) {
    const line = lines.find((l) => l.key === signal.key);
    const points = line ? line.possible - line.proven : 0;
    // What has not happened yet can't be seen by anybody.
    if (!line || points <= 0 || line.held_back === "not_yet") continue;
    // An agent went as far as a stranger can see where it answered with a half: the rest only the customer knows.
    const behind =
      line.answer === "unknown"
        ? claims.filter(
            (c) => line.claims.includes(c.id) && c.erased_at === null && !isPerson(c.who),
          )
        : [];
    const claim = behind.find((c) => c.mark === "unknown") ?? behind[0] ?? null;
    const { address, place } = claim
      ? whereOf(claim, line.held_back === "cannot_open", known)
      : { address: null, place: null };
    const isSomewhere = address !== null || place !== null;
    const wasAsked = claims.some((c) => c.question === signal.key && isPerson(c.who));
    if (!isSomewhere && (wasAsked || !signal.customer_question)) continue;
    const key = claim ? `claim ${claim.id}` : `signal ${signal.key}`;
    const look = looks.get(key) ?? { signals: [], claim, address, place, points: 0 };
    looks.set(key, {
      ...look,
      signals: [...look.signals, signal],
      points: look.points + points,
    });
  }
  return [...looks.values()].toSorted((a, b) => b.points - a.points);
}
