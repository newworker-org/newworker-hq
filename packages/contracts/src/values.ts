// The allowed values. Most mirror a check in db/migrations/0001_core.sql.
// The drift test compares those with the database, so a change here without a migration fails.

import { CUSTOMER_CHECKED_VALUES } from "./customer.js";
import { HUB_CHECKED_VALUES } from "./hub-tables.js";
import { WORK_CHECKED_VALUES } from "./workspace-tables.js";

/** 0052 adds "customer": a customer's person. Not one of us: sees no money, never enters through our door. */
export const PERSON_ROLES = ["founder", "engineer", "guest", "customer"] as const;
/** 0052. A customer's person in their Brain: Sahip (owner) or Üye (member). */
export const MEMBER_ROLES = ["owner", "member"] as const;

export const BRAIN_KINDS = ["own", "company", "sector"] as const;
export const BRAIN_STATES = ["ours", "target", "prospect", "customer", "sector"] as const;
/**
 * 0037: whether a Brain works. "archived" left BRAIN_STATES for this list. The moves the database allows:
 * active <-> paused, active or paused -> archived, archived -> active, archived <-> to_be_deleted.
 * Our own Brain is only ever active or paused.
 */
export const BRAIN_LIVES = ["active", "paused", "archived", "to_be_deleted"] as const;
export type BrainLife = (typeof BRAIN_LIVES)[number];
/** 0051: whether a person confirmed the Brain's identity at "Bu mu?" (task R3.1). */
export const IDENTITY_STATES = ["none", "confirmed"] as const;
/** 0051: what a Brain is about when its site is a brand, a franchisor or a group: the company, its network, the group. */
export const BRAIN_UNITS = ["company", "network", "group"] as const;
export type BrainUnit = (typeof BRAIN_UNITS)[number];
/** 0037: a closed Brain is read only and a share link reads nothing of it (api.md: 409 brain_archived). */
export const isClosedLife = (life: BrainLife): boolean =>
  life === "archived" || life === "to_be_deleted";
/** 0037: the moves of a Brain's life, as the trigger `brain_life_move` allows them. */
export const BRAIN_LIFE_MOVES: Record<BrainLife, readonly BrainLife[]> = {
  active: ["paused", "archived"],
  paused: ["active", "archived"],
  archived: ["active", "to_be_deleted"],
  to_be_deleted: ["archived"],
};
/** 0015: where a company stands with us. Our own Brain has none (null). */
export const PHASES = ["P0", "P1", "P2", "P3", "P4", "P5"] as const;
/** 0015: the phase the old state gives, as the migration filled it and as a new Brain starts. */
export const PHASE_OF_STATE = {
  ours: null,
  target: "P0",
  prospect: "P1",
  customer: "P3",
  sector: "P0",
} as const;

export const RECORD_KINDS = [
  "web",
  "file",
  "note",
  "registry",
  "notice",
  "meeting",
  "own",
] as const;
export const RECORD_ORIGINS = [
  "crawl",
  "upload",
  "typed",
  "lookup",
  "share_link",
  "import",
] as const;
/** What the Sorter calls a document. docs/contracts/intake.md says which worker reads which kind. */
export const DOC_KINDS = [
  "report",
  "web_page",
  "long_document",
  "meeting_note",
  "transcript",
  "offer",
  "invoice",
  "contract",
  "cv",
  "sheet",
  "structured",
  "mail",
  "other",
] as const;
/** Who sorted a record: a rule, the Sorter's model call, or a person. Empty means nobody yet. */
export const RECORD_SORTED_BY = ["rule", "model", "hand"] as const;
/**
 * Records that came from outside (a dropped file, a file sent through a share link, a loaded
 * sheet). They are level 3 or more until sorted_by says who sorted them.
 */
export const RECORD_ORIGINS_FROM_OUTSIDE = ["upload", "share_link", "import"] as const;
/** Where a record's own date came from: written in it, taken from the file, or not known. */
export const DOC_DATE_BASES = ["stated", "file", "none"] as const;
/** Sensitivity levels: 1 public, 2 internal, 3 personal data, 4 secret. There is no default. */
export const SENSITIVITY_LEVELS = [1, 2, 3, 4] as const;
/**
 * The highest level a share link can ever read. The database holds this cap in its row rules.
 * test/db/policies.test.ts fails when the rules say another number.
 */
export const SHARE_LINK_MAX_SENSITIVITY = 2;
/**
 * The kinds of thing that are a person. The database gives them level 3 in any section, and so
 * every claim about them. thing.kind has no "person": a person at a company is a "role".
 * test/db/policies.test.ts fails when the database says otherwise.
 */
export const THING_KINDS_PERSON = ["role"] as const;
/**
 * The record service's own two workers. Its database role takes only their tasks, writes only
 * their steps and beats, and reads only their step numbers, switches and current cards.
 * test/db/policies.test.ts fails when the rules name others.
 */
export const RECORD_SERVICE_WORKERS = ["parser", "fetcher"] as const;
/**
 * The events the record service may start a follow-up task on: a worker whose current card
 * names one of these in starts_on. test/db/policies.test.ts fails when the database says others.
 */
export const RECORD_SERVICE_EVENTS = ["record.parsed"] as const;
export const RECORD_STATES = [
  "received",
  "parsed",
  "needs_ocr",
  "sorted",
  "read",
  "needs_you",
  "skipped",
  "failed",
] as const;

/**
 * 0016. A company's own type: proposed by a worker, approved by a person, retired when no longer wanted.
 * 0020: "dismissed" is a proposal a person said no to. It never types a thing and its key stays taken, so it is never proposed again.
 */
export const BRAIN_TYPE_STATES = ["proposed", "approved", "retired", "dismissed"] as const;

/** How a file came: in one call, or in parts. */
export const UPLOAD_HOWS = ["one_call", "parts"] as const;
export const UPLOAD_STATES = ["sending", "kept", "seen", "refused", "aborted", "failed"] as const;
export const RECORD_PART_STATES = ["queued", "parsed", "needs_ocr", "failed"] as const;
export const CHANGE_SET_KINDS = [
  "fix",
  "remove_file",
  "replace_file",
  "resort_file",
  "release_rule",
] as const;
export const CHANGE_SET_STATES = [
  "proposed",
  "approved",
  "applying",
  "applied",
  "undoing",
  "undone",
  "dismissed",
  "failed",
] as const;
export const CHANGE_LINE_ACTIONS = ["retire", "replace", "release"] as const;
export const CHANGE_LINE_STATES = ["waiting", "applied", "undone"] as const;
export const GOLD_CASE_STATES = ["active", "retired"] as const;
/** 0032. What a result row measured (page 2: measuring). How often it runs is the set's name, not a kind. */
export const MEASURE_KINDS = [
  "answers",
  "exam",
  "facts",
  "files",
  "reading",
  "search",
  "freshness",
  "safety",
  "research",
  "team",
  "maker",
] as const;
/** 0032. What started a measure: a person by hand, a change that can alter answers, or the schedule. */
export const MEASURE_STARTS = ["hand", "change", "schedule"] as const;
/** 0032. What the keep rule said when a result was weighed against an earlier one. */
export const MEASURE_VERDICTS = ["keep", "drop", "needs_yes"] as const;
/** 0032. A person's answer to a needs_yes result. */
export const MEASURE_DECISIONS = ["yes", "no"] as const;
/** 0039. The colours a Brain may give a section: token names of design/README.md, never hex. */
export const DATA_COLORS = ["data-1", "data-2", "data-3", "data-4", "data-5", "data-6"] as const;
/** 0039. The colours of a kind's section: a data colour, or a grey for a section that is ours only. */
export const SECTION_COLORS = [...DATA_COLORS, "grey-4", "grey-5"] as const;
export type DataColor = (typeof DATA_COLORS)[number];
export type SectionColor = (typeof SECTION_COLORS)[number];
/** 0039. Each colour token's value, as design/README.md gives it. For pages that are not the screen (the deck). */
export const COLOR_HEX: Readonly<Record<SectionColor, string>> = {
  "data-1": "#5BA4F5",
  "data-2": "#F2A54A",
  "data-3": "#B98CF2",
  "data-4": "#FFFFFF",
  "data-5": "#4CC38A",
  "data-6": "#F07178",
  "grey-4": "#73736E",
  "grey-5": "#9C9C96",
};
/** 0036. The parts of the house that write a beat on every round: the worker loop and the file reader. */
export const HOUSE_PARTS = ["loop", "reader"] as const;
/**
 * 0036. The codes of the "Şimdi" alarms (page 7, step 4d). Alarm 1: loop_silent, work_untaken, reader_silent.
 * Alarm 2 (the HQ or its database does not answer) lives in the outside watcher only. 3: copy_failed, night_missed.
 * 4: restore_failed. 5: money_cap. 6: seal_failed. Nothing writes the codes of 3 to 6 yet.
 */
