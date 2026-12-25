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

import { CUSTOMER_EXPECTED_CHECKS } from "./customer.js";
import { HUB_EXPECTED_CHECKS } from "./hub-tables.js";
import { WORK_EXPECTED_CHECKS } from "./workspace-tables.js";

export const EXPECTED_CHECKS: Readonly<Record<string, readonly string[]>> = {
  ...CUSTOMER_EXPECTED_CHECKS,
  ...HUB_EXPECTED_CHECKS,
  ...WORK_EXPECTED_CHECKS,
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
    // 0047 took out "the confirmer is never the writer": the trigger claim_confirmer_not_writer holds it now
    // mirrored by claimProblems(): a claim rejected after the verdict "broken" says why
    "CHECK (((state <> 'rejected'::text) OR (check_verdict IS DISTINCT FROM 'broken'::text) OR (COALESCE(retired_reason, ''::text) <> ''::text)))",
    // mirrored by claimProblems(): a key has its kind and its value, or neither
    "CHECK (((key_kind IS NULL) = (key_value IS NULL)))",
    // mirrored by claimProblems() and isNormalKey(): one written form, like person.email
    "CHECK (((key_value IS NULL) OR ((key_value <> ''::text) AND (key_value !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \\t\\n\\r\\f\\v]'::text))))",
    // mirrored by claimProblems(): an e-mail key is personal data, stated level 3 or more
    "CHECK (((key_kind IS DISTINCT FROM 'email'::text) OR (COALESCE((sensitivity_stated)::integer, 0) >= 3)))",
    // 0013. mirrored by claim.retired_at: a fact that is live has no retired_at (the database writes it)
    "CHECK (((retired_at IS NULL) OR (state <> 'live'::text)))",
  ],
  // 0017. mirrored by report in tables.ts and the room rules of the migration: one edition is a number from 1;
  // a room edition is of the whole Brain and has an empty "people" line; a whole-Brain report has no key and any other has one
  report: [
    "CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))",
    "CHECK ((edition >= 1))",
    "CHECK ((jsonb_typeof(body) = 'object'::text))",
    "CHECK ((((scope = 'brain'::text) = (scope_key = ''::text)) AND ((scope <> 'batch'::text) OR (scope_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text))))",
    "CHECK (((NOT room) OR (scope = 'brain'::text)))",
    // 0090 (D-R1). mirrored by isReportSheet and reportSheet.view: a room edition of the old form has an empty
    // "people"; a room edition of a sheet has no "view"
    "CHECK (((NOT room) OR (COALESCE(((body ->> 'form'::text) = 'sheet'::text), false) AND (NOT (body ? 'view'::text))) OR (((body ->> 'form'::text) IS NULL) AND COALESCE(((body -> 'people'::text) = '[]'::jsonb), false))))",
    "CHECK ((written_by <> ''::text))",
    // 0062. mirrored by report in tables.ts: a number from 1, a number and a kind only on a whole-Brain report, and
    // the guest edition is the room edition
    "CHECK ((number >= 1))",
    "CHECK ((((scope = 'brain'::text) = (number IS NOT NULL)) AND ((scope = 'brain'::text) = (kind IS NOT NULL))))",
    "CHECK (((kind IS NULL) OR ((kind = 'guest'::text) = room)))",
    // 0090 (D-R1, D-R2). mirrored by report.topic, REPORT_TOPIC_PATTERN and reportSheet.form: a topic key's shape; a
    // body is the old form (no "form") or a sheet; a sheet has a topic and the old form has none
    "CHECK ((topic ~ '^[a-z0-9-]{1,40}$'::text))",
    "CHECK ((((body ->> 'form'::text) IS NULL) OR ((body ->> 'form'::text) = 'sheet'::text)))",
    "CHECK ((COALESCE(((body ->> 'form'::text) = 'sheet'::text), false) = (topic IS NOT NULL)))",
  ],
  // 0017. mirrored by output in tables.ts (OUTPUT_KINDS is one word, so PostgreSQL prints it as an equality): level 1 to 4,
  // the first version is 1, an approved or sent output names its person
  output: [
    "CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))",
    "CHECK (((state = 'draft'::text) OR (approved_by IS NOT NULL)))",
    "CHECK ((kind = 'deck'::text))",
    "CHECK ((title <> ''::text))",
    "CHECK ((version >= 1))",
  ],
  // 0017. mirrored by shareLink.tries (never below zero) and code_sha256 (never empty)
  share_link: [
    "CHECK (((code_sha256 IS NULL) OR (code_sha256 <> ''::text)))",
    "CHECK ((tries >= 0))",
    // 0080 (contract line F5.5). mirrored by shareLink.made_for and linkBody.made_for (madeFor): trimmed, 1 to 80, no control character
    "CHECK (((made_for = btrim(made_for)) AND ((char_length(made_for) >= 1) AND (char_length(made_for) <= 80)) AND (made_for !~ '[\\x01-\\x1f\\x7f]'::text)))",
  ],
  // 0082 (contract line F5.8). mirrored by cardEdit in tables.ts: the label trimmed, 1 to 80, no control character;
  // before and after each a JSON object or null, never both null
  card_edit: [
    "CHECK (((label = btrim(label)) AND ((char_length(label) >= 1) AND (char_length(label) <= 80)) AND (label !~ '[\\x01-\\x1f\\x7f]'::text)))",
    "CHECK (((before IS NULL) OR (jsonb_typeof(before) = 'object'::text)))",
    "CHECK (((after IS NULL) OR (jsonb_typeof(after) = 'object'::text)))",
    "CHECK (((before IS NOT NULL) OR (after IS NOT NULL)))",
  ],
  // 0089 (contract lines D-F1, D-F11). mirrored by fileTotal in tables.ts: no count below zero, the four levels add up
  // to files, faults at most files, a path '' or one with no slash at either end, no double slash, no control character
  file_total: [
    "CHECK (((faults >= 0) AND (faults <= files)))",
    "CHECK (((listed >= 0) AND (searchable >= 0) AND (reading >= 0) AND (read >= 0) AND ((((listed + searchable) + reading) + read) = files)))",
    "CHECK (((path = ''::text) OR ((char_length(path) <= 1000) AND (path !~ '(^/|/$|//)'::text) AND (path !~ '[\\x01-\\x1f\\x7f]'::text))))",
    "CHECK ((bytes >= 0))",
    "CHECK ((files >= 0))",
  ],
  // 0018. mirrored by teamMessage in tables.ts: a team key and a body are never empty
  team_message: ["CHECK (((team <> ''::text) AND (body <> ''::text)))"],
  // 0019. mirrored by phaseEvent in tables.ts: a tick or an untick names its item and no phases; a move names two
  // different phases and no item; a note is at most 500 characters (PHASE_NOTE_MAX)
  phase_event: [
    "CHECK ((((kind = 'move'::text) AND (item IS NULL) AND (from_phase IS NOT NULL) AND (to_phase IS NOT NULL) AND (from_phase <> to_phase)) OR ((kind <> 'move'::text) AND (item IS NOT NULL) AND (from_phase IS NULL) AND (to_phase IS NULL) AND (cardinality(missing) = 0))))",
    "CHECK ((char_length(note) <= 500))",
  ],
  // 0020. mirrored by groupHint in tables.ts: a label of 1 to 60 characters, its key in one written form, a plural of 60 at most
  group_hint: [
    "CHECK (((char_length(label) >= 1) AND (char_length(label) <= 60)))",
    "CHECK ((char_length(plural) <= 60))",
    "CHECK ((label_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text))",
  ],
  // 0020. mirrored by clashGroup in tables.ts: the pair in one order, a note of 2,000 at most, decided only with all three
  clash_group: [
    "CHECK ((((state = 'decided'::text) AND (decision IS NOT NULL) AND (decided_by IS NOT NULL) AND (decided_at IS NOT NULL)) OR ((state = 'open'::text) AND (decision IS NULL) AND (decided_by IS NULL) AND (decided_at IS NULL))))",
    "CHECK ((char_length(note) <= 2000))",
    "CHECK ((record_a < record_b))",
  ],
  // 0021. mirrored by tally in tables.ts: a key in one written form (TALLY_KEY), a count never below zero
  tally: ["CHECK ((key ~ '^[a-z_]+(:[A-Za-z0-9_-]+)*$'::text))", "CHECK ((n >= 0))"],
  // 0021. mirrored by tallyDelta in tables.ts: a key in one written form, a change that is not zero
  tally_delta: ["CHECK ((key ~ '^[a-z_]+(:[A-Za-z0-9_-]+)*$'::text))", "CHECK ((n <> 0))"],
  // 0022. mirrored by batch, upload, uploadPart, recordPart, passage and record in tables.ts
  batch: ["CHECK ((char_length(hint) <= 200))"],
  upload: [
    "CHECK (((bytes >= 0) AND (bytes <= '2147483648'::bigint)))",
    "CHECK ((doc_kind = 'transcript'::text))",
    "CHECK (((state = 'sending'::text) OR (ended_at IS NOT NULL)))",
    "CHECK ((((char_length(name) >= 1) AND (char_length(name) <= 255)) AND (name !~ '[\\x01-\\x1f\\x7f/]'::text)))",
    "CHECK ((((how = 'parts'::text) AND (storage_key IS NOT NULL) AND (r2_upload_id IS NOT NULL) AND (part_bytes = 8388608) AND (parts = (ceil(((bytes)::numeric / (8388608)::numeric)))::integer) AND (parts >= 1)) OR ((how = 'one_call'::text) AND (r2_upload_id IS NULL) AND (part_bytes IS NULL) AND (parts IS NULL))))",
    "CHECK ((char_length(path) <= 1000))",
    "CHECK (((state <> ALL (ARRAY['refused'::text, 'failed'::text])) OR (reason IS NOT NULL)))",
    "CHECK (((state <> ALL (ARRAY['kept'::text, 'seen'::text])) OR (record_id IS NOT NULL)))",
    "CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))",
  ],
  upload_part: ["CHECK ((bytes > 0))", "CHECK (((n >= 1) AND (n <= 10000)))"],
  record_part: [
    "CHECK ((n >= 0))",
    "CHECK ((page_from >= 1))",
    "CHECK (((page_to >= page_from) AND ((page_to - page_from) < 50)))",
  ],
  // 0023. mirrored by grade, changeSet and changeSetLine in tables.ts: the scores are a list, the total is 0 to 1; a fix has its
  // instruction, a file kind its file, a replacement its new file, a fix is at most 2,000 lines (CHANGE_SET_MAX_LINES);
  // a replace line has its new fact
  grade: [
    "CHECK ((jsonb_typeof(scores) = 'array'::text))",
    "CHECK (((total >= (0)::numeric) AND (total <= (1)::numeric)))",
  ],
  change_set: [
    "CHECK (((kind = 'fix'::text) OR (record_id IS NOT NULL)))",
    "CHECK (((kind <> 'fix'::text) OR (instruction_record_id IS NOT NULL)))",
    "CHECK (((kind <> 'fix'::text) OR (lines <= 2000)))",
    "CHECK ((lines >= 0))",
    "CHECK (((kind <> 'replace_file'::text) OR (new_record_id IS NOT NULL)))",
  ],
  change_set_line: [
    "CHECK ((n >= 1))",
    "CHECK (((action <> 'replace'::text) OR (new_claim_id IS NOT NULL)))",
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
    // 0013. mirrored by answer.turn (from 1); the pair is the database's alone: a turn has its conversation, or neither
    "CHECK ((turn >= 1))",
    "CHECK (((conversation_id IS NULL) = (turn IS NULL)))",
    // 0013. mirrored by answer.asked_as_level (1 to 4); the pair is the database's alone
    "CHECK (((asked_as_level >= 1) AND (asked_as_level <= 4)))",
    "CHECK (((asked_as_level IS NULL) = (asked_as_sections IS NULL)))",
    // 0013. mirrored by answer.unchecked (a list) and answer.searched (never below zero)
    "CHECK ((jsonb_typeof(unchecked) = 'array'::text))",
    "CHECK ((searched >= 0))",
    // 0013. mirrored by answer.ask_back (1 to 300 characters). The rest is the database's alone: a question back
    // sits on a turn, its tap has a time, and only a question back can be tapped
    "CHECK (((char_length(ask_back) >= 1) AND (char_length(ask_back) <= 300)))",
    "CHECK (((ask_back IS NULL) OR (conversation_id IS NOT NULL)))",
    "CHECK (((ask_back_pick IS NULL) = (ask_back_picked_at IS NULL)))",
    "CHECK (((ask_back_pick IS NULL) OR (ask_back IS NOT NULL)))",
  ],
  // 0013. mirrored by markBody in api.ts: a keep names an answer only; a flag has a reason and a target
  mark: [
    "CHECK (\nCASE\n    WHEN (kind = 'keep'::text) THEN ((answer_id IS NOT NULL) AND (claim_id IS NULL) AND (reason IS NULL))\n    ELSE ((reason IS NOT NULL) AND ((answer_id IS NOT NULL) OR (claim_id IS NOT NULL)))\nEND)",
  ],
  // 0043 (C3). mirrored by claimActBody in api.ts: each act's shape, and what it keeps from before it
  claim_act: [
    "CHECK (COALESCE(\nCASE act\n    WHEN 'confirm'::text THEN ((reason IS NULL) AND (true_to IS NULL) AND (from_thing IS NULL) AND (to_thing IS NULL) AND (before_trust = ANY (ARRAY['draft'::text, 'checked'::text])) AND (before_state IS NULL))\n    WHEN 'wrong'::text THEN ((reason IS NOT NULL) AND (from_thing IS NULL) AND (to_thing IS NULL) AND (before_trust IS NULL) AND (before_state = 'live'::text) AND ((reason = 'no_longer_true'::text) = (true_to IS NOT NULL)))\n    WHEN 'close'::text THEN ((reason IS NULL) AND (true_to IS NOT NULL) AND (from_thing IS NULL) AND (to_thing IS NULL) AND (before_trust IS NULL) AND (before_state = 'live'::text))\n    WHEN 'move'::text THEN ((reason IS NULL) AND (true_to IS NULL) AND (to_thing IS NOT NULL) AND (to_thing IS DISTINCT FROM from_thing) AND (before_trust IS NULL) AND (before_state = 'live'::text))\n    ELSE NULL::boolean\nEND, false))",
  ],
  // 0013. mirrored by askBackChoice: n 0 to 5, a short label, a thing for 1 to 5 and none for 0 ("hepsi")
  ask_back_choice: [
    "CHECK (((n >= 0) AND (n <= 5)))",
    "CHECK (((char_length(label) >= 1) AND (char_length(label) <= 80)))",
    "CHECK (((n = 0) = (thing_id IS NULL)))",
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
  // 0032. mirrored by measureResult in tables.ts: a set name of 1 to 200 letters, versions not empty, counts an object,
  // cost and time never below zero. The rules across columns (a hand run names its person, a verdict names what it
  // weighed and never itself, a decision only on needs_yes and with who and when, the end not before the start) are
  // written by the measuring command and held here by the database.
  measure_result: [
    "CHECK ((((decision IS NULL) = (decided_by IS NULL)) AND ((decision IS NULL) = (decided_at IS NULL))))",
    "CHECK (((char_length(set_name) >= 1) AND (char_length(set_name) <= 200)))",
    "CHECK (((compared_to IS NULL) OR (compared_to <> id)))",
    "CHECK (((cost_usd >= (0)::numeric) AND (cost_usd < 'Infinity'::numeric)))",
    "CHECK (((decision IS NULL) OR (COALESCE(verdict, ''::text) = 'needs_yes'::text)))",
    "CHECK (((seconds >= (0)::numeric) AND (seconds < 'Infinity'::numeric)))",
    "CHECK (((started_how <> 'hand'::text) OR (started_by IS NOT NULL)))",
    "CHECK (((verdict IS NULL) OR (compared_to IS NOT NULL)))",
    "CHECK ((char_length(code_version) >= 1))",
    "CHECK ((char_length(config_version) >= 1))",
    "CHECK ((ended_at >= started_at))",
    "CHECK ((jsonb_typeof(counts) = 'object'::text))",
  ],
  // 0048 (CA4). mirrored by modelBatch in tables.ts and written by src/data/batch.ts in the access service: a target
  // and a model, money never below zero, a hash of 64 hex letters, a provider id of safe letters; across columns: a
  // send key from "sending" on, a provider id and a send time once open, an end time once ended, told only once ended
  model_batch: [
    "CHECK (((length(target) >= 1) AND (length(target) <= 500)))",
    "CHECK (((provider_batch_id IS NULL) OR (provider_batch_id ~ '^[A-Za-z0-9_-]{1,128}$'::text)))",
    "CHECK ((COALESCE(((state = 'gathering'::text) <= (batch_key IS NULL)), false) AND COALESCE(((state = ANY (ARRAY['sending'::text, 'open'::text])) <= ((batch_key IS NOT NULL) AND (sending_at IS NOT NULL))), false) AND COALESCE(((state = ANY (ARRAY['open'::text, 'succeeded'::text, 'errored'::text, 'expired'::text, 'canceled'::text])) <= ((provider_batch_id IS NOT NULL) AND (sent_at IS NOT NULL))), false) AND COALESCE(((state = ANY (ARRAY['gathering'::text, 'sending'::text, 'open'::text])) = (ended_at IS NULL)), false) AND COALESCE(((told_at IS NULL) OR (state <> ALL (ARRAY['gathering'::text, 'sending'::text, 'open'::text]))), false)))",
    "CHECK ((hold_usd >= (0)::numeric))",
    "CHECK ((model <> ''::text))",
    "CHECK ((request_sha256 ~ '^[0-9a-f]{64}$'::text))",
    "CHECK ((swept_up_to >= 0))",
  ],
  // 0048. mirrored by modelPrice.batch_percent in tables.ts and batchPriceOf in the access service: above 0, at most 100
  model_price: [
    "CHECK (((batch_percent IS NULL) OR ((batch_percent > (0)::numeric) AND (batch_percent <= (100)::numeric))))",
  ],
  // 0036. mirrored by alarm.seen (int.min(1)); the times in order are written by the health check and held here
  alarm: [
    "CHECK (((closed_at IS NULL) OR (closed_at >= last_seen_at)))",
    "CHECK ((last_seen_at >= opened_at))",
    "CHECK ((seen >= 1))",
  ],
  // 0038. mirrored by brainPackage in tables.ts: money never below zero, the Ask reserve within the month, storage above
  // zero, counts never below zero, the end after the start, a paper of 1 to 500 letters.
  package: [
    "CHECK (((ask_reserve_usd >= (0)::numeric) AND (ask_reserve_usd <= month_usd)))",
    "CHECK (((char_length(paper) >= 1) AND (char_length(paper) <= 500)))",
    "CHECK (((month_usd >= (0)::numeric) AND (month_usd < 'Infinity'::numeric)))",
    "CHECK (((per_team_usd >= (0)::numeric) AND (per_team_usd < 'Infinity'::numeric)))",
    "CHECK ((ends_on > starts_on))",
    "CHECK ((rounds >= 0))",
    "CHECK ((seats >= 0))",
    "CHECK ((storage_bytes > 0))",
    "CHECK ((teams >= 0))",
  ],
  // 0038. mirrored by packageLift in tables.ts: above zero, the first day of a month, a reason of 1 to 500 letters.
  package_lift: [
    "CHECK (((amount_usd > (0)::numeric) AND (amount_usd < 'Infinity'::numeric)))",
    "CHECK (((char_length(btrim(reason)) >= 1) AND (char_length(btrim(reason)) <= 500)))",
    "CHECK ((EXTRACT(day FROM month) = (1)::numeric))",
  ],
  // 0041. mirrored by dangerRequest and dangerRequestProblems() in tables.ts: numbers only, a copy named in 1 to 500
  // letters, a confirm or a cancel with its time, never both, never by the asker.
  danger_request: [
    "CHECK (((cancelled_by IS NULL) = (cancelled_at IS NULL)))",
    "CHECK (((char_length(snapshot_key) >= 1) AND (char_length(snapshot_key) <= 500)))",
    "CHECK (((confirmed_by IS NULL) = (confirmed_at IS NULL)))",
    "CHECK (((confirmed_by IS NULL) OR (cancelled_by IS NULL)))",
    `CHECK (((jsonb_typeof(counts) = 'object'::text) AND (NOT jsonb_path_exists(counts, '$.*?(@.type() != "number" || @ < 0)'::jsonpath))))`,
    "CHECK ((confirmed_by <> asked_by))",
  ],
  // 0041. mirrored by dangerAct in tables.ts: numbers only, never confirmed by the one who did it.
  // 0041: a kept cost is above 0
  spend_kept: ["CHECK (((cost_usd > (0)::numeric) AND (cost_usd < 'Infinity'::numeric)))"],
  // 0101: what a call on its way may cost is above 0
  spend_held: ["CHECK (((usd > (0)::numeric) AND (usd < 'Infinity'::numeric)))"],
  danger_act: [
    `CHECK (((jsonb_typeof(counts) = 'object'::text) AND (NOT jsonb_path_exists(counts, '$.*?(@.type() != "number" || @ < 0)'::jsonpath))))`,
    "CHECK ((confirmed_by <> done_by))",
  ],
  // 0064. mirrored by brainCopy in tables.ts: a plain key of 1 to 500 letters, numbers only, bytes from 0, a hand copy
  // names who made it.
  brain_copy: [
    "CHECK ((((char_length(key) >= 1) AND (char_length(key) <= 500)) AND (key ~ '^[A-Za-z0-9._/-]+$'::text) AND (key !~ '(^|/)\\.\\.?(/|$)'::text)))",
    `CHECK (((jsonb_typeof(counts) = 'object'::text) AND (NOT jsonb_path_exists(counts, '$.*?(@.type() != "number" || @ < 0)'::jsonpath))))`,
    "CHECK (((why <> 'hand'::text) OR (made_by IS NOT NULL)))",
    "CHECK ((bytes >= 0))",
  ],
  // 0073. mirrored by resection in tables.ts: numbers from 0, counts an object of numbers from 0; a ready set says what
  // it read, a draft and a running one nothing yet. The definitions are held by the trigger resection_shape.
  resection: [
    `CHECK (((jsonb_typeof(answers) = 'object'::text) AND (NOT jsonb_path_exists(answers, '$.*?(@.type() != "string")'::jsonpath))))`,
    "CHECK (((est_usd >= (0)::numeric) AND (est_usd < 'Infinity'::numeric)))",
    `CHECK (((jsonb_typeof(before_counts) = 'object'::text) AND (NOT jsonb_path_exists(before_counts, '$.*?(@.type() != "number" || @ < 0)'::jsonpath))))`,
    "CHECK (((state <> ALL (ARRAY['draft'::text, 'running'::text])) OR ((seen IS NULL) AND (moves IS NULL) AND (ready_at IS NULL))))",
    "CHECK (((state <> ALL (ARRAY['ready'::text, 'applied'::text, 'undone'::text])) OR ((seen IS NOT NULL) AND (skipped IS NOT NULL) AND (moves IS NOT NULL) AND (before_counts IS NOT NULL) AND (ready_at IS NOT NULL))))",
    // 0074 (S3.2): an applied set says when and keeps its undo; only an undone one says when it was undone.
    "CHECK (((state = 'undone'::text) = (undone_at IS NOT NULL)))",
    "CHECK (((state = ANY (ARRAY['applied'::text, 'undone'::text])) = ((applied_at IS NOT NULL) AND (undo IS NOT NULL))))",
    "CHECK ((based_on >= 1))",
    "CHECK ((facts >= 0))",
    "CHECK ((jsonb_typeof(undo) = 'object'::text))",
    "CHECK ((moves >= 0))",
    "CHECK ((seen >= 0))",
    "CHECK ((skipped >= 0))",
  ],
  // 0073. mirrored by resectionMove in tables.ts: a move moves, in order from 1
  resection_move: ["CHECK ((from_code <> to_code))", "CHECK ((n >= 1))"],
  // 0068. mirrored by roundEvent in tables.ts: a plain host of at most 253; a topic names its thing, any other kind
  // its fact
  round_event: [
    "CHECK ((((kind = 'topic'::text) AND (thing_id IS NOT NULL) AND (claim_id IS NULL)) OR ((kind <> 'topic'::text) AND (claim_id IS NOT NULL) AND (thing_id IS NULL))))",
    "CHECK (((host IS NULL) OR (((char_length(host) >= 1) AND (char_length(host) <= 253)) AND (host ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$'::text))))",
  ],
  // 0071. mirrored by looked in tables.ts: a question's code or a gap's id, and at most 20 plain hosts
  looked: [
    "CHECK (((cardinality(places) <= 20) AND (array_to_string(places, ' '::text) ~ '^([a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?( |$))*$'::text)))",
    "CHECK ((question ~ '^[A-Za-z0-9._-]{1,40}$'::text))",
  ],
  // 0064. mirrored by erasedId in tables.ts: a table's plain name
  erased_id: ["CHECK ((row_table ~ '^[a-z_]{1,63}$'::text))"],
  // 0057. mirrored by historyLine in tables.ts: an act of 1 to 60 letters, a target of at most 500, a cost from 0, an
  // object for detail, a person or an agent (never both), and a step names its task and its number (only a step does).
  history_line: [
    "CHECK (((char_length(act) >= 1) AND (char_length(act) <= 60)))",
    "CHECK ((char_length(target) <= 500))",
    "CHECK (((cost_usd >= (0)::numeric) AND (cost_usd < 'Infinity'::numeric)))",
    "CHECK ((jsonb_typeof(detail) = 'object'::text))",
    "CHECK (((person_id IS NULL) OR (worker IS NULL)))",
    "CHECK (((source = 'run_step'::text) = ((step_n IS NOT NULL) AND (task_id IS NOT NULL))))",
  ],
  // 0052. a removal names who removed and when, both or neither
  member: ["CHECK (((removed_at IS NULL) = (removed_by IS NULL)))"],
  // 0063. mirrored by invitation in tables.ts: an address in its one form (as person.email), 30 days at most, a use
  // names its membership, a revoke names who, the token's hash is 64 small hex letters
  invitation: [
    "CHECK (((email <> ''::text) AND (email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \\t\\n\\r\\f\\v]'::text)))",
    "CHECK (((expires_at > created_at) AND (expires_at <= (created_at + '30 days'::interval))))",
    "CHECK (((revoked_at IS NULL) = (revoked_by IS NULL)))",
    "CHECK (((used_at IS NULL) = (member_id IS NULL)))",
    "CHECK ((token_sha256 ~ '^[0-9a-f]{64}$'::text))",
  ],
  // 0063. mirrored by signInCode in tables.ts: 10 minutes, used in time, for exactly one door (0108 adds two), a hash
  sign_in_code: [
    "CHECK (((email <> ''::text) AND (email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \\t\\n\\r\\f\\v]'::text)))",
    "CHECK ((num_nonnulls(invitation_id, member_id, hub_invitation_id, access_id) = 1))",
    "CHECK ((code_sha256 ~ '^[0-9a-f]{64}$'::text))",
    "CHECK ((expires_at = (created_at + '00:10:00'::interval)))",
    "CHECK (((tries >= 0) AND (tries <= 5)))",
    "CHECK (((used_at IS NULL) OR (used_at < expires_at)))",
  ],
  // 0063. mirrored by signInLock in tables.ts: the fifth wrong code locks, so the count is 0 to 4
  sign_in_lock: [
    "CHECK (((email <> ''::text) AND (email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \\t\\n\\r\\f\\v]'::text)))",
    "CHECK (((wrong >= 0) AND (wrong <= 4)))",
  ],
  // 0056. mirrored by look in tables.ts; a line is one hour: it starts on the hour and its newest read is in it
  look: [
    "CHECK (((char_length(by_name) >= 1) AND (char_length(by_name) <= 200)))",
    "CHECK (((char_length(what) >= 1) AND (char_length(what) <= 300)))",
    "CHECK (((last_at >= at) AND (last_at < (at + '01:00:00'::interval))))",
    "CHECK ((at = date_trunc('hour'::text, at)))",
    "CHECK ((n >= 1))",
  ],
  // 0006. mirrored by examMarkProblems(): a mark names who gave it and when
  exam_mark: [
    "CHECK ((((marked_by IS NULL) = (marked_at IS NULL)) AND ((mark IS NULL) OR (marked_by IS NOT NULL))))",
  ],
  record: [
    // mirrored by recordProblems(): a file from outside is personal (level 3 or more) until sorted
    "CHECK (((origin <> ALL (ARRAY['upload'::text, 'share_link'::text, 'import'::text])) OR (sorted_by IS NOT NULL) OR (sensitivity >= 3)))",
    // mirrored by record.sensitivity: level 1 to 4
    "CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))",
    // 0022. mirrored by record.summary: one line of 240 characters at most
    "CHECK ((char_length(summary) <= 240))",
    // 0054: a page never repeats itself.
    "CHECK ((same_text_as <> id))",
    // 0023. a removed file has both its time and its change set, or neither
    "CHECK (((removed_at IS NULL) = (removed_by IS NULL)))",
  ],
  // mirrored by the "level" type in tables.ts: 1 to 4. 0022: page_last is not before page, page_char is not below zero,
  // pii is a list
  passage: [
    "CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))",
    "CHECK ((page_last >= page))",
    "CHECK ((page_char >= 0))",
    "CHECK (((pii IS NULL) OR (jsonb_typeof(pii) = 'array'::text)))",
  ],
  // 0011. mirrored by passageWord.weight: a word of the exact list (1) or of the plain-letter list (0.5)
  passage_word: [
    "CHECK (((weight = (1)::double precision) OR (weight = (0.5)::double precision)))",
  ],
  // 0015. mirrored by brain.card (an object) and brainProblems() (our own Brain has no phase).
  // 0016. brainProblems() too: our own Brain has no pack
  brain: [
    "CHECK (((card IS NULL) OR (jsonb_typeof(card) = 'object'::text)))",
    "CHECK (((kind <> 'own'::text) OR (phase IS NULL)))",
    "CHECK (((kind <> 'own'::text) OR (pack IS NULL)))",
    // 0039. mirrored by brain.sections_version: from 1 up
    "CHECK ((sections_version >= 1))",
    // 0037. mirrored by brainProblems in tables.ts: the erase day exactly while to_be_deleted, a copy's
    // end only on a copy, a copy never of itself, our own Brain only active or paused
    "CHECK (((life = 'to_be_deleted'::text) = (delete_after IS NOT NULL)))",
    "CHECK (((copy_ends_on IS NULL) OR (copy_of IS NOT NULL)))",
    "CHECK ((copy_of IS DISTINCT FROM id))",
    "CHECK (((kind <> 'own'::text) OR (life = ANY (ARRAY['active'::text, 'paused'::text]))))",
    // 0049. mirrored by brain.person_wait_days: 1 to 90 days
    "CHECK (((person_wait_days >= 1) AND (person_wait_days <= 90)))",
    // 0051. mirrored by brainIdentity and domain in api.ts: a bare small-letter host, a confirmed identity
    // whole (else none of it), a legal name with where it was read, only a company Brain
    "CHECK (((domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'::text) AND (domain !~ '^www\\.'::text) AND (length(domain) <= 253)))",
    "CHECK (\nCASE\n    WHEN (identity_state = 'confirmed'::text) THEN ((domain IS NOT NULL) AND (unit IS NOT NULL) AND (identity_at IS NOT NULL) AND (identity_by IS NOT NULL))\n    ELSE ((domain IS NULL) AND (unit IS NULL) AND (identity_at IS NULL) AND (identity_by IS NULL) AND (legal_name IS NULL) AND (since IS NULL))\nEND)",
    "CHECK (((identity_state = 'none'::text) OR (kind = 'company'::text)))",
    "CHECK (((legal_name IS NULL) = (legal_read_at IS NULL)))",
    "CHECK (((legal_outside IS NULL) OR (legal_name IS NOT NULL)))",
    "CHECK (((legal_read_at ~ '^https?://'::text) AND (length(legal_read_at) <= 600)))",
    "CHECK (((length(legal_name) >= 1) AND (length(legal_name) <= 300)))",
    "CHECK (((length(legal_outside) >= 1) AND (length(legal_outside) <= 253)))",
    // 0053 (A1.3). mirrored by brain.team_pauses: an object keyed by team
    "CHECK ((jsonb_typeof(team_pauses) = 'object'::text))",
    // 0083 (task F5.7). mirrored by brain.guest_questions (0 to 1000) and brain.guest_usd (0 to 100 dollars)
    "CHECK (((guest_questions >= 0) AND (guest_questions <= 1000)))",
    "CHECK (((guest_usd >= (0)::numeric) AND (guest_usd <= (100)::numeric)))",
    // 0083 (task F5.7, review). mirrored by brain.guest_month_usd (0 to 1000 dollars a calendar month)
    "CHECK (((guest_month_usd >= (0)::numeric) AND (guest_month_usd <= (1000)::numeric)))",
    // 0077 (F3.1). mirrored by brainProblems in tables.ts: our own Brain has no colour, every other Brain has one
    "CHECK (((kind = 'own'::text) = (color IS NULL)))",
  ],
  // 0016. mirrored by thingType in tables.ts: every word is filled in
  thing_type: [
    "CHECK (((pack <> ''::text) AND (key <> ''::text) AND (label <> ''::text) AND (plural <> ''::text) AND (area <> ''::text)))",
  ],
  // 0016. mirrored by brainType in tables.ts: every word is filled in, and an approved type names its person
  brain_type: [
    "CHECK (((key <> ''::text) AND (label <> ''::text) AND (plural <> ''::text) AND (area <> ''::text)))",
    "CHECK (((state <> 'approved'::text) OR (approved_by IS NOT NULL)))",
  ],
  // 0055. mirrored by relationKindProblems in tables.ts: a Brain or a pack; words filled in; a code-only word is
  // shared; only a Brain's own word names who heard it and who kept it
  relation_kind: [
    "CHECK (((brain_id IS NULL) <> (pack IS NULL)))",
    "CHECK (((key <> ''::text) AND (key = btrim(key)) AND (label <> ''::text) AND (pack <> ''::text) AND (array_position(words, NULL::text) IS NULL) AND (array_position(words, ''::text) IS NULL)))",
    "CHECK (((NOT code_only) OR (brain_id IS NULL)))",
    "CHECK (((brain_id IS NOT NULL) OR ((proposed_by IS NULL) AND (approved_by IS NULL))))",
  ],
  thing: [
    "CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))",
    "CHECK (((sensitivity_stated >= 1) AND (sensitivity_stated <= 4)))",
  ],
  // 0039. mirrored by section in tables.ts and scripts/lib/config.ts: a grey only for a section that is ours only
  section: [
    "CHECK (((sensitivity_floor >= 1) AND (sensitivity_floor <= 4)))",
    "CHECK (((char_length(definition) >= 1) AND (char_length(definition) <= 2000)))",
    "CHECK ((us_only OR (color <> ALL (ARRAY['grey-4'::text, 'grey-5'::text]))))",
  ],
  // 0039. mirrored by brainSection in tables.ts: a name of 1 to 60 letters, a definition of 1 to 2000
  brain_section: [
    "CHECK (((char_length(definition) >= 1) AND (char_length(definition) <= 2000)))",
    "CHECK (((char_length(name) >= 1) AND (char_length(name) <= 60)))",
  ],
  // 0058. mirrored by brainRule in tables.ts: a dotted lower-case key of at most 80, a number or a text of 1 to 40
  brain_rule: [
    "CHECK (((jsonb_typeof(value) = 'number'::text) OR ((jsonb_typeof(value) = 'string'::text) AND ((char_length((value #>> '{}'::text[])) >= 1) AND (char_length((value #>> '{}'::text[])) <= 40)))))",
    "CHECK (((key ~ '^[a-z][a-z0-9_]*(\\.[a-z0-9_]+)+$'::text) AND (char_length(key) <= 80)))",
  ],
  // 0012. mirrored by recordSeen.level (1 to 4) and recordSeen.areas (never empty)
  record_seen: ["CHECK (((level >= 1) AND (level <= 4)))", "CHECK ((cardinality(areas) > 0))"],
  // mirrored by runStep.cost_usd: never below zero, and a real number (not NaN, not infinite)
  run_step: ["CHECK (((cost_usd >= (0)::numeric) AND (cost_usd < 'Infinity'::numeric)))"],
  // mirrored by task.held_usd: never below zero, and a real number (not NaN, not infinite)
  task: [
    "CHECK (((held_usd >= (0)::numeric) AND (held_usd < 'Infinity'::numeric)))",
    // 0040. mirrored by taskProblems(): a step waits for a person with a reason, since and until in order, no lease
    "CHECK ((((state = 'person'::text) = (wait_reason IS NOT NULL)) AND ((state = 'person'::text) = (wait_since IS NOT NULL)) AND ((state = 'person'::text) = (wait_until IS NOT NULL)) AND ((state = 'person'::text) OR (wait_item IS NULL)) AND ((state <> 'person'::text) OR ((wait_until > wait_since) AND (lease_until IS NULL)))))",
    // 0040. mirrored by taskProblems(): a stop reason only when stopped; "ended" exactly when a person is named
    "CHECK ((((stop_reason IS NULL) OR (state = 'stopped'::text)) AND ((ended_by IS NOT NULL) = (COALESCE(stop_reason, ''::text) = 'ended'::text))))",
    // 0042. mirrored by taskProblems(): an upload task is a first task, never open, no money, its drop named once
    "CHECK ((((kind = 'upload'::text) = (worker = 'upload'::text)) AND ((kind <> 'upload'::text) OR COALESCE(((parent_id IS NULL) AND (budget_usd = (0)::numeric) AND (state = ANY (ARRAY['done'::text, 'stopped'::text])) AND (jsonb_typeof(input) = 'object'::text) AND ((input - 'batch_id'::text) = '{}'::jsonb) AND (COALESCE((input ->> 'batch_id'::text), ''::text) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND (dedupe = ('upload:'::text || (input ->> 'batch_id'::text)))), false))))",
    // 0042. mirrored by taskProblems(): a result on a first task only, both or neither; an upload's is its drop
    "CHECK ((((result_kind IS NULL) = (result_id IS NULL)) AND ((result_kind IS NULL) OR (parent_id IS NULL)) AND ((kind <> 'upload'::text) OR COALESCE(((result_kind = 'batch'::text) AND ((result_id)::text = (input ->> 'batch_id'::text))), false))))",
  ],
  // 0040. mirrored by jobNote.body: never empty, at most 2,000 characters
  job_note: ["CHECK (((body <> ''::text) AND (char_length(body) <= 2000)))"],
  // mirrored by shareOpen.seconds: between no time and one day
  share_open: [
    "CHECK (((seconds IS NULL) OR ((seconds >= 0) AND (seconds <= 86400))))",
    // 0081 (contract line F5.6). mirrored by shareOpen.part (SHARE_PARTS): no part (a page open) or one of the four
    "CHECK (((part IS NULL) OR (part = ANY (ARRAY['map'::text, 'report'::text, 'card'::text, 'questions'::text]))))",
  ],
  section_summary: ["CHECK (((sensitivity >= 1) AND (sensitivity <= 4)))"],
  // mirrored by person.email: not empty, no A to Z in capitals, no space, tab or line break
  person: [
    "CHECK (((email <> ''::text) AND (email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \\t\\n\\r\\f\\v]'::text)))",
  ],
};
