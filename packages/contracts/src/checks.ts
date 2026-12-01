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
    // 0006. mirrored by claimProblems(): a worker's claim with a passage has its exact quote
    "CHECK (((origin <> 'worker'::text) OR (passage_id IS NULL) OR (COALESCE(quote, ''::text) <> ''::text)))",
    // mirrored by claimProblems(): a verdict names its checker and its time
    "CHECK ((((check_verdict IS NULL) = (checked_by_worker IS NULL)) AND ((check_verdict IS NULL) = (checked_at IS NULL))))",
    // mirrored by claimProblems(): checked needs the verdict "holds"
    "CHECK (((trust <> 'checked'::text) OR (NOT (check_verdict IS DISTINCT FROM 'holds'::text))))",
    // mirrored by claimProblems(): the checker is never the worker that wrote the claim
    "CHECK (((checked_by_worker IS NULL) OR (checked_by_worker IS DISTINCT FROM worker)))",
    // mirrored by claimProblems(): confirmed needs a person and a time
    "CHECK ((((confirmed_by IS NULL) = (confirmed_at IS NULL)) AND ((trust <> 'confirmed'::text) OR (confirmed_by IS NOT NULL))))",
    // mirrored by claimProblems(): the confirmer is never the person that wrote the claim
    "CHECK (((confirmed_by IS NULL) OR (confirmed_by IS DISTINCT FROM created_by)))",
    // mirrored by claimProblems(): a claim rejected after the verdict "broken" says why
    "CHECK (((state <> 'rejected'::text) OR (check_verdict IS DISTINCT FROM 'broken'::text) OR (COALESCE(retired_reason, ''::text) <> ''::text)))",
    // mirrored by claimProblems(): a key has its kind and its value, or neither
    "CHECK (((key_kind IS NULL) = (key_value IS NULL)))",
    // mirrored by claimProblems() and isNormalKey(): one written form, like person.email
    "CHECK (((key_value IS NULL) OR ((key_value <> ''::text) AND (key_value !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \\t\\n\\r\\f\\v]'::text))))",
    // mirrored by claimProblems(): an e-mail key is personal data, stated level 3 or more
    "CHECK (((key_kind IS DISTINCT FROM 'email'::text) OR (COALESCE((sensitivity_stated)::integer, 0) >= 3)))",
  ],
  // 0006. mirrored by thingMatch in tables.ts and thingMatchProblems()
  thing_match: [
    "CHECK ((a_id <> b_id))",
    "CHECK (((decided_by IS NULL) = (decided_at IS NULL)))",
    "CHECK (((state = 'suggested'::text) OR ((state = 'merged'::text) AND (basis = 'hard_key'::text)) OR (decided_by IS NOT NULL)))",
  ],
  // 0006. mirrored by answer in tables.ts: known is a list, time is never below zero, level 1 to 4
  answer: [
    "CHECK ((jsonb_typeof(known) = 'array'::text))",
    "CHECK ((ms_total >= 0))",
    "CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))",
  ],
  // 0006. mirrored by answerFact.sentence: counted from 0
  answer_fact: ["CHECK ((sentence >= 0))"],
  // 0006. mirrored by examQuestion: levels 1 to 4
  exam_question: [
    "CHECK (((asked_as_level >= 1) AND (asked_as_level <= 4)))",
    "CHECK (((sensitivity_stated >= 1) AND (sensitivity_stated <= 4)))",
  ],
  // 0006. mirrored by examRun.score: never below zero, and a real number
  exam_run: ["CHECK (((score >= (0)::numeric) AND (score < 'Infinity'::numeric)))"],
  // 0006. mirrored by examMarkProblems(): a mark names who gave it and when
  exam_mark: [
    "CHECK ((((marked_by IS NULL) = (marked_at IS NULL)) AND ((mark IS NULL) OR (marked_by IS NOT NULL))))",
  ],
  record: [
    // mirrored by recordProblems(): a file from outside is personal (level 3 or more) until sorted
    "CHECK (((origin <> ALL (ARRAY['upload'::text, 'share_link'::text, 'import'::text])) OR (sorted_by IS NOT NULL) OR (sensitivity >= 3)))",
    // mirrored by record.sensitivity: level 1 to 4
    "CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))",
  ],
  // mirrored by the "level" type in tables.ts: 1 to 4
  passage: ["CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))"],
  // 0011. mirrored by passageWord.weight: a word of the exact list (1) or of the plain-letter list (0.5)
  passage_word: [
    "CHECK (((weight = (1)::double precision) OR (weight = (0.5)::double precision)))",
  ],
  thing: [
    "CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))",
    "CHECK (((sensitivity_stated >= 1) AND (sensitivity_stated <= 4)))",
  ],
  section: ["CHECK (((sensitivity_floor >= 1) AND (sensitivity_floor <= 4)))"],
  // 0012. mirrored by recordSeen.level (1 to 4) and recordSeen.areas (never empty)
  record_seen: ["CHECK (((level >= 1) AND (level <= 4)))", "CHECK ((cardinality(areas) > 0))"],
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