export const ALARM_CODES = [
  "loop_silent",
  "work_untaken",
  "reader_silent",
  "copy_failed",
  "night_missed",
  "restore_failed",
  "money_cap",
  "seal_failed",
] as const;
/** 0017. What a report is about: the whole Brain, a group (a type) or one thing. */
export const REPORT_SCOPES = ["brain", "group", "thing", "batch"] as const;
/**
 * 0062. What a whole-Brain report is: the guest edition (the room edition, "Misafir sürümü"), the Brain's first
 * report of its own ("İlk araştırma raporu" or "İlk okuma raporu") or every later one ("Bizim görüşümüz", never
 * shown to a customer). A report of a group, a thing or a drop has no kind.
 */
export const REPORT_KINDS = ["guest", "first", "our_view"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
/** P.1. The most reports `GET reports` (the list, no scope) gives: the newest ones. */
export const REPORT_LIST_MAX = 1000;
/** P.1. The longest a report's title is: its lead line, cut with "…" past this many characters. */
export const REPORT_TITLE_MAX = 160;
/**
 * Contract line D-R1 (migration 0090). The three styles of a report sheet: Profil (a company or a part of it), İş (a
 * piece of work, with its step line) and Görüş (our view). The guest edition is not a style.
 */
export const REPORT_STYLES = ["profil", "is", "gorus"] as const;
export type ReportStyle = (typeof REPORT_STYLES)[number];
/**
 * D-R1. The blocks a sheet may hold, each one drawing. `compare` comes after v1. Each block's `data` has its own shape
 * (`reportBlock` in tables.ts).
 */
export const REPORT_BLOCK_KINDS = [
  "timeline",
  "share",
  "ranked",
  "links",
  "quote",
  "areas",
] as const;
export type ReportBlockKind = (typeof REPORT_BLOCK_KINDS)[number];
/**
 * D-R1. The least a block holds, or it is not drawn: events of a timeline, parts of a share, rows of a ranked table,
 * things around the centre of a links block. A quote is one quote; the areas block is always drawn, also empty. The
 * contract refuses a sheet whose block holds fewer; a topic file (config/report-topics/, task R1) may ask for more,
 * never for fewer.
 */
export const REPORT_BLOCK_MIN: Readonly<Record<ReportBlockKind, number>> = {
  timeline: 3,
  share: 2,
  ranked: 3,
  links: 3,
  quote: 1,
  areas: 0,
};
/** D-R1. The most of each part of a sheet: lines under the headline, figures, readings, blocks. */
export const REPORT_SHEET_MAX = { under: 2, figures: 6, readings: 3, blocks: 6 } as const;
/** D-R1 (migration 0090, the check report_topic_shape). A topic key: the name of its file in config/report-topics/. */
export const REPORT_TOPIC_PATTERN = /^[a-z0-9-]{1,40}$/;
/** 0017. What a worker makes that is not a report. Only the deck in v1. */
export const OUTPUT_KINDS = ["deck"] as const;
/** 0017. A deck is a draft, approved in the Queue by a person, then sent. */
export const OUTPUT_STATES = ["draft", "approved", "sent"] as const;
/** 0017. Ten wrong codes lock a share link. The database holds the number (share_unlock). */
export const SHARE_LINK_MAX_TRIES = 10;
/** 0017. "5 gün uzat": a link's end moves by this many days (share_extend). */
export const SHARE_LINK_EXTEND_DAYS = 5;
/** 0080 (contract line F5.5). "Kimin için": who a share link was made for, at most this many characters. */
export const SHARE_LINK_MADE_FOR_MAX = 80;
/**
 * 0081 (contract line F5.6). The parts of a prospect's page a visit may note as seen ("Kim ne gördü"): the Map, the
 * link's report, the company card, and the questions (asked by the guest, F5.7). A share_open row with no part is a
 * page open.
 */
export const SHARE_PARTS = ["map", "report", "card", "questions"] as const;
export type SharePart = (typeof SHARE_PARTS)[number];
/** Task F5.7 (0083). A prospect's question through a share link: at most this many characters, after the trim. */
export const SHARE_QUESTION_MAX = 500;
/** Task F5.7. The state of a prospect's question as the guest reads it (share_answer): waiting, answered, or not. */
export const SHARE_ANSWER_STATES = ["pending", "done", "failed"] as const;
/** Task F5.7 (0083). Each link of a Brain asks at most brain.guest_questions questions (default and range). */
export const GUEST_QUESTIONS_DEFAULT = 20;
export const GUEST_QUESTIONS_MAX = 1000;
/** Task F5.7 (0083). Each link of a Brain spends at most brain.guest_usd dollars (default and range). */
export const GUEST_USD_DEFAULT = 2;
export const GUEST_USD_MAX = 100;
/**
 * Task F5.7, review (0083). All guest questions of a Brain spend at most brain.guest_month_usd dollars in one calendar
 * month (UTC), with or without a package (default and range). The lead's ceiling, waiting on the coordinator.
 */
export const GUEST_MONTH_USD_DEFAULT = 10;
export const GUEST_MONTH_USD_MAX = 1000;

export const THING_KINDS = [
  "org",
  "role",
  "project",
  "system",
  "place",
  "topic",
  "offer",
  "build",
  "worker",
  "money",
  "company",
  "product",
  "brand",
  "other",
] as const;

export const CLAIM_KINDS = [
  "fact",
  "quote",
  "signal",
  "guess",
  "idea",
  "gap",
  "need",
  "ask",
  "promise",
  "objection",
  "decision",
  "lesson",
  "wish",
  "relation",
  // R4.2 (0071, list 3 line 4): a target, a goal or a forecast is its own kind, never a fact.
  "target",
] as const;
/**
 * R4.2 (0071, list 3 lines 3 to 5 and 8): what a fact carries. Scope: whom it is about. Screen words in
 * CLAIM_SCOPE_WORDS. An empty scope means "not said".
 */
export const CLAIM_SCOPES = ["company", "group", "sister", "sector", "world", "abroad"] as const;
export const CLAIM_SCOPE_WORDS: Record<(typeof CLAIM_SCOPES)[number], string> = {
  company: "bu şirket",
  group: "grup",
  sister: "kardeş marka",
  sector: "sektör",
  world: "dünya",
  abroad: "yurt dışı",
};
/** A rule's state: planlı, yürürlükte, kalktı. */
export const RULE_STATUSES = ["planned", "in_force", "withdrawn"] as const;
/** An old measure (a count true on a date, which a newer one replaces) apart from an old event (it stays so). */
export const TIME_KINDS = ["measure", "event"] as const;
/** A question a round looked for without an answer: "bakıldı, yok" or "engellendi" (never "kamuya açık değil"). */
export const LOOKED_STATES = ["none", "blocked"] as const;
export const LOOKED_WORDS: Record<(typeof LOOKED_STATES)[number], string> = {
  none: "bakıldı, yok",
  blocked: "engellendi",
};
/** A worker may write these kinds without a passage. Every other kind from a worker needs one. */
export const CLAIM_KINDS_WITHOUT_PASSAGE = ["guess", "idea", "gap", "lesson"] as const;
/** These kinds are for us (seen_by "us"), never for the room: rule 5 in docs/contracts/data.md. */
export const CLAIM_KINDS_NEVER_FOR_ROOM = ["guess", "idea", "objection"] as const;
/**
 * Where the period a claim was true came from (technical book T4.3):
 * stated in the text, a relative date resolved against the document's date,
 * assumed from the document's date, or taken from the file's own date.
 */
export const CLAIM_DATE_BASES = ["stated", "relative", "assumed", "file"] as const;
export const CLAIM_LIKELIHOODS = ["very likely", "likely", "roughly even", "unlikely"] as const;
export const CLAIM_SEEN_BY = ["us", "room"] as const;
export const CLAIM_ORIGINS = ["worker", "hand", "meeting", "share_link", "import"] as const;
export const CLAIM_STATES = ["proposed", "live", "closed", "superseded", "rejected"] as const;
/**
 * How far a claim is trusted, beside its state (migration 0006). Draft: written, not yet checked.
 * Checked: the Checker said it holds. Confirmed: a person said so. On screen every claim is a "fact".
 * A share link reads only CLAIM_TRUST_SHAREABLE. test/db/policies.test.ts fails when the rule says others.
 */
export const CLAIM_TRUST = ["draft", "checked", "confirmed"] as const;
export const CLAIM_TRUST_SHAREABLE = ["checked", "confirmed"] as const;
/** The Checker's verdict on one draft. Only "holds" makes a claim checked. */
export const CHECK_VERDICTS = ["holds", "broken", "not_sure"] as const;
/** The kinds of hard key a claim may carry. A name alone is never a key. */
export const CLAIM_KEY_KINDS = ["email", "tax_no", "registry_no", "contract_no"] as const;
export const CLAIM_TIES = [
  "closes",
  "scores_right",
  "scores_wrong",
  "clashes",
  "rests_on",
  // 0020: a clash between two facts that a person decided (both are true). A `clashes` pair with a `settled` tie between
  // the same two facts, in either direction, is not "in clash" (data.md).
  "settled",
] as const;

export const TASK_KINDS = [
  "research",
  "move",
  "manual",
  "intake",
  "ask",
  "test",
  "summary",
  "check",
  "match",
  "exam",
  // 0042 (C6). The first task of a drop's job: worker "upload", no steps, never queued. Its state is read from the drop.
  "upload",
] as const;
/** 0042 (C6). What a job's result is: the drop it made, a report it wrote, or an output (the deck). */
export const JOB_RESULT_KINDS = ["batch", "report", "output"] as const;
/** 0042 (C6). How far back the left strip looks for a person's upload jobs that are still open. */
export const UPLOAD_JOB_DAYS = 7;
export const TASK_TRIGGERS = ["schedule", "ask", "event", "hand"] as const;
/**
 * "waiting": a record-service follow-up waiting for the loop to give it money. "person" (0040): a step waits for a
 * person ("Sizi bekliyor"), with one of TASK_WAIT_REASONS.
 */
export const TASK_STATES = [
  "queued",
  "running",
  "done",
  "failed",
  "stopped",
  "waiting",
  "person",
] as const;
/** 0040. Why a step waits for a person: an approval at a gate (onay), a question the agent asks (soru), a cap (sınır). */
export const TASK_WAIT_REASONS = ["approve", "question", "cap"] as const;
/**
 * 0040. Why a task stopped: a person pressed "İşi bitir" (ended), a cap was not raised (cap), nobody answered by
 * wait_until (wait_expired), the Brain was paused, archived or erased (brain). Null on older stops.
 */
export const TASK_STOP_REASONS = ["ended", "cap", "wait_expired", "brain"] as const;
/**
 * 0040. A waiting step ends after this many days unless the code sets another wait_until. 0049: each Brain has its own
 * number (brain.person_wait_days, 1 to 90); this is its default.
 */
export const PERSON_WAIT_DAYS = 7;
/** 0049. The bounds of brain.person_wait_days. */
export const PERSON_WAIT_DAYS_MIN = 1;
export const PERSON_WAIT_DAYS_MAX = 90;
/**
 * A1.1. The caps a person raises from their "spend" card ("Sınırı yükselt"): the step's own cap (task.budget_usd) and a
 * research round's cap (the round root's budget_usd). A step stopped by one of these waits for the person (reason cap);
 * any other cap (the card's, a named run's, the Brain's month, the month) stops it, with the stop reason cap.
 */
export const RAISABLE_CAPS = ["run", "round"] as const;

export const RUN_STEP_KINDS = ["model", "tool", "action", "note"] as const;
export const RUN_STEP_STATES = ["ok", "failed", "skipped", "blocked"] as const;
/**
 * 0019 (contract PR 2). One list of reasons for a step that failed, was skipped or was blocked (`run_step.reason`), for
 * a record that was not read (`record.meta.reason`), for an upload and for a page range. The screens show the code
 * (Sorunlar, the trace), never a free text. Where the record service writes plain words today (the reading part, until
 * task F2), a reader takes them as `other`.
 * The fetch codes are the ones the record service writes (`services/record/src/record_service/fetching/`).
 */
export const REASON_CODES = [
  // money and switches
  "cap",
  "no_room",
  "paused",
  "brain_archived",
  // Contract PR 3 (change 17): the Brain holds back level 3 text, so a model call that carries it is not sent. Its step is `skipped`.
  "held_back",
  // the model
  "model_down",
  "provider_refused",
  "maybe_billed",
  "timeout",
  "bad_reply",
  "tool_errors",
  // an address or a page (the fetcher)
  "robots",
  "never_listed",
  "never_load",
  "refused_address",
  "credentials_in_address",
  "network_error",
  "http_error",
  "too_many_redirects",
  "not_text_or_pdf",
  "encoded",
  "too_large",
  "duplicate",
  // a file
  "seen",
  "no_text",
  "needs_ocr",
  "password",
  "damaged",
  "unsupported",
  "hash_mismatch",
  "moved",
  "other",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];
/** From docs/contracts/events.md. The database does not check this list: code must. */
export const RUN_STEP_VERBS = [
  "queued",
  "found",
  "fetched",
  "read",
  "wrote",
  "guessed",
  "doubted",
  "checked",
  "flagged",
  "merged",
  "sorted",
  "asked",
  "scored",
  "learned",
  "briefed",
  "stopped",
  "skipped",
  "failed",
  "ran",
] as const;

export const WORKER_BEAT_STATES = ["working", "waiting", "idle"] as const;
/**
 * A request sent by the batch door (0048, contract list 4, CA4). The first three are still out; the rest are its end:
 * the provider's four result types, "maybe_billed" (the send's answer was lost, or no result came for it) and
 * "not_sent" (it never left).
 */
export const MODEL_BATCH_STATES = [
  "gathering",
  "sending",
  "open",
  "succeeded",
  "errored",
  "expired",
  "canceled",
  "maybe_billed",
  "not_sent",
] as const;
export const WORKER_CARD_STATUSES = ["draft", "waiting", "current", "rejected", "retired"] as const;

/** From docs/contracts/events.md. A worker's card names one of these, never a model. */
export const ROUTING_JOBS = [
  "read",
  "check",
  "plan",
  "guess",
  "argue",
  "meet",
  "score",
  "sort",
  "answer",
  "coordinate",
  "meaning",
  // 0018 (v1): the reporter, who writes a report at three levels.
  "report",
  // Contract PR 2: a web search through the money wrapper, with its own route. Its price per search stays in
  // config/web-search.yaml (claude.usd_per_search, serper.usd_per_search).
  "search",
  // Contract PR 3 (change 10): the Düzeltici's fix, routed and capped on its own. Its model is the one `check` names.
  "fix",
  // 0055 (page 8, T8-2): the link step ("Bağlayıcı", workers/linker.yaml). Its own route, on the model `report`
  // names: T8-1 measured the link gate on it (plan-thursday/reports/link-gate-T8-1.md).
  "link",
] as const;

/** The keys of the budget table, in dollars. The database does not check this list. */
export const BUDGET_SCOPES = ["run:light", "run:standard", "run:deep", "month", "ask"] as const;
/**
 * 0018 (v1): a budget scope may also be "team:<key>", dollars a month for one team of config/teams.yaml. The money
 * wrapper checks it as a fourth cap, beside the worker's, the run's and the month's. No team budget is set yet.
 */
export const TEAM_BUDGET_PREFIX = "team:";
export const isTeamBudgetScope = (scope: string): scope is `team:${string}` =>
  /^team:[a-z][a-z0-9_-]*$/.test(scope);

/** 0019. What a row of phase_event says: a tick, a tick taken back (untick), or a move of the Brain's phase. */
export const PHASE_EVENT_KINDS = ["tick", "untick", "move"] as const;
/** The longest note on a tick or a move. */
export const PHASE_NOTE_MAX = 500;
export type PhaseGateItem = { readonly id: string; readonly auto: boolean; readonly exam: boolean };
/**
 * 0019. What a Brain must have to leave each phase: ids with their flags, exactly the ids and flags of
 * `apps/hq/src/frame/phases.ts` (a test in apps/hq holds that). `auto` items are ticked by the system, from a fact or a row
 * it saw, and say where from (`phase_event.source`). The others take a hand tick (`POST phase/ticks`). `exam` marks the
 * exam gate. P5 is the last phase: it has no gate. The words stay on the screen; only ids live here.
 */
export const PHASE_GATES = {
  P0: [
    { id: "p0-dis-beyin", auto: true, exam: false },
    { id: "p0-gorusme", auto: false, exam: false },
    { id: "p0-not", auto: true, exam: false },
  ],
  P1: [
    { id: "p1-siparis", auto: false, exam: false },
    { id: "p1-veri", auto: false, exam: false },
    { id: "p1-hesap", auto: true, exam: false },
  ],
  P2: [{ id: "p2-paket", auto: true, exam: false }],
  P3: [
    { id: "p3-yukleme", auto: true, exam: false },
    { id: "p3-anladik", auto: false, exam: false },
    { id: "p3-sorular", auto: true, exam: false },
  ],
  P4: [
    { id: "p4-sinav", auto: true, exam: true },
    { id: "p4-kabul", auto: false, exam: false },
  ],
} as const satisfies Record<string, readonly PhaseGateItem[]>;
export const PHASE_GATE_ITEMS: readonly PhaseGateItem[] = Object.values(PHASE_GATES).flat();
/**
 * Contract line C1 (10 Dec 2026). Who owes each gate item, for Beyinler's "Sıradaki adım": `us` (bizde: a person of
 * ours), `them` (onlarda: the company), `team` (ekipte: an agent team or the system). Claude's reading of each item,
 * his to change; kept apart from PHASE_GATES so the screen's copy of the gate stays as it is.
 */
export const GATE_OWNERS = ["us", "them", "team"] as const;
export const PHASE_GATE_OWNER: Record<
  (typeof PHASE_GATE_ITEMS)[number]["id"],
  (typeof GATE_OWNERS)[number]
> = {
  "p0-dis-beyin": "team",
  "p0-gorusme": "us",
  "p0-not": "team",
  "p1-siparis": "them",
  "p1-veri": "them",
  "p1-hesap": "team",
  "p2-paket": "team",
  "p3-yukleme": "them",
  "p3-anladik": "us",
  "p3-sorular": "them",
  "p4-sinav": "team",
  "p4-kabul": "them",
};
/** Contract line C1. The health word of a Brain (page 7): fixed rules, never a score. */
export const HEALTH_WORDS = ["iyi", "izle", "zayif"] as const;

export const QUEUE_ITEM_KINDS = [
  "clash",
  "score",
  "promise",
  "approve",
  "sort",
  "proposal",
  "correction",
  "answer",
  "spend",
  "match",
  // 0049 (A1.1, R10): a step's question to a person ("Sizi bekliyor", soru); its payload is questionPayload (api.ts).
  "question",
  // 0060 (contract list 7, line 14): a Brain's month spend passed 80% or 100% of its allowance; once per level a month.
  "allowance",
  // 0072 (plan 6, S4.1b): a danger request that waits for a second founder; closed by the danger routes, not here.
  "danger",
  // 0072: a Brain marked for deletion reached its day (the erase may run now); a person marks it seen.
  "danger_day",
] as const;
export const QUEUE_ITEM_STATES = ["open", "done", "dismissed"] as const;
/**
 * 0020. The decisions each kind of queue item takes (`POST /api/queue/:id/decide`, api.md C7). The decision word is kept in
 * `queue_item.decision` (the database has no check on it: rows written before 0020 may hold other words). A fact item is a
 * waiting fact (kind `approve` with a claim); "dismiss" on it, and "wrong" on a spot check, need a reason of REJECT_REASONS.
 * A reason is refused with any other decision.
 */
export const DECISIONS_OF = {
  approve: ["approve", "dismiss"],
  clash: ["keep_old", "take_new", "both_true"],
  score: ["right", "wrong"],
  proposal: ["approve", "dismiss"],
  promise: ["approve", "dismiss"],
  sort: ["approve", "dismiss"],
  correction: ["approve", "dismiss"],
  answer: ["approve", "dismiss"],
  // A1.1: approve is "Sınırı yükselt" (with the new cap, `cap_usd`, when steps wait on the cap); dismiss is "Bitir".
  spend: ["approve", "dismiss"],
  match: ["approve", "dismiss"],
  // 0049 (A1.1, R10): the person picks one of the question's choices (`choice`). Ending the job is "İşi bitir".
  question: ["choose"],
  // 0060: a notice; the person marks it seen. Nothing else changes (the money wrapper's caps stay as they are).
  allowance: ["dismiss"],
  // 0072: Onayla and Reddet are POST danger/:id/confirm and /cancel; the decide call takes nothing here.
  danger: [],
  danger_day: ["dismiss"],
} as const satisfies Record<(typeof QUEUE_ITEM_KINDS)[number], readonly string[]>;

/**
 * 0020 (contract PR 2). The fixed reasons for a person's "no" on a fact (dismiss of a waiting fact, "wrong" on a spot
 * check). Screen words: yanlış okundu, eski, yanlış şeye bağlı, gizli kalmalı, gereksiz.
 */
export const REJECT_REASONS = [
  "misread",
  "outdated",
  "wrong_thing",
  "keep_private",
  "not_needed",
] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

/**
 * 0020 (contract PR 2). What a batch did to a fact (`claim.change_kind`), written once by the Sorter in the statement that
 * sorts the fact. It is what the batch did, not where the fact stands now: a clash decided later keeps "clash".
 * Screen words, in order: Çelişki, Onaylı bilgiye dokunuyor, Riskli alan, Düşük güven, Güncellenen, Doğrulayan,
 * Kapanan boşluk, Yeni şey, Yeni bilgi.
 */
export const CLAIM_CHANGE_KINDS = [
  "clash",
  "touches_confirmed",
  "risky_area",
  "low_confidence",
  "updated",
  "confirms",
  "closes_gap",
  "new_thing",
  "new_fact",
] as const;
/**
 * Two more kinds belong to a file, never to a fact, and are counted in `tally` only: Tekrar (a file already in the Brain)
 * and Okunamayan (a file that could not be read, was refused or held personal data).
 */
export const FILE_CHANGE_KINDS = ["repeat", "unread"] as const;
export const CHANGE_KINDS = [...CLAIM_CHANGE_KINDS, ...FILE_CHANGE_KINDS] as const;
export type ClaimChangeKind = (typeof CLAIM_CHANGE_KINDS)[number];
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/** 0020. A clash group is open until a person decides it once. */
export const CLASH_GROUP_STATES = ["open", "decided"] as const;
/** What a person may say about a clash: keep the old fact, take the new one, or both are true (a `settled` tie). */
export const CLASH_DECISIONS = ["keep_old", "take_new", "both_true"] as const;

/**
 * Contract PR 2 (B3). Why the Sorter held a fact for a person (data.md, "The Sorter's queue items"). One fact may have
 * several. The first of them, in this order, gives the item's fixed title: Çelişki (clash), Onaylı bilgiye dokunuyor
 * (touches_confirmed), Riskli alan: Para ve kurallar (area_money), Riskli alan: İnsanlar (area_people), Düşük güven
 * (low_confidence). "not_compared" says the Sorter could not compare the fact with the Brain (no room, or the model was
 * down) and so did not let it go live.
 */
export const SORT_REASONS = [
  "clash",
  "touches_confirmed",
  "area_money",
  "area_people",
  "low_confidence",
  "not_compared",
] as const;
export type SortReason = (typeof SORT_REASONS)[number];

// ---------- the engine (migration 0006) ----------
/** Why two things may be one: an exact hard key, or a suggestion with evidence. */
export const THING_MATCH_BASES = ["hard_key", "suggested"] as const;
export const THING_MATCH_STATES = ["suggested", "merged", "refused"] as const;
/** A fact in an answer's packet: seen (fetched for it) or used (named by a Known sentence). */
export const ANSWER_FACT_USES = ["seen", "used"] as const;
/** Which exam a question belongs to. */
export const EXAMS = ["brain", "team", "system"] as const;
export const EXAM_QUESTION_KINDS = ["lookup", "count", "across", "over_time", "refuse"] as const;
/** Missed: the engine refused a question it could answer. */
export const EXAM_MARKS = ["right", "partly", "wrong", "missed"] as const;
export const EXAM_MARK_WHY = ["fact_missing", "fact_wrong", "wording"] as const;
/** 0013. A person's keep or flag on an answer or a fact. */
export const MARK_KINDS = ["keep", "flag"] as const;
/** 0013. Why a flag: "Bilgi yanlış", "Bilgi eksik", "Kötü anlatım". */
export const FLAG_REASONS = ["wrong", "missing", "badly_told"] as const;
/** 0043 (C3). A person's act on one fact: Onayla, Yanlış, Eski, Başka konuya taşı. */
export const CLAIM_ACTS = ["confirm", "wrong", "close", "move"] as const;
/** 0043 (C3). Why Yanlış: misread, the source is wrong, or no longer true (which closes the fact's period). */
export const CLAIM_WRONG_REASONS = ["misread", "source_wrong", "no_longer_true"] as const;
/** 0013. A question back offers choices 1 to 5; choice 0 is "hepsi" (all). */
export const ASK_BACK_MAX_CHOICES = 5;

export type PersonRole = (typeof PERSON_ROLES)[number];
export type MemberRole = (typeof MEMBER_ROLES)[number];
export type BrainKind = (typeof BRAIN_KINDS)[number];
export type BrainTypeState = (typeof BRAIN_TYPE_STATES)[number];
export type BrainState = (typeof BRAIN_STATES)[number];
export type Phase = (typeof PHASES)[number];
export type RecordKind = (typeof RECORD_KINDS)[number];
export type RecordOrigin = (typeof RECORD_ORIGINS)[number];
export type RecordState = (typeof RECORD_STATES)[number];
export type ThingKind = (typeof THING_KINDS)[number];
export type ClaimKind = (typeof CLAIM_KINDS)[number];
export type ClaimLikelihood = (typeof CLAIM_LIKELIHOODS)[number];
export type ClaimSeenBy = (typeof CLAIM_SEEN_BY)[number];
export type ClaimOrigin = (typeof CLAIM_ORIGINS)[number];
export type ClaimState = (typeof CLAIM_STATES)[number];
export type ClaimTieKind = (typeof CLAIM_TIES)[number];
export type TaskKind = (typeof TASK_KINDS)[number];
export type TaskTrigger = (typeof TASK_TRIGGERS)[number];
export type TaskState = (typeof TASK_STATES)[number];
export type RunStepKind = (typeof RUN_STEP_KINDS)[number];
export type RunStepState = (typeof RUN_STEP_STATES)[number];
export type RunStepVerb = (typeof RUN_STEP_VERBS)[number];
export type WorkerBeatState = (typeof WORKER_BEAT_STATES)[number];
export type ModelBatchState = (typeof MODEL_BATCH_STATES)[number];
export type WorkerCardStatus = (typeof WORKER_CARD_STATUSES)[number];
export type RoutingJob = (typeof ROUTING_JOBS)[number];
export type BudgetScope = (typeof BUDGET_SCOPES)[number] | `team:${string}`;
/** 0060 (contract list 7, line 14): the shares of a Brain's month allowance that raise an `allowance` item, in percent. */
export const ALLOWANCE_LEVELS = [80, 100] as const;
export type QueueItemKind = (typeof QUEUE_ITEM_KINDS)[number];
export type QueueItemState = (typeof QUEUE_ITEM_STATES)[number];
export type ClaimTrust = (typeof CLAIM_TRUST)[number];
export type ClaimActKind = (typeof CLAIM_ACTS)[number];
export type ClaimWrongReason = (typeof CLAIM_WRONG_REASONS)[number];
export type CheckVerdict = (typeof CHECK_VERDICTS)[number];
export type ClaimKeyKind = (typeof CLAIM_KEY_KINDS)[number];
export type ThingMatchBasis = (typeof THING_MATCH_BASES)[number];
export type ThingMatchState = (typeof THING_MATCH_STATES)[number];
export type AnswerFactUse = (typeof ANSWER_FACT_USES)[number];
export type Exam = (typeof EXAMS)[number];
export type ExamQuestionKind = (typeof EXAM_QUESTION_KINDS)[number];
export type ExamMarkValue = (typeof EXAM_MARKS)[number];
export type ExamMarkWhy = (typeof EXAM_MARK_WHY)[number];
export type MarkKind = (typeof MARK_KINDS)[number];
export type FlagReason = (typeof FLAG_REASONS)[number];
// ---------- 0041. The danger zone (S3-16) ----------
/** A Yok et action a founder asks for: Boşalt, Yeniden kur, Geri yükle, Kalıcı sil. */
export const DANGER_ACTIONS = ["flush", "rebuild", "restore", "erase"] as const;
export type DangerAction = (typeof DANGER_ACTIONS)[number];
/**
 * A line of the log of danger acts: the four above, the Durdur and Kopyala acts, the start and the cancel of the
 * wait, and "erased", which only the erase right (hq_maint) writes, when the Brain is gone.
 */
export const DANGER_ACT_ACTIONS = [
  ...DANGER_ACTIONS,
  "archive",
  "unarchive",
  "pause",
  "resume",
  "to_be_deleted",
  "cancel_delete",
  "export",
  "copy",
  "erased",
] as const;
export type DangerActAction = (typeof DANGER_ACT_ACTIONS)[number];
// ---------- 0064. A Brain's copy (plan 3, task U2.1) ----------
/**
 * Why a copy was made: by a founder's hand, before a danger act, on a Sunday (the night job), before a re-sort or a
 * batch of more than 50.
 */
export const COPY_WHY = [
  "hand",
  "flush",
  "rebuild",
  "restore",
  "erase",
  "sunday",
  "resort",
  "batch",
] as const;
export type CopyWhy = (typeof COPY_WHY)[number];
/** Days a copy is kept, and locked against deletion in its bucket (brain_copy.kept_until). */
export const COPY_KEEP_DAYS = 35;

// ---------- 0073. The preview of a re-sort (plan 6, thread S3, task S3.1) ----------
/**
 * Where a draft of new section definitions stands (resection.state): priced and not run, its preview running, its set
 * of moves written, failed; applied and undone come with S3.2; dropped when a person lets it go.
 */
export const RESECTION_STATES = [
  "draft",
  "running",
  "ready",
  "failed",
  "applied",
  "undone",
  "dropped",
] as const;
export type ResectionState = (typeof RESECTION_STATES)[number];

// ---------- 0068. A research round's events, in the order written (plan 1, task R2.1) ----------
/**
 * What a round did that the live screen draws: a fact written, a topic made, a link written, a fact passed or thrown
 * out by the second reader (round_event.kind).
 */
export const ROUND_EVENT_KINDS = ["fact", "topic", "link", "passed", "thrown"] as const;
export type RoundEventKind = (typeof ROUND_EVENT_KINDS)[number];

// ---------- 0057. Geçmiş: one line for every act (plan 4, G.1) ----------
/**
 * What kind of act a Geçmiş line is: a step ended, a person's decision, an act on a fact, a change applied, an undo, a
 * setting, a switch (a Brain's life move), a danger act, a limit lifted, a night job.
 */
export const HISTORY_KINDS = [
  "step",
  "decision",
  "fact",
  "change",
  "undo",
  "setting",
  "switch",
  "danger",
  "lift",
  "night",
  // 0063: an invitation sent, an invitation taken, a sign-in (the customer's door)
  "access",
] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];
/** The row a line was written from. No key points at it: the line outlives it. */
export const HISTORY_SOURCES = [
  "run_step",
  "queue_item",
  "change_set",
  "claim_act",
  "claim_act_undo",
  "danger_act",
  "package_lift",
  "brain",
  "brain_section",
  "brain_rule",
  // 0063: the customer's door
  "invitation",
  "session",
] as const;
export type HistorySource = (typeof HISTORY_SOURCES)[number];
/** A line's act word is at most this long; its target at most HISTORY_TARGET_MAX. */
export const HISTORY_ACT_MAX = 60;
export const HISTORY_TARGET_MAX = 500;
/** Entries in one page of Geçmiş ("1 - 50 / 1.284"), and the most rows one CSV export holds. */
export const HISTORY_PAGE = 50;
export const HISTORY_EXPORT_MAX = 10_000;
/** A line of the log is kept this many years (its `keep_until`, set by the database). */
export const DANGER_ACT_KEEP_YEARS = 3;
/** Where the copy made before a Yok et action is kept: at most this many letters. */
export const DANGER_SNAPSHOT_KEY_MAX = 500;

