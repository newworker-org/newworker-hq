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

/** The page a person should open: the one the claim's words name, or else the first that did not open for us. */
function addressOf({ source_address, looked_at, text }: Fact): string | null {
  if (source_address !== null) return source_address;
  const pages = looked_at ?? [];
  const placeOf = (address: string) => {
    const host = URL.parse(address)?.host.replace(/^www\./, "");
    if (!host) return -1;
    const plain = host.replace(/[^\w-]/g, "\\$&");
    const name = new RegExp(`(?<![\\w.-])(?:www\\.)?${plain}(?![\\w-]|\\.\\w)`, "i");
    return (text ?? "").search(name);
  };
  const [named] = pages
    .map((p) => ({ ...p, place: placeOf(p.address) }))
    .filter((p) => p.place >= 0)
    .toSorted((a, b) => a.place - b.place);
  return (named ?? pages.find((p) => p.opened !== "content"))?.address ?? null;
}

/** The most points first. What no look can change today is left out. */
export function looksOf<C extends Fact>(
  signals: readonly Signal[],
  lines: readonly Line[],
  claims: readonly C[],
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
    const address = claim && addressOf(claim);
    const wasAsked = claims.some((c) => c.question === signal.key && isPerson(c.who));
    if (address === null && (wasAsked || (claim === null && !signal.customer_question))) continue;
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
