// Which claims of a case count today. A second look answers a question again: its newest answer is the current one, and the
// earlier ones only tell what was believed before. A claim that corrects another takes the place of that one alone. Pure.

type Dated = { id: string; question: string; at: string };
type Tie = { from_claim: string; to_claim: string; kind: string };

/** "handedIn" holds the moments files were handed in, oldest first, written as the claims' own moments are. */
export function currentIds(
  claims: readonly Dated[],
  ties: readonly Tie[],
  handedIn: readonly string[],
): Set<string> {
  const round = (c: Dated) => handedIn.findLastIndex((at) => at <= c.at);
  const corrections = ties.filter((t) => t.kind === "corrects");
  const lookedAgain = new Map<string, number>();
  for (const c of claims)
    if (!corrections.some((t) => t.from_claim === c.id))
      lookedAgain.set(c.question, Math.max(lookedAgain.get(c.question) ?? -1, round(c)));
  return new Set(
    claims
      .filter(
        (c) =>
          round(c) >= (lookedAgain.get(c.question) ?? -1) &&
          !corrections.some((t) => t.to_claim === c.id),
      )
      .map((c) => c.id),
  );
}