/**
 * Every "column in (...)" check in the database, as "table.column".
 * The drift test fails when this map and the database disagree, in either direction.
 */
/**
 * 0082 (contract line F5.8). The parts of a company card whose fields a person may edit by hand (PUT card/field): the four groups, the card's own
 * words (voice, one field) and "Bizim için" (for_us, rows of a label and a value, no state).
 */
export const CARD_FIELD_GROUPS = ["who", "shape", "what", "run", "voice", "for_us"] as const;
/**
 * The parts a history row of card_edit names (the check card_edit_group): the six of CARD_FIELD_GROUPS, and, since 0085
 * (contract line F7.5), "tags", the card's tags added and removed by hand.
 */
export const CARD_EDIT_GROUPS = [...CARD_FIELD_GROUPS, "tags"] as const;
/** Contract line F7.5. A tag a person adds, at most this many characters (as research's tags, close-rules TAG_CHARS). */
export const CARD_TAG_MAX = 40;
/** Contract line F7.5. A card holds at most this many tags; a person's add past it is refused (409 tags_full). */
export const CARD_TAGS_MAX = 12;
/** Contract line F7.5. The card remembers at most this many tags a person removed (tags_gone), the newest kept. */
export const CARD_TAGS_GONE_MAX = 50;
/** 0082 (contract line F5.8). A hand-edited field's label, at most this many characters (the check card_edit_label). */
export const CARD_LABEL_MAX = 80;
/** Contract line F5.8. A hand-edited field's value, at most this many characters (the access service's limit). */
export const CARD_VALUE_MAX = 500;
/** Contract line F5.8. GET card/history gives at most this many edits. */
export const CARD_HISTORY_MAX = 50;

