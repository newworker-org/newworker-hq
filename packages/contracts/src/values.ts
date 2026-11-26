// The allowed values. Most mirror a check in db/migrations/0001_core.sql.
// The drift test compares those with the database, so a change here without a migration fails.

export const PERSON_ROLES = ["founder", "engineer", "guest"] as const;

export const BRAIN_KINDS = ["own", "company", "sector"] as const;
export const BRAIN_STATES = [
  "ours",
  "target",
  "prospect",
  "customer",
  "sector",
  "archived",
] as const;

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
export const RECORD_STATES = [
  "received",
  "parsed",
  "sorted",
  "read",
  "needs_you",
  "skipped",
  "failed",
] as const;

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
] as const;
/** A worker may write these kinds without a passage. Every other kind from a worker needs one. */
export const CLAIM_KINDS_WITHOUT_PASSAGE = ["guess", "idea", "gap", "lesson"] as const;
export const CLAIM_LIKELIHOODS = ["very likely", "likely", "roughly even", "unlikely"] as const;
export const CLAIM_SEEN_BY = ["us", "room"] as const;
export const CLAIM_ORIGINS = ["worker", "hand", "meeting", "share_link", "import"] as const;
export const CLAIM_STATES = ["proposed", "live", "closed", "superseded", "rejected"] as const;
export const CLAIM_TIES = [
  "closes",
  "scores_right",
  "scores_wrong",
  "clashes",
  "rests_on",
] as const;

export const TASK_KINDS = [
  "research",
  "move",
  "manual",
  "intake",
  "ask",
  "test",
  "summary",
] as const;
export const TASK_TRIGGERS = ["schedule", "ask", "event", "hand"] as const;
export const TASK_STATES = ["queued", "running", "done", "failed", "stopped", "waiting"] as const;

export const RUN_STEP_KINDS = ["model", "tool", "action", "note"] as const;
export const RUN_STEP_STATES = ["ok", "failed", "skipped", "blocked"] as const;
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
] as const;

/** The keys of the budget table, in dollars. The database does not check this list. */
export const BUDGET_SCOPES = ["run:light", "run:standard", "run:deep", "month", "ask"] as const;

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
] as const;
export const QUEUE_ITEM_STATES = ["open", "done", "dismissed"] as const;

export type PersonRole = (typeof PERSON_ROLES)[number];
export type BrainKind = (typeof BRAIN_KINDS)[number];
export type BrainState = (typeof BRAIN_STATES)[number];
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
export type WorkerCardStatus = (typeof WORKER_CARD_STATUSES)[number];
export type RoutingJob = (typeof ROUTING_JOBS)[number];
export type BudgetScope = (typeof BUDGET_SCOPES)[number];
export type QueueItemKind = (typeof QUEUE_ITEM_KINDS)[number];
export type QueueItemState = (typeof QUEUE_ITEM_STATES)[number];

/**
 * Every "column in (...)" check in the database, as "table.column".
 * The drift test fails when this map and the database disagree, in either direction.
 */
export const CHECKED_VALUES: Readonly<Record<string, readonly string[]>> = {
  "person.role": PERSON_ROLES,
  "brain.kind": BRAIN_KINDS,
  "brain.state": BRAIN_STATES,
  "section.brain_kind": BRAIN_KINDS,
  "record.kind": RECORD_KINDS,
  "record.origin": RECORD_ORIGINS,
  "record.state": RECORD_STATES,
  "thing.kind": THING_KINDS,
  "claim.kind": CLAIM_KINDS,
  "claim.likelihood": CLAIM_LIKELIHOODS,
  "claim.seen_by": CLAIM_SEEN_BY,
  "claim.origin": CLAIM_ORIGINS,
  "claim.state": CLAIM_STATES,
  "claim_tie.tie": CLAIM_TIES,
  "task.kind": TASK_KINDS,
  "task.trigger": TASK_TRIGGERS,
  "task.state": TASK_STATES,
  "run_step.kind": RUN_STEP_KINDS,
  "run_step.state": RUN_STEP_STATES,
  "worker_beat.state": WORKER_BEAT_STATES,
  "worker_card.status": WORKER_CARD_STATUSES,
  "queue_item.kind": QUEUE_ITEM_KINDS,
  "queue_item.state": QUEUE_ITEM_STATES,
};
