// R4.1 (migration 0069, contract list 3, line 2): a worker's fact read from a page, with its quote, is "denetlenmedi"
// while its trust is 'draft' and the second reader (the Checker) has given no verdict. Such a fact never reaches a card,
// a report or a deck, and it answers no question of a round. The database refuses the links (the triggers of 0069);
// this is the same rule for the reads, said once.

/** SQL: the fact under `alias` may be shown (it is not a worker's page fact still unchecked). No value goes in. */
export const shownOk = (alias = "c"): string =>
  `not (${alias}.origin = 'worker' and ${alias}.passage_id is not null and ${alias}.quote is not null
        and ${alias}.trust = 'draft')`;