export const CHECKED_VALUES: Readonly<Record<string, readonly string[]>> = {
  ...CUSTOMER_CHECKED_VALUES,
  ...HUB_CHECKED_VALUES,
  ...WORK_CHECKED_VALUES,
  "person.role": PERSON_ROLES,
  "brain.kind": BRAIN_KINDS,
  "brain.state": BRAIN_STATES,
  "brain.phase": PHASES,
  "brain.life": BRAIN_LIVES,
  "brain.identity_state": IDENTITY_STATES,
  "brain.unit": BRAIN_UNITS,
  "section.brain_kind": BRAIN_KINDS,
  "record.kind": RECORD_KINDS,
  "record.origin": RECORD_ORIGINS,
  "record.state": RECORD_STATES,
  "record.doc_kind": DOC_KINDS,
  "record.doc_date_basis": DOC_DATE_BASES,
  "record.sorted_by": RECORD_SORTED_BY,
  "claim.date_basis": CLAIM_DATE_BASES,
  "thing.kind": THING_KINDS,
  "report.scope": REPORT_SCOPES,
  "report.kind": REPORT_KINDS,
  "gold_case.reason": REJECT_REASONS,
  "gold_case.state": GOLD_CASE_STATES,
  "measure_result.kind": MEASURE_KINDS,
  "measure_result.started_how": MEASURE_STARTS,
  "measure_result.verdict": MEASURE_VERDICTS,
  "model_batch.state": MODEL_BATCH_STATES,
  "measure_result.decision": MEASURE_DECISIONS,
  "section.color": SECTION_COLORS,
  "brain_section.color": DATA_COLORS,
  "brain.color": DATA_COLORS,
  "house_beat.part": HOUSE_PARTS,
  "alarm.code": ALARM_CODES,
  "danger_request.action": DANGER_ACTIONS,
  "danger_act.action": DANGER_ACT_ACTIONS,
  "brain_copy.why": COPY_WHY,
  "resection.state": RESECTION_STATES,
  "round_event.kind": ROUND_EVENT_KINDS,
  "history_line.kind": HISTORY_KINDS,
  "history_line.result": RUN_STEP_STATES,
  "history_line.source": HISTORY_SOURCES,
  "member.role": MEMBER_ROLES,
  "invitation.role": MEMBER_ROLES,
  "change_set.kind": CHANGE_SET_KINDS,
  "change_set.state": CHANGE_SET_STATES,
  "change_set_line.action": CHANGE_LINE_ACTIONS,
  "change_set_line.before_state": CLAIM_STATES,
  "change_set_line.state": CHANGE_LINE_STATES,
  "upload.how": UPLOAD_HOWS,
  "upload.state": UPLOAD_STATES,
  "upload.reason": REASON_CODES,
  "record_part.state": RECORD_PART_STATES,
  "record_part.reason": REASON_CODES,
  "output.state": OUTPUT_STATES,
  "thing_type.base": THING_KINDS,
  "brain_type.base": THING_KINDS,
  "brain_type.state": BRAIN_TYPE_STATES,
  "claim.kind": CLAIM_KINDS,
  "claim.likelihood": CLAIM_LIKELIHOODS,
  "claim.seen_by": CLAIM_SEEN_BY,
  "claim.origin": CLAIM_ORIGINS,
  "claim.state": CLAIM_STATES,
  "claim.trust": CLAIM_TRUST,
  "claim.scope": CLAIM_SCOPES,
  "claim.rule_status": RULE_STATUSES,
  "claim.time_kind": TIME_KINDS,
  "looked.state": LOOKED_STATES,
  "claim.check_verdict": CHECK_VERDICTS,
  "claim.key_kind": CLAIM_KEY_KINDS,
  "claim_tie.tie": CLAIM_TIES,
  "task.kind": TASK_KINDS,
  "task.trigger": TASK_TRIGGERS,
  "task.state": TASK_STATES,
  "task.wait_reason": TASK_WAIT_REASONS,
  "task.stop_reason": TASK_STOP_REASONS,
  "task.result_kind": JOB_RESULT_KINDS,
  "run_step.kind": RUN_STEP_KINDS,
  "run_step.state": RUN_STEP_STATES,
  "worker_beat.state": WORKER_BEAT_STATES,
  "worker_card.status": WORKER_CARD_STATUSES,
  "queue_item.kind": QUEUE_ITEM_KINDS,
  "queue_item.state": QUEUE_ITEM_STATES,
  "queue_item.reason": REJECT_REASONS,
  "claim.change_kind": CLAIM_CHANGE_KINDS,
  "clash_group.state": CLASH_GROUP_STATES,
  "clash_group.decision": CLASH_DECISIONS,
  "run_step.reason": REASON_CODES,
  "phase_event.kind": PHASE_EVENT_KINDS,
  "phase_event.from_phase": PHASES,
  "phase_event.to_phase": PHASES,
  "card_edit.group_key": CARD_EDIT_GROUPS,
  "thing_match.basis": THING_MATCH_BASES,
  "thing_match.state": THING_MATCH_STATES,
  "answer_fact.use": ANSWER_FACT_USES,
  "exam_question.exam": EXAMS,
  "exam_question.kind": EXAM_QUESTION_KINDS,
  "exam_mark.mark": EXAM_MARKS,
  "exam_mark.why": EXAM_MARK_WHY,
  "mark.kind": MARK_KINDS,
  "mark.reason": FLAG_REASONS,
  "claim_act.act": CLAIM_ACTS,
  "claim_act.reason": CLAIM_WRONG_REASONS,
  "claim_act.before_trust": CLAIM_TRUST,
  "claim_act.before_state": CLAIM_STATES,
  "claim_act.before_date_basis": CLAIM_DATE_BASES,
};

