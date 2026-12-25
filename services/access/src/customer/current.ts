// Which claims of a case count today. A second look answers a question again, and a correction names the one claim it puts
// right. Either takes an earlier claim's place only when it holds: while nobody has checked it the earlier one is in doubt,
// and when it fell the earlier one stands again. Pure.

type Claim = {
  id: string;
  question: string;
  at: string;
  mark: string;
  who: string;
  value: string | null;
  /** The newest check, if there is one. */
  verdict: string | null;
  /** The run it was found in. A run hands in many times, and all of it is one look. */
  run?: string | null | undefined;
};
type Tie = { from_claim: string; to_claim: string; kind: string };

/** "in_doubt": a later claim may take its place, and nobody has seen yet whether that one holds. */
export type Place = "stands" | "in_doubt" | "gone";

export const isPerson = (who: string) => who.startsWith("theirs:") || who.startsWith("ours:");
/** "I don't know", and a search that found nothing. Neither is an answer, so neither takes an answer's place. */
const saysNothing = (c: Claim) =>
  c.mark === "unknown" || (isPerson(c.who) && c.value === "unknown");
const sameRun = (a: Claim, b: Claim) => a.run != null && a.run === b.run;
/** What a person said needs no second look. */
const holds = (c: Pick<Claim, "who" | "verdict">) => isPerson(c.who) || c.verdict === "holds";

/** "handedIn" holds the moments files were handed in, oldest first, written as the claims' own moments are. */
export function placesOf(
  claims: readonly Claim[],
  ties: readonly Tie[],
  handedIn: readonly string[],
): Map<string, Place> {
  const round = new Map(
    claims.map((c) => [c.id, handedIn.findLastIndex((at) => at <= c.at)] as const),
  );
  const roundOf = (c: Claim) => round.get(c.id) ?? -1;
  const corrections = ties.filter((t) => t.kind === "corrects");
  const corrects = new Set(corrections.map((t) => t.from_claim));
  const directly = (c: Claim) =>
    claims.filter(
      (r) =>
        corrections.some((t) => t.from_claim === r.id && t.to_claim === c.id) ||
        (r.question === c.question &&
          !corrects.has(r.id) &&
          roundOf(r) > roundOf(c) &&
          (!sameRun(r, c) || saysNothing(c))),
    );
  /** Everything said in this one's place, and in the place of that. */
  const later = (c: Claim, seen = new Set<Claim>()): Set<Claim> => {
    for (const r of directly(c))
      if (!seen.has(r)) {
        seen.add(r);
        later(r, seen);
      }
    return seen;
  };
  const place = (c: Claim): Place => {
    // No agent takes the place of what a person said.
    const takers = [...later(c)].filter(
      (r) => !saysNothing(r) && (isPerson(r.who) || !isPerson(c.who)),
    );
    if (takers.some(holds)) return "gone";
    return takers.some((r) => r.verdict !== "does_not_hold") ? "in_doubt" : "stands";
  };
  return new Map(claims.map((c) => [c.id, place(c)]));
}

/**
 * What an agent read on a page carries nothing until the checker saw there that it holds. A guess, what nobody found and a
 * person's word have no page to open.
 */
export const isSeen = (c: Pick<Claim, "mark" | "who" | "verdict">) =>
  c.mark !== "sourced" || holds(c);

/**
 * The claims without ground: something they rest on fell in its check, was not seen to hold, was erased, or lost its place
 * to a later claim. Followed all the way down, so a line on a guess goes with the page under that guess.
 */
export function lostGround(
  claims: readonly (Pick<Claim, "id" | "mark" | "who" | "verdict"> & { erased: boolean })[],
  ties: readonly Tie[],
  places: ReadonlyMap<string, Place>,
): Set<string> {
  const stands = new Set(
    claims
      .filter(
        (c) =>
          !c.erased && c.verdict !== "does_not_hold" && isSeen(c) && places.get(c.id) === "stands",
      )
      .map((c) => c.id),
  );
  const lost = new Set<string>();
  const rests = ties.filter((t) => t.kind === "rests_on");
  for (let before = -1; before !== lost.size; ) {
    before = lost.size;
    for (const t of rests)
      if (!stands.has(t.to_claim) || lost.has(t.to_claim)) lost.add(t.from_claim);
  }
  return lost;
}
