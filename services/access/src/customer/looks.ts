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
  points: number;
};

/** A site's name in running text: "ornek.example’de". A capital after the dot is the next sentence. */
const SITE = /(?<![\p{L}\w@.-])(?:[\w-]+\.)+[a-z]{2,}(?![\p{L}\w-]|\.\w)/gu;
const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");

/**
 * The page a person should open: the one the checker couldn't, or the one the claim's words send them to. Which other page
 * stayed shut for us says nothing about where the answer stands. A brand may be called like its site ("Ornek.example").
 */
function addressOf(c: Fact, wasShut: boolean, names: readonly string[]): string | null {
  if (c.mark !== "unknown") return wasShut ? c.source_address : null;
  const site = c.text?.match(SITE)?.find((s) => !names.includes(s));
  if (site === undefined) return null;
  const page = c.looked_at?.find((l) => bare(URL.parse(l.address)?.host ?? "") === bare(site));
  return page?.address ?? `https://${site.toLowerCase()}`;
}

/** The most points first. What no look can change today is left out. "names" are the brand's own. */
export function looksOf<C extends Fact>(
  signals: readonly Signal[],
  lines: readonly Line[],
  claims: readonly C[],
  names: readonly string[],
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
    const address = claim && addressOf(claim, line.held_back === "cannot_open", names);
    const wasAsked = claims.some((c) => c.question === signal.key && isPerson(c.who));
    if (address === null && (wasAsked || !signal.customer_question)) continue;
    const key = claim ? `claim ${claim.id}` : `signal ${signal.key}`;
    const look = looks.get(key) ?? { signals: [], claim, address, points: 0 };
    looks.set(key, {
      ...look,
      signals: [...look.signals, signal],
      points: look.points + points,
    });
  }
  return [...looks.values()].toSorted((a, b) => b.points - a.points);
}