/**
 * 0021. The keys of `tally`, the counts the database keeps. A key is lower-case words joined by colons (`TALLY_KEY`);
 * the parts after the first are codes: an area, a record state, a type key, a kind. A pattern names a code as `<code>`.
 * A missing row is zero. `scope` says whether the row belongs to the whole Brain (`batch_id` null) or to one batch.
 */
export const TALLY_KEY = /^[a-z_]+(:[A-Za-z0-9_-]+)*$/;
export const TALLY_KEYS = [
  { scope: "brain", key: "facts:live", counts: "live facts" },
  {
    scope: "brain",
    key: "facts:checked",
    counts: "live facts whose trust is checked or confirmed",
  },
  { scope: "brain", key: "facts:confirmed", counts: "live facts a person confirmed" },
  { scope: "brain", key: "facts:proposed", counts: "facts that wait for a person" },
  { scope: "brain", key: "gaps:live", counts: "live facts of kind gap" },
  { scope: "brain", key: "area:<code>", counts: "live facts in an area" },
  {
    scope: "brain",
    key: "group:<type key>:things",
    counts: "things of a type that are not merged",
  },
  { scope: "brain", key: "group:<type key>:facts", counts: "live facts about things of that type" },
  { scope: "brain", key: "queue:open", counts: "open queue items of the Brain" },
  { scope: "brain", key: "queue:open:<kind>", counts: "open queue items of one kind" },
  { scope: "brain", key: "spot:right", counts: "spot checks decided right" },
  { scope: "brain", key: "spot:wrong", counts: "spot checks decided wrong" },
  // 0027 (contract PR 3, change 20)
  {
    scope: "brain",
    key: "storage:bytes",
    counts: "bytes of the Brain's stored files, removed files included",
  },
  { scope: "batch", key: "files", counts: "files of the batch" },
  { scope: "batch", key: "file:<record state>", counts: "files of the batch in one state" },
  { scope: "batch", key: "bytes", counts: "bytes of the batch's files" },
  { scope: "batch", key: "pages", counts: "pages of the batch's files" },
  { scope: "batch", key: "facts", counts: "facts written from the batch's files, any state" },
  { scope: "batch", key: "facts:live", counts: "those that are live" },
  { scope: "batch", key: "facts:proposed", counts: "those that wait" },
  { scope: "batch", key: "change:<kind>", counts: "facts of the batch by change_kind" },
  // 0078 (contract line F3.4)
  {
    scope: "batch",
    key: "links:live",
    counts: "live links (claims of kind relation) written from the batch's files",
  },
  { scope: "batch", key: "area:<code>", counts: "live facts of the batch by area" },
  { scope: "batch", key: "spot", counts: "spot checks of the batch" },
  { scope: "batch", key: "spot:area:<code>", counts: "spot checks of the batch by area" },
  { scope: "batch", key: "spot:right", counts: "spot checks of the batch decided right" },
  { scope: "batch", key: "spot:wrong", counts: "spot checks of the batch decided wrong" },
  { scope: "batch", key: "upload:sent", counts: "files started in the batch, in any state" },
  { scope: "batch", key: "upload:sending", counts: "files still on the way" },
  { scope: "batch", key: "upload:kept", counts: "files kept as records" },
  { scope: "batch", key: "upload:seen", counts: "files the Brain already had" },
  { scope: "batch", key: "upload:refused:<reason>", counts: "files refused, by reason" },
  { scope: "batch", key: "upload:aborted", counts: "files whose upload was stopped" },
  { scope: "batch", key: "upload:failed", counts: "files that failed on the way" },
  { scope: "batch", key: "pii", counts: "passages of the batch's files that hold personal data" },
] as const;
/**
 * The most rows the summary of ONE BATCH has: worked out from its key space (a test adds it up: the file keys, one for each
 * record state, the facts, one for each kind of change and area, the spot checks, the uploads with one refusal for each reason
 * code, and pii) with room to grow. It is about 80 today, never 60. A read of a whole Brain has no fixed cap: it holds two
 * rows for each type (`group:*`) and one for each area and queue kind, so `GET groups` reads `group:%` by key range, and no
 * handler reads a Brain's counts with a limit.
 */
