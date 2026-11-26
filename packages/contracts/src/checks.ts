// Every check in the database that is not a plain "column in (...)" list, per table,
// exactly as PostgreSQL 16 prints it (pg_get_constraintdef).
// The plain lists are in values.ts (CHECKED_VALUES).
//
// The drift test compares this with the database. A migration that adds, drops or changes
// a check fails that test until this list says the same. When you change a line here,
// change what mirrors it in tables.ts too: the same line says where.
//
// To print the current text from a migrated database:
//   select c.relname, pg_get_constraintdef(k.oid) from pg_constraint k
//     join pg_class c on c.oid = k.conrelid where k.contype = 'c' order by 1, 2;

export const EXPECTED_CHECKS: Readonly<Record<string, readonly string[]>> = {
  claim: [
    // mirrored by claim.short: text.max(48)
    "CHECK ((char_length(short) <= 48))",
    // mirrored by claim.grade: the same pattern
    "CHECK ((grade ~ '^[A-C][1-3]$'::text))",
    // mirrored by claimProblems(): a relation needs both ends and its name
    "CHECK (((kind <> 'relation'::text) OR ((about_id IS NOT NULL) AND (to_id IS NOT NULL) AND (relation IS NOT NULL))))",
    // mirrored by claimProblems() and CLAIM_KINDS_WITHOUT_PASSAGE: a worker's claim needs its passage
    "CHECK (((origin <> 'worker'::text) OR (kind = ANY (ARRAY['guess'::text, 'idea'::text, 'gap'::text, 'lesson'::text])) OR (passage_id IS NOT NULL)))",
  ],
};
