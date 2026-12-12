// R4.2 (0071, list 3 line 3; P1-17): no number shows on the company card without its scope and its date. A field whose
// value holds a digit and rests on facts (claims) shows the scope and the day of the first of them that has both; when
// none has, its value is not shown (null). A value with no fact behind it is our own typing and stays as it is. Pure.

import type { CardField, CompanyCard } from "@hq/contracts";

const DIGIT = /\p{Nd}/u;

/** The fact ids a card's numbers rest on: every field (and the voice) whose value holds a digit. */
export function numberFacts(card: CompanyCard): string[] {
  const fields = [...card.groups.flatMap((g) => g.fields), ...(card.voice ? [card.voice] : [])];
  return fields.flatMap((f) =>
    f.value !== null && DIGIT.test(f.value) && f.claims ? f.claims : [],
  );
}

/** The card as the read gives it: each number with its scope and day, or not shown. */
export function withScopeAndDate(
  card: CompanyCard,
  facts: ReadonlyMap<string, { scope: string; asOf: string }>,
): CompanyCard {
  const one = (f: CardField): CardField => {
    if (f.value === null || !DIGIT.test(f.value) || !f.claims || f.claims.length === 0) return f;
    const found = f.claims.map((id) => facts.get(id)).find((x) => x !== undefined);
    if (!found) return { ...f, value: null, state: null };
    return { ...f, scope: found.scope as CardField["scope"], as_of: found.asOf };
  };
  return {
    ...card,
    groups: card.groups.map((g) => ({ ...g, fields: g.fields.map(one) })),
    voice: card.voice ? one(card.voice) : null,
  };
}