export const TALLY_ROWS_MAX = 100;

// ---------- 0022. Big files (contract PR 2, part 5) ----------
// The limits come from Cloudflare's R2 page "Multipart objects" (read 6 Dec 2026): a part is at least 5 MiB except the last, every
// part but the last is of one size, a part number is 1 to 10,000, and an unfinished upload is dropped after 7 days.
/** The size of every part but the last of a parts upload: 8 MiB (R2 needs at least 5 MiB). */
export const UPLOAD_PART_BYTES = 8 * 1024 * 1024;
/** The least R2 takes for a part that is not the last. */
export const R2_PART_MIN_BYTES = 5 * 1024 * 1024;
/** The most parts R2 takes in one upload. */
export const R2_PARTS_MAX = 10000;
/** The largest one file: 2 GiB, which the screen calls 2 GB. At 8 MiB a part that is 256 parts. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
/** How many parts the screen sends at once. */
export const UPLOAD_PARTS_AT_ONCE = 4;
/** An upload still sending after this many days is aborted by the access service, as R2 drops its parts then. */
export const UPLOAD_ABORT_DAYS = 7;
/** The most hashes one "which files does the Brain already have" call takes. */
export const SEEN_MAX_HASHES = 1000;
/** The most pages one page-range task reads. A longer file is cut into ranges of this many pages. */
export const PAGE_RANGE_PAGES = 50;
/** The most readers on the parts of one file at the same time. */
export const PAGE_RANGE_READERS = 3;
/** The kinds of personal data the record service marks in a passage (spans in `passage.pii`). */
/** Contract PR 3 (change 16) adds `card`: a payment card number, 13 to 19 digits, whole or in groups split by one space or dash, that passes the Luhn check. */
export const PII_KINDS = ["tc_kimlik", "iban", "phone", "email", "plate", "card"] as const;
export type UploadState = (typeof UPLOAD_STATES)[number];
export type PiiKind = (typeof PII_KINDS)[number];
/** The most placeholders of one kind in one model call: `n` is 1 to 9999. */
export const PII_PLACEHOLDER_MAX = 9999;
/**
 * Contract PR 3 (change 18). The model wrapper masks each checked identifier before a send as `[[<kind>-<n>]]` and puts it
 * back in the reply. The pattern is global: take a copy (`new RegExp(PII_PLACEHOLDER)`) before using `exec` or `test`, because
 * a global regular expression keeps its place between calls. `replace` and `matchAll` are safe.
 */
