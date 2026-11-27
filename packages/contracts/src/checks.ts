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
    // mirrored by claimProblems(): a passage belongs to a record, so the claim names both
    "CHECK (((passage_id IS NULL) OR (record_id IS NOT NULL)))",
    // mirrored by claimProblems(): a period does not end before it starts
    "CHECK (((true_from IS NULL) OR (true_to IS NULL) OR (true_to >= true_from)))",
    // mirrored by claimProblems() and CLAIM_KINDS_NEVER_FOR_ROOM: our own thinking is never for the room
    "CHECK (((kind <> ALL (ARRAY['guess'::text, 'idea'::text, 'objection'::text])) OR (seen_by = 'us'::text)))",
    // mirrored by claim.sensitivity and claim.sensitivity_stated: level 1 to 4
    "CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))",
    "CHECK (((sensitivity_stated >= 1) AND (sensitivity_stated <= 4)))",
  ],
  record: [
    // mirrored by recordProblems(): a file from outside is personal (level 3 or more) until sorted
    "CHECK (((origin <> ALL (ARRAY['upload'::text, 'share_link'::text, 'import'::text])) OR (sorted_by IS NOT NULL) OR (sensitivity >= 3)))",
    // mirrored by record.sensitivity: level 1 to 4
    "CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))",
  ],
  // mirrored by the "level" type in tables.ts: 1 to 4
  passage: ["CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))"],
  thing: [
    "CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))",
    "CHECK (((sensitivity_stated >= 1) AND (sensitivity_stated <= 4)))",
  ],
  section: ["CHECK (((sensitivity_floor >= 1) AND (sensitivity_floor <= 4)))"],
  // mirrored by runStep.cost_usd: never below zero, and a real number (not NaN, not infinite)
  run_step: ["CHECK (((cost_usd >= (0)::numeric) AND (cost_usd < 'Infinity'::numeric)))"],
  // mirrored by task.held_usd: never below zero, and a real number (not NaN, not infinite)
  task: ["CHECK (((held_usd >= (0)::numeric) AND (held_usd < 'Infinity'::numeric)))"],
  // mirrored by shareOpen.seconds: between no time and one day
  share_open: ["CHECK (((seconds IS NULL) OR ((seconds >= 0) AND (seconds <= 86400))))"],
  section_summary: ["CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))"],
  // mirrored by person.email: not empty, no A to Z in capitals, no space, tab or line break
  person: [
    "CHECK (((email <> ''::text) AND (email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \\t\\n\\r\\f\\v]'::text)))",
  ],
};