export const PII_PLACEHOLDER = new RegExp(
  `\\[\\[(${PII_KINDS.join("|")})-([1-9][0-9]{0,3})\\]\\]`,
  "g",
);
/** The placeholder for the n-th value of a kind in one call. `n` is a whole number from 1 to 9999. */
export const piiPlaceholder = (kind: PiiKind, n: number): string => {
  if (!(PII_KINDS as readonly string[]).includes(kind))
    throw new RangeError(`not a kind of personal data: ${kind}`);
  if (!Number.isInteger(n) || n < 1 || n > PII_PLACEHOLDER_MAX)
    throw new RangeError(`a placeholder number is 1 to ${PII_PLACEHOLDER_MAX}: ${n}`);
  return `[[${kind}-${n}]]`;
};
/** How a screen filters the lines of a drop. */
export const FILE_FILTERS = ["all", "waiting", "problems"] as const;

// ---------- 0023. Rubrics and grades, gold cases, change sets (contract PR 2, part 6) ----------
/** The most lines of one `fix` change set. A larger fix is cut by the Düzeltici into more sets, or refused. */
export const CHANGE_SET_MAX_LINES = 2000;
/** A set is applied and undone in pages of at most this many lines, each page one piece of work. */
export const CHANGE_SET_PAGE_LINES = 500;
/** How long after it is applied a set can be undone. */
export const CHANGE_SET_UNDO_DAYS = 30;
/** The first lines of a change set that its read shows as examples. */
export const CHANGE_SET_EXAMPLES = 10;
/** A rubric on a card: 2 to 12 items, a weight of 1 to 5, a key and a sentence of 300 characters at most. */
export const RUBRIC_ITEMS_MIN = 2;
export const RUBRIC_ITEMS_MAX = 12;
export const RUBRIC_WEIGHT_MAX = 5;
export const RUBRIC_SAYS_MAX = 300;
/** What a grader says in words about one item: at most this many characters. */
export const GRADE_WHY_MAX = 500;
/** A grader's score for one item: 0 (not met), 1 (partly), 2 (met). */
export const GRADE_SCORES = [0, 1, 2] as const;

// ---------- Contract PR 3 (migrations 0024 to 0027) ----------
/** The most live facts the first page of a thing sheet holds. The rest is read with `GET things/:id/claims`. */
export const THING_SHEET_CLAIMS = 200;
/** The most passages the first page of a source sheet holds (since the job that builds the paging). The rest is read with `GET records/:id/pages`. */
export const RECORD_SHEET_FIRST = 500;

// ---------- 0027. Storage (contract PR 3, change 20; esad, 6 Dec 2026) ----------
/**
 * The most a Brain with no package may keep: 50 GB as esad said it, in decimal bytes. Since 0038 a Brain's open
 * package holds its own storage (`package.storage_bytes`); this is only the default, the same number as
 * `default_storage_bytes` in config/packages.yaml (a test holds them equal). A hard stop for new files (`409 storage_full`).
 */
export const STORAGE_ALLOWANCE_BYTES = 50_000_000_000;
/** The warning starts at this share of the allowance. */
export const STORAGE_WARN_SHARE = 0.8;
/** `ok` below the warning, `warn` from 80% of the allowance, `full` from 100%. */
export const STORAGE_LEVELS = ["ok", "warn", "full"] as const;
export type StorageLevel = (typeof STORAGE_LEVELS)[number];
/**
 * The level of a Brain that keeps `usedBytes` under `allowanceBytes` (its package's storage, or the default):
 * the same rule for the server and the screen.
 */
export const storageLevel = (
  usedBytes: number,
  allowanceBytes: number = STORAGE_ALLOWANCE_BYTES,
): StorageLevel =>
  usedBytes >= allowanceBytes
    ? "full"
    : usedBytes >= allowanceBytes * STORAGE_WARN_SHARE
      ? "warn"
      : "ok";

// ---------- 0038. A Brain's package and its lifts (S3-10) ----------
/** A lift's reason: one line, at most this many letters. */
export const PACKAGE_LIFT_REASON_MAX = 500;
/** The paper a package comes from (a file name or a reference): at most this many letters. */
export const PACKAGE_PAPER_MAX = 500;

/** 0053 (A1.3). A team's key, as config/teams.yaml writes it and brain.team_pauses keys it. */
export const TEAM_KEY = /^[a-z][a-z0-9_-]{0,39}$/;
/** 0053. The one line of reason a person gives when a team is paused in a Brain. */
export const TEAM_PAUSE_REASON_MAX = 200;
/** 0053. A team's first step, a worker's name as cards write it (brain.team_pauses, field first). */
export const TEAM_FIRST_WORKER = /^[a-z][a-z0-9-]{0,47}$/;
