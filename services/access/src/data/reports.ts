// Reports: the reads and the ask (docs/contracts/api.md, "Reports (C4)" and "Groups"; task B6A).
//
// A report is a row of `report` that the `reporter` worker writes (B6B). Here: which scope a call names, the
// newest edition and the list of editions, one report by id, the ask that queues the reporter, and the Brain's
// groups from the kept counts. Every statement on a knowledge table names the Brain (inBrain) and takes its
// values as parameters. Nothing is counted on load.

import {
  type BrainLife,
  isClosedLife,
  REPORT_LIST_MAX,
  REPORT_TITLE_MAX,
  type ReportAnyBody,
  type ReportKind,
  type ReportListLine,
  reportAnyBody,
} from "@hq/contracts";
import type { AskerView } from "./answer.js";
import { askedAsOf } from "./ask.js";
import { LockWaitEnded, lockTimedOut, MONTH_LOCK, type MonthWindow, monthSpend } from "./money.js";
import { shownOk } from "./shown.js";
import { inBrain, type Tx } from "./tx.js";
import { allowedTypes } from "./types.js";

/** The scopes a call may name. `batch` is the review's own and answers 400 here. */
export type ReportScope = "brain" | "group" | "thing";
/**
 * A scope a report is written for. `room` (W6 need 6, data.md rule 5): the prospect's edition of the whole Brain, written
 * only from facts a share link may read, never frozen by its writer (a person approves it in Bekleyen). Its editions are
 * numbered apart from the ordinary ones. Only scope `brain` has it.
 */
export type ScopeKey = { scope: ReportScope; key: string; room?: boolean };

/** Whether a scope is the room edition (only the whole Brain's can be). */
export const isRoom = (at: ScopeKey): boolean => at.room === true && at.scope === "brain";

/** The worker that writes a report. */
export const REPORTER = "reporter";
/**
 * Task tries for one edition number a person's ask has. Kept here, not in config/reports.yaml: POST reports runs on a
 * Worker too, which cannot read the config file (B6B review 6 dropped the unused key).
 */
export const TRIES_PER_EDITION = 3;
/**
 * Only a try that ended `failed` uses one up. A try that ended `done` without writing the edition (no facts yet, the
 * scope gone, an edition written meanwhile) still holds its dedupe, so the next try takes a later `k`: this many
 * more `k` are looked at beyond `tries`.
 */
export const SPENT_SLACK = 20;
/** The most editions one read lists: the newest ones (the contract does not page them). */
export const EDITIONS_MAX = 1000;
/** The longest a group key is. */
const GROUP_KEY_MAX = 60;
/** The most rows of the Brain's counts one read takes. */
const TALLY_ROWS_MAX = 4000;
/** The most groups the list holds (GROUPS_MAX of the contract). */
const GROUPS_LIMIT = 50;
/** The lowest level a person thing is read at. */
const PERSON_LEVEL = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The Brain of a slug, or null. */
export async function brainOfSlug(
  tx: Tx,
  slug: string,
): Promise<{ id: string; life: BrainLife } | null> {
  const rows = await tx.query<{ id: string; life: BrainLife }>(
    "select id::text, life from brain where slug = $1",
    [slug],
  );
  return rows[0] ?? null;
}

/**
 * The scope a call names: "bad" (400: a scope with a key it cannot have), "gone" (404: no such group or thing for
 * this asker) or the scope itself. A person thing is read only from level 3.
 */
export async function scopeOf(
  tx: Tx,
  brainId: string,
  scope: string,
  key: string | undefined,
  view: AskerView,
): Promise<ScopeKey | "bad" | "gone"> {
  const given = key ?? "";
  if (scope === "brain") return given === "" ? { scope, key: "" } : "bad";
  if (scope === "group") {
    if (given === "" || Array.from(given).length > GROUP_KEY_MAX) return "bad";
    const types = await allowedTypes(tx, brainId);
    return types.some((t) => t.key === given) ? { scope, key: given } : "gone";
  }
  if (scope === "thing") {
    if (!UUID.test(given)) return "bad";
    const rows = await inBrain(tx, brainId, () =>
      tx.query<{ kind: string }>(
        "select kind from thing where brain_id = $1 and id = $2 and merged_into is null",
        [brainId, given],
      ),
    );
    const found = rows[0];
    if (!found) return "gone";
    if (found.kind === "role" && view.level < PERSON_LEVEL) return "gone";
    return { scope, key: given.toLowerCase() };
  }
  return "bad";
}

/** The one statement of GET reports (parameters: brain, scope, key, level, limit). */
export const REPORTS_SQL = `select r.id::text, r.scope, r.scope_key, r.edition, r.room, r.frozen, r.written_at, r.written_by,
              r.number, r.kind, r.topic,
              (not r.room and r.rn = 1) as newest, case when not r.room and r.rn = 1 then r.body end as body
         from (
           select x.*, row_number() over (partition by x.room order by x.edition desc) as rn
             from report x
            where x.brain_id = $1 and x.scope = $2 and x.scope_key = $3 and x.sensitivity <= $4
         ) r
        order by r.written_at desc, r.id desc
        limit $5`;

export type ReportViewRow = {
  id: string;
  scope: "brain" | "group" | "thing" | "batch";
  scope_key: string;
  edition: number;
  room: boolean;
  frozen: boolean;
  written_at: string;
  written_by: string;
  body: ReportAnyBody;
  number: number | null;
  kind: ReportKind | null;
  /** D-R2 (0090): a sheet's topic key, null for the old form. */
  topic: string | null;
};
export type EditionRow = Pick<
  ReportViewRow,
  "id" | "edition" | "room" | "frozen" | "written_at" | "written_by"
>;

type Row = EditionRow & {
  scope: ReportViewRow["scope"];
  scope_key: string;
  body: unknown;
  number: number | null;
  kind: ReportKind | null;
  topic: string | null;
};

const moment = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));

function shaped(row: Row): { view: ReportViewRow | null } {
  // Either form: the old one or, since D-R1 (0090), the sheet.
  const parsed = reportAnyBody.safeParse(row.body);
  if (!parsed.success) return { view: null };
  return {
    view: {
      id: row.id,
      scope: row.scope,
      scope_key: row.scope_key,
      edition: row.edition,
      room: row.room,
      frozen: row.frozen,
      written_at: moment(row.written_at),
      written_by: row.written_by,
      body: parsed.data,
      number: row.number,
      kind: row.kind,
      topic: row.topic,
    },
  };
}

/**
 * The newest edition of a scope that is not a room edition, and every edition, newest first (at most
 * EDITIONS_MAX). One statement through `report_latest`; the body is read for the newest one only. Editions above the
 * asker's level are left out of both. `unreadable` is the id of a newest edition whose body does not read (it is
 * `latest: null`; the route logs it).
 */
export async function reportsOf(
  tx: Tx,
  brainId: string,
  at: ScopeKey,
  view: AskerView,
): Promise<{ latest: ReportViewRow | null; editions: EditionRow[]; unreadable: string | null }> {
  const rows = await inBrain(tx, brainId, () =>
    tx.query<Row & { newest: boolean }>(REPORTS_SQL, [
      brainId,
      at.scope,
      at.key,
      view.level,
      EDITIONS_MAX,
    ]),
  );
  let latest: ReportViewRow | null = null;
  let unreadable: string | null = null;
  const head = rows.find((r) => r.newest);
  if (head) {
    latest = shaped(head).view;
    if (latest === null) unreadable = head.id;
  }
  const editions = rows.map((r) => ({
    id: r.id,
    edition: r.edition,
    room: r.room,
    frozen: r.frozen,
    written_at: moment(r.written_at),
    written_by: r.written_by,
  }));
  return { latest, editions, unreadable };
}

/**
 * One report of this Brain at or below the asker's level (any scope, room editions included). Null: not found. For a
 * customer (`theirs`) only a whole-Brain report that is not ours ("Bizim görüşümüz") is found (P.1).
 */
export async function reportById(
  tx: Tx,
  brainId: string,
  id: string,
  view: AskerView,
  theirs = false,
): Promise<{ report: ReportViewRow | null; unreadable: boolean } | null> {
  const rows = await inBrain(tx, brainId, () =>
    tx.query<Row>(
      `select r.id::text, r.scope, r.scope_key, r.edition, r.room, r.frozen, r.written_at, r.written_by, r.body,
              case when $4::boolean
                   then (select count(*)::int from report x
                          where x.brain_id = r.brain_id and x.scope = 'brain' and x.kind <> 'our_view'
                            and x.sensitivity <= $3 and x.number <= r.number)
                   else r.number end as number,
              r.kind, r.topic
         from report r where r.brain_id = $1 and r.id = $2 and r.sensitivity <= $3
          and (not $4::boolean or (r.scope = 'brain' and r.kind <> 'our_view'))`,
      [brainId, id, view.level, theirs],
    ),
  );
  const row = rows[0];
  if (!row) return null;
  const { view: report } = shaped(row);
  return { report, unreadable: report === null };
}

/**
 * The one statement of the Raporlar list (parameters: brain, level, theirs, limit): every whole-Brain report at or
 * below the asker's level, newest first; for a customer (`theirs`) without "Bizim görüşümüz", numbered 1, 2, 3 over
 * only the reports they see, so no gap tells them ours exist (reportById counts the same way). Only the lead line of
 * the body is read. For a sheet (D-R2, 0090) also its topic and its headline line, held from a customer as the lead is.
 */
export const REPORT_LIST_SQL = `select r.id::text,
              case when $3::boolean then (row_number() over (order by r.number))::int else r.number end as number,
              r.kind, r.written_at, r.frozen, r.printed_at is not null as printed,
              case when $3::boolean and exists (
                     select from claim c
                      where c.brain_id = r.brain_id
                        and c.id::text in (select jsonb_array_elements_text(coalesce(r.body -> 'lead' -> 'claims', '[]')))
                        and c.section_code in (select s.code from section s join brain b on b.kind = s.brain_kind
                                                where b.id = r.brain_id and s.us_only))
                   then null else r.body -> 'lead' ->> 'text' end as lead,
              r.topic,
              case when r.body ->> 'form' is distinct from 'sheet' then null
                   when $3::boolean and exists (
                     select from claim c
                      where c.brain_id = r.brain_id
                        and c.id::text in (select jsonb_array_elements_text(coalesce(r.body -> 'headline' -> 'claims', '[]')))
                        and c.section_code in (select s.code from section s join brain b on b.kind = s.brain_kind
                                                where b.id = r.brain_id and s.us_only))
                   then '' else coalesce(r.body -> 'headline' ->> 'text', '') end as headline
         from report r
        where r.brain_id = $1 and r.scope = 'brain' and r.sensitivity <= $2
          and (not $3::boolean or r.kind <> 'our_view')
        order by r.number desc
        limit $4`;

/**
 * A report's title: its lead line on one line, cut with "…" so it holds at most REPORT_TITLE_MAX UTF-16 units (the
 * contract's count), never inside a character. A customer's title is empty when the lead rests on a fact only we see.
 */
export function titleOf(lead: string | null): string {
  const one = (lead ?? "").replace(/\s+/g, " ").trim();
  if (one.length <= REPORT_TITLE_MAX) return one;
  let cut = "";
  for (const ch of one) {
    if (cut.length + ch.length > REPORT_TITLE_MAX - 1) break;
    cut += ch;
  }
  return `${cut.trimEnd()}…`;
}

/** Raporlar: every whole-Brain report of the Brain the asker may read, newest first (P.1). */
export async function reportList(
  tx: Tx,
  brainId: string,
  view: AskerView,
  theirs: boolean,
  /** The Brain's slug, for each report's PDF address. */
  slug: string,
): Promise<{ reports: ReportListLine[]; made: "research" | "files" }> {
  const research = await tx.query<{ yes: boolean }>(
    "select exists (select from task where brain_id = $1 and kind = 'research') as yes",
    [brainId],
  );
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{
      id: string;
      number: number;
      kind: ReportKind;
      written_at: unknown;
      frozen: boolean;
      printed: boolean;
      lead: string | null;
      topic: string | null;
      headline: string | null;
    }>(REPORT_LIST_SQL, [brainId, view.level, theirs, REPORT_LIST_MAX]),
  );
  const reports = rows.map((r) => ({
    id: r.id,
    number: r.number,
    kind: r.kind,
    written_at: moment(r.written_at),
    title: titleOf(r.lead),
    frozen: r.frozen,
    // P.3 (0065): the file's address once the loop kept it; until then a frozen report is "PDF hazırlanıyor".
    pdf: r.printed ? `/brains/${slug}/reports/${r.id}/pdf` : null,
    printing: r.frozen && !r.printed,
    // D-R2 (0090): a sheet's topic and headline, cut as the title is; both null for the old form.
    topic: r.topic,
    headline: r.headline === null ? null : titleOf(r.headline),
  }));
  return { reports, made: research[0]?.yes ? "research" : "files" };
}

/** The reporter's budget from its current card. Throws when it has none (the route answers 500). */
async function reporterBudget(tx: Tx): Promise<string> {
  const rows = await tx.query<{ usd: string | null }>(
    "select card->'budget'->>'usd' as usd from worker_card where worker = $1 and status = 'current'",
    [REPORTER],
  );
  const usd = rows[0]?.usd;
  if (!usd) throw new Error("the reporter has no current card (run pnpm workers:sync)");
  return usd;
}

/** The dedupe of try k of edition n of a scope. */
export const reportDedupe = (brainId: string, at: ScopeKey, edition: number, k: number): string =>
  `report:${brainId}:${at.scope}:${at.key === "" ? "-" : at.key}${isRoom(at) ? ":room" : ""}:${edition}:${k}`;

/** The key of the reporter's write lock on a scope (writeScopeEdition); the close takes the same lock. */
export const reportLockKey = (brainId: string, at: ScopeKey): string =>
  `report:${brainId}:${at.scope}:${at.key}`;

/** The try with the highest `k` (the dedupe ends in it). */
const newestOf = <T extends { dedupe: string }>(tasks: T[]): T | undefined =>
  tasks.reduce<T | undefined>(
    (best, t) => (best === undefined || kOf(t.dedupe) > kOf(best.dedupe) ? t : best),
    undefined,
  );
const kOf = (dedupe: string): number => Number(dedupe.slice(dedupe.lastIndexOf(":") + 1));

const OPEN_STATES = new Set(["queued", "running", "waiting"]);

/**
 * Queues the reporter for edition `edition` of a scope, once. Reads the dedupes of its tries (point look-ups): a try
 * that is open answers its id and writes nothing; else the first unused try is inserted (`on conflict do nothing`,
 * read back when a race lost); every try used and none open answers the newest one's id and writes nothing. The task
 * input holds codes and an id, never words.
 */
export async function queueReport(
  tx: Tx,
  brainId: string,
  input: {
    scope: ReportScope;
    key: string;
    /** W6 need 6: the room edition (scope brain only). */
    room?: boolean;
    edition: number;
    trigger: "ask" | "schedule" | "hand";
    askedBy: string | null;
    tries: number;
  },
): Promise<{ taskId: string; created: boolean }> {
  const at: ScopeKey = { scope: input.scope, key: input.key, room: input.room === true };
  const dedupes = Array.from({ length: input.tries + SPENT_SLACK }, (_, i) =>
    reportDedupe(brainId, at, input.edition, i + 1),
  );
  const read = () =>
    tx.query<{ id: string; dedupe: string; state: string }>(
      "select id::text, dedupe, state from task where dedupe = any($1::text[])",
      [dedupes],
    );
  const used = await read();
  const open = used.find((t) => OPEN_STATES.has(t.state));
  if (open) return { taskId: open.id, created: false };
  const taken = new Set(used.map((t) => t.dedupe));
  const next = dedupes.find((d) => !taken.has(d));
  const failed = used.filter((t) => t.state === "failed").length;
  if (failed >= input.tries || next === undefined) {
    // Every try failed (or the family is full) and none is open: the newest failure is in Sorunlar. Nothing is
    // written.
    const newest = newestOf(used.filter((t) => t.state === "failed")) ?? newestOf(used);
    if (!newest) throw new Error("no try of the edition was found");
    return { taskId: newest.id, created: false };
  }
  const budgetUsd = await reporterBudget(tx);
  const made = await tx.query<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, asked_by, input, budget_usd, state, dedupe)
     values ($1, $2, 'summary', $3, $4, $5::jsonb, $6::numeric, 'queued', $7)
     on conflict (dedupe) do nothing returning id::text`,
    [
      brainId,
      REPORTER,
      input.trigger,
      input.askedBy,
      JSON.stringify({
        scope: input.scope,
        key: input.key,
        edition: input.edition,
        ...(isRoom(at) ? { room: true } : {}),
      }),
      budgetUsd,
      next,
    ],
  );
  if (made[0]) return { taskId: made[0].id, created: true };
  const lost = await tx.query<{ id: string }>("select id::text from task where dedupe = $1", [
    next,
  ]);
  if (!lost[0]) throw new Error("the report task was not written");
  return { taskId: lost[0].id, created: false };
}

export type AskedReport =
  | { kind: "started"; taskId: string }
  | { kind: "bad" }
  | { kind: "not_found" }
  | { kind: "archived" }
  | { kind: "no_room" };

/**
 * POST reports: one piece of work. The Brain and the scope are checked, then the month has room for the reporter's
 * budget (under the month's lock), then the next edition's task is queued (or the open one answered).
 */
export async function askReport(
  tx: Tx,
  slug: string,
  input: {
    scope: string;
    key: string | undefined;
    personId: string;
    month: MonthWindow;
    lockWaitMs: number;
    tries?: number;
  },
): Promise<AskedReport> {
  const brain = await brainOfSlug(tx, slug);
  if (!brain) return { kind: "not_found" };
  if (isClosedLife(brain.life)) return { kind: "archived" };
  const view = await askedAsOf(tx, brain.id);
  const at = await scopeOf(tx, brain.id, input.scope, input.key, view);
  if (at === "bad") return { kind: "bad" };
  if (at === "gone") return { kind: "not_found" };

  await tx.query("select set_config('lock_timeout', $1, true)", [`${input.lockWaitMs}ms`]);
  try {
    await tx.query("select pg_advisory_xact_lock($1)", [MONTH_LOCK]);
  } catch (cause) {
    if (lockTimedOut(cause)) throw new LockWaitEnded("month", { cause });
    throw cause;
  }
  const budgetUsd = await reporterBudget(tx);
  const room = await monthSpend(tx, input.month);
  if (room.monthCapUsd === null) return { kind: "no_room" };
  const fits = await tx.query<{ fits: boolean }>(
    "select $1::numeric + $2::numeric <= $3::numeric as fits",
    [room.month, budgetUsd, room.monthCapUsd],
  );
  if (!fits[0]?.fits) return { kind: "no_room" };

  const newest = await inBrain(tx, brain.id, () =>
    tx.query<{ n: number }>(
      `select coalesce(max(edition), 0)::int as n from report
        where brain_id = $1 and scope = $2 and scope_key = $3 and room = false`,
      [brain.id, at.scope, at.key],
    ),
  );
  const edition = (newest[0]?.n ?? 0) + 1;
  const queued = await queueReport(tx, brain.id, {
    scope: at.scope,
    key: at.key,
    edition,
    trigger: "ask",
    askedBy: input.personId,
    tries: input.tries ?? TRIES_PER_EDITION,
  });
  return { kind: "started", taskId: queued.taskId };
}

export type GroupLine = {
  key: string;
  label: string;
  plural: string;
  area: string;
  source: "own" | "pack" | "core";
  things: number;
  claims: number;
};

/**
 * GET groups: the Brain's types with at least one thing, most facts first, then most things, at most 50. The counts
 * are the kept `group:<key>:things` and `group:<key>:facts` of `tally_sum`, read once; nothing is counted here.
 */
export async function groupsOf(tx: Tx, brainId: string): Promise<GroupLine[]> {
  const types = await allowedTypes(tx, brainId);
  if (types.length === 0) return [];
  const counts = await inBrain(tx, brainId, () =>
    tx.query<{ key: string; n: string }>(
      `select key, sum(n)::text as n from tally_sum
        where brain_id = $1 and batch_id is null and key like 'group:%'
        group by key order by key limit $2`,
      [brainId, TALLY_ROWS_MAX],
    ),
  );
  const things = new Map<string, number>();
  const claims = new Map<string, number>();
  for (const row of counts) {
    const m = /^group:([^:]+):(things|facts)$/.exec(row.key);
    if (!m) continue;
    (m[2] === "things" ? things : claims).set(m[1] as string, Math.max(0, Number(row.n)));
  }
  return types
    .map((t) => ({
      key: t.key,
      label: t.label,
      plural: t.plural,
      area: t.area,
      source: t.source,
      things: things.get(t.key) ?? 0,
      claims: claims.get(t.key) ?? 0,
    }))
    .filter((g) => g.things > 0)
    .sort((a, b) => b.claims - a.claims || b.things - a.things || a.key.localeCompare(b.key))
    .slice(0, GROUPS_LIMIT);
}

// =====================================================================================================
// B6B: what the reporter reads and writes for the scopes brain, group and thing.
// =====================================================================================================

/** The kinds of fact that are not facts: our own thinking (guess, idea) and the gaps, which have their own list. */
export const NOT_FACTS = "('gap', 'guess', 'idea')";
/**
 * The level a fact may have to be read for a report: 4, or 2 when the Brain holds level 3 back. `level` is the row's
 * level as the scope sends it (scopeSql): in a group, also the level of the thing whose name is its label.
 */
export const levelOk = (level: string): string =>
  `${level} <= (select case when hb.hold_level3 then 2 else 4 end from brain hb where hb.id = $1)`;

export type ScopeSql = {
  /** Extra parameters after $1 (the Brain): the scope's key, when it has one. */
  args: unknown[];
  /** The facts of the scope: joins and where, for `claim c`. */
  joins: string;
  where: string;
  /** More joins for the group and the label (and the person test). */
  fullJoins: string;
  person: string;
  grp: string;
  label: string;
  /** The row's level: the fact's, and in a group also the label thing's (a merge target is never below what it holds). */
  level: string;
};

const RECORD_JOIN = "left join record rr on rr.id = c.record_id and rr.brain_id = c.brain_id";
export const SECTION_JOIN =
  "join section sc on sc.brain_kind = (select kind from brain where id = $1) and sc.code = c.section_code";

/** The SQL pieces of a scope. Only text of ours and parameter numbers go in. */
export function scopeSql(at: ScopeKey): ScopeSql {
  if (at.scope === "brain") {
    return {
      args: [],
      joins: RECORD_JOIN,
      where: "rr.removed_at is null",
      fullJoins: `${SECTION_JOIN} left join thing ath on ath.id = c.about_id and ath.brain_id = c.brain_id`,
      person: "(coalesce(ath.kind = 'role', false) or sc.sensitivity_floor >= 3)",
      grp: "case when {person} then '~people' else c.section_code end",
      label: "case when {person} then 'İnsanlar' else sc.name end",
      level: "c.sensitivity",
    };
  }
  if (at.scope === "group") {
    return {
      args: [at.key],
      joins: `${RECORD_JOIN}
              join thing ath on ath.id = c.about_id and ath.brain_id = c.brain_id
              join thing gth on gth.id = coalesce(ath.merged_into, ath.id) and gth.brain_id = c.brain_id`,
      where: "rr.removed_at is null and gth.type_key = $2 and gth.merged_into is null",
      fullJoins: SECTION_JOIN,
      person: "(ath.kind = 'role' or gth.kind = 'role' or sc.sensitivity_floor >= 3)",
      // A label thing above the fact's own level gives its name to no one (review B6B-2, finding 1): the edition's level
      // follows its facts only (report_level), so the row goes to "~other" under the neutral label.
      grp: "case when {person} then '~people' when gth.sensitivity > c.sensitivity then '~other' else gth.id::text end",
      label:
        "case when {person} then 'İnsanlar' when gth.sensitivity > c.sensitivity then 'Diğer' else gth.name end",
      level: "greatest(c.sensitivity, gth.sensitivity)",
    };
  }
  return {
    args: [at.key],
    joins: RECORD_JOIN,
    where: `rr.removed_at is null and (
              c.about_id = any(array(select x.id from thing x where x.brain_id = $1 and (x.id = $2::uuid or x.merged_into = $2::uuid)))
              or (c.kind = 'relation' and c.to_id = $2::uuid))`,
    fullJoins: "",
    person: "false",
    grp: "c.kind",
    label: "null::text",
    level: "c.sensitivity",
  };
}
export const fill = (text: string, s: ScopeSql): string => text.replaceAll("{person}", s.person);

/**
 * W6 need 6: what a fact of the room edition must be, the rule of claim_room_ok (0017) said inline for the sample (the
 * function per row would scan the Brain once a row): level 2 or lower, checked or confirmed, marked for the room, in an
 * area that is not ours only and whose floor is 2 or lower. And never about a person: the room edition has no people
 * line (report_room_has_no_people). Only the brain scope's joins (`sc`, the person test) are named.
 */
export const ROOM_FACT = `c.sensitivity <= 2 and c.trust in ('checked', 'confirmed') and c.seen_by = 'room'
         and not sc.us_only and sc.sensitivity_floor <= 2 and not {person}`;

/**
 * The group's facts for the sample, read from the other end (review B6B, finding 4): first the type's things by
 * `type_key` (thing_type_key), with the things merged into them (thing_merged_into), then each one's live facts
 * through claim_about_live. The same rows as scopeSql's group, with the same group, label, person test and level.
 * `offset 0` keeps each part a part: the seal hides the row counts from the planner, and with them flattened it walked
 * every fact of the Brain against every thing (2.8 s for 20,000 facts in one type).
 */
function groupSampleFrom(): { from: string; s: ScopeSql } {
  const things = (head: string, merged: boolean) => `
      select g.id as gid, g.name as gname, g.kind as gkind, g.sensitivity as gsens, ${head}
        from thing g ${merged ? "join thing a on a.brain_id = g.brain_id and a.merged_into = g.id" : ""}
       where g.brain_id = $1 and g.type_key = $2 and g.merged_into is null`;
  return {
    from: `(${things("g.id as aid, g.kind as akind", false)}
             union all ${things("a.id as aid, a.kind as akind", true)}
             offset 0) th
           cross join lateral (
             select c0.* from claim c0 where c0.brain_id = $1 and c0.about_id = th.aid and c0.state = 'live' offset 0) c
           ${RECORD_JOIN} ${SECTION_JOIN}`,
    s: {
      args: [],
      joins: "",
      where: "rr.removed_at is null",
      fullJoins: "",
      person: "(th.akind = 'role' or th.gkind = 'role' or sc.sensitivity_floor >= 3)",
      grp: "case when {person} then '~people' when th.gsens > c.sensitivity then '~other' else th.gid::text end",
      label:
        "case when {person} then 'İnsanlar' when th.gsens > c.sensitivity then 'Diğer' else th.gname end",
      level: "greatest(c.sensitivity, th.gsens)",
    },
  };
}

export type ScopeState = {
  /** The scope still exists (a thing not merged, a type still allowed). */
  exists: boolean;
  /** The newest edition number of the scope, ordinary or room as the scope asks (0: none). */
  newest: number;
  /** When that edition was written (null: none yet). */
  previousAt: Date | null;
  hold: boolean;
  archived: boolean;
  /** The handover of `taskId` when that task already wrote an edition (it was taken again): kept as it is. */
  mine: string | null;
};

const TOP_VIEW: AskerView = { level: 4, sections: [] };

/** What a reporter task needs to know before it asks anything. */
export async function scopeState(
  tx: Tx,
  brainId: string,
  at: ScopeKey,
  taskId: string | null = null,
  topic: string | null = null,
): Promise<ScopeState> {
  const found = await scopeOf(tx, brainId, at.scope, at.key, TOP_VIEW);
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{
      newest: number;
      previous_at: Date | null;
      hold: boolean;
      archived: boolean;
      mine: string | null;
    }>(
      `select coalesce((select max(r.edition) from report r
                         where r.brain_id = $1 and r.scope = $2 and r.scope_key = $3 and r.room = $5), 0)::int as newest,
              (select r.written_at from report r
                where r.brain_id = $1 and r.scope = $2 and r.scope_key = $3 and r.room = $5
                  and ($6::text is null or r.topic = $6::text)
                order by r.edition desc limit 1) as previous_at,
              b.hold_level3 as hold, (b.life in ('archived', 'to_be_deleted')) as archived,
              (select t.handover from task t
                where t.id = $4::uuid and t.brain_id = $1 and t.handover like 'edition % written%') as mine
         from brain b where b.id = $1`,
      [brainId, at.scope, at.key, taskId, isRoom(at), topic],
    ),
  );
  const row = rows[0];
  return {
    exists: typeof found === "object",
    newest: row?.newest ?? 0,
    previousAt: row?.previous_at ?? null,
    hold: row?.hold ?? false,
    archived: row?.archived ?? false,
    mine: row?.mine ?? null,
  };
}

export type SampleRow = {
  id: string;
  record_id: string | null;
  grp: string;
  label: string | null;
  body: string;
  sensitivity: number;
};

/**
 * R4.1 (0069): a worker's page fact still unchecked ("denetlenmedi": trust draft, no verdict) never reaches a report,
 * a card or a deck. The database refuses the link; every read a report or a card is made from leaves the fact out.
 */
export const SHOWN_OK = shownOk("c");

/**
 * The scope's facts as a sample, in one statement: the facts of the scope grouped (the area, the thing, the kind), the
 * groups past `groups` joined into "~other", the facts about people in "~people", and at most `perGroup` facts of each
 * group, confirmed first, then checked, then newest. At most `groups * perGroup` rows whatever the size of the Brain.
 */
export async function scopeSample(
  tx: Tx,
  brainId: string,
  at: ScopeKey,
  limits: { perGroup: number; groups: number },
): Promise<SampleRow[]> {
  const scope = scopeSql(at);
  const group = at.scope === "group" ? groupSampleFrom() : null;
  const s = group?.s ?? scope;
  const from = group?.from ?? `claim c ${s.joins} ${s.fullJoins}`;
  const k = 1 + scope.args.length;
  const perGroup = `$${k + 1}`;
  const groups = `$${k + 2}`;
  // The groups are ranked with windows over the facts, not by joining a table of counts back to them: with the
  // seal's row counts hidden that join was a nested loop of every fact against every group.
  const room = isRoom(at) ? `and ${fill(ROOM_FACT, s)}` : "";
  const sql = `
    with base as (
      select c.id, c.record_id, c.body, ${s.level} as sensitivity, c.created_at, c.trust,
             ${fill(s.grp, s)} as grp, ${fill(s.label, s)} as label
        from ${from}
       where c.brain_id = $1 and c.state = 'live' and c.kind not in ${NOT_FACTS} and ${SHOWN_OK}
         and ${levelOk(s.level)} and ${s.where} ${room}),
    counted as (select b.*, count(*) over (partition by b.grp) as n from base b),
    ranked as (
      select x.*, dense_rank() over (order by (x.grp = '~people'), x.n desc, x.grp) as dr,
             max(case when x.grp = '~people' then 1 else 0 end) over () as hp
        from counted x),
    mapped as (
      select y.*, case when y.grp = '~people' then '~people'
                       when max(y.dr) over () <= ${groups}::int then y.grp
                       when y.dr <= ${groups}::int - y.hp - 1 then y.grp
                       else '~other' end as g
        from ranked y),
    numbered as (
      select x.*, row_number() over (partition by x.g
                    order by (x.trust = 'confirmed') desc, (x.trust = 'checked') desc, x.created_at desc, x.id) as rn
        from mapped x)
    select id::text, record_id::text, g as grp,
           case when g = '~other' then 'Diğer' else label end as label, body, sensitivity::int as sensitivity
      from numbered where rn <= ${perGroup}::int
     order by g, rn`;
  return inBrain(tx, brainId, () =>
    tx.query<SampleRow>(sql, [brainId, ...scope.args, limits.perGroup, limits.groups]),
  );
}

export type CodeLine = { id: string; text: string; sensitivity: number };

/**
 * A fact's body as a report line: the whole body when it fits in `n` characters; else cut at its last sentence end
 * (`.`, `?`, `!`) within `n`; if the first sentence alone is longer, at the last whole word, with "…". Never inside a word.
 */
export function wholeLine(body: string, n: number): string {
  const text = body.replace(/\s+/g, " ").trim();
  const chars = Array.from(text);
  if (chars.length <= n) return text;
  let end = -1;
  for (let i = 0; i < n; i++) if (sentenceEnd(chars, i)) end = i + 1;
  if (end > 0) return chars.slice(0, end).join("").trimEnd();
  return `${wordCut(chars, n - 1)}…`;
}

/** Short words that end with a dot and do not end a sentence (compared in lower case). */
const ABBREVIATIONS = new Set(["ltd", "şti", "vb", "vs", "no", "dr", "sn", "bkz", "tel"]);

/**
 * Whether `chars[i]` ends a sentence: a `.`, `?` or `!` followed, in the whole text, by a space or the end. A dot does
 * not end one when it closes a single letter (`A.Ş.`), a run of digits (`3. çeyrek`, `1.250`) or a short word of
 * `ABBREVIATIONS` (`Ltd. Şti.`).
 */
function sentenceEnd(chars: string[], i: number): boolean {
  const c = chars[i];
  if (c !== "." && c !== "?" && c !== "!") return false;
  const next = chars[i + 1];
  if (next !== undefined && !/\s/.test(next)) return false;
  if (c !== ".") return true;
  let j = i;
  while (j > 0 && !/[\s.]/.test(chars[j - 1] ?? "")) j--;
  const token = chars.slice(j, i).join("");
  if (/^\p{L}$/u.test(token) || /^\d+$/.test(token)) return false;
  return !ABBREVIATIONS.has(token.toLocaleLowerCase("tr"));
}

/** The first `n` characters, cut back to the last whole word (a single over-long word is cut where it must be). */
export function wordCut(chars: string[], n: number): string {
  const room = chars.slice(0, n).join("");
  if (chars[n] === undefined || chars[n] === " ") return room.trimEnd();
  const kept = room.replace(/\S*$/, "").trimEnd();
  return kept === "" ? room.trimEnd() : kept;
}

export const TRUST_RANK = "case c.trust when 'confirmed' then 0 when 'checked' then 1 else 2 end";

/**
 * What changed: the scope's facts written after `since` (the previous edition's `written_at`), at most `perRecord` from
 * one record, ranked by trust, the area's order, newest, id; at most `limit`. Code only. Facts about people are left
 * out (their own list is the map's).
 */
export async function scopeChanged(
  tx: Tx,
  brainId: string,
  at: ScopeKey,
  since: Date,
  limits: { limit: number; perRecord: number; chars: number },
): Promise<CodeLine[]> {
  const s = scopeSql(at);
  const k = 1 + s.args.length;
  const sql = `
    with u as (
      select c.id, c.short, c.body, ${s.level} as sensitivity, c.created_at, ${TRUST_RANK} as tr, sc.pos,
             row_number() over (partition by coalesce(c.record_id, c.id)
                                order by ${TRUST_RANK}, sc.pos, c.created_at desc, c.id) as rn
        from claim c ${s.joins} ${s.fullJoins} ${at.scope === "thing" ? SECTION_JOIN : ""}
       where c.brain_id = $1 and c.state = 'live' and c.kind not in ${NOT_FACTS} and ${SHOWN_OK}
         and ${levelOk(s.level)} and ${s.where} and not ${s.person} and c.created_at > $${k + 1})
    select id::text, body as text, sensitivity::int as sensitivity
      from u where rn <= $${k + 3}::int
     order by tr, pos, created_at desc, id limit $${k + 2}::int`;
  const rows = await inBrain(tx, brainId, () =>
    tx.query<CodeLine>(sql, [brainId, ...s.args, since, limits.limit, limits.perRecord]),
  );
  return rows.map((r) => ({ ...r, text: wholeLine(r.text, limits.chars) }));
}

/** The scope's open gaps: live `gap` facts that no live fact closes, newest first, at most `limit`. Code only. */
export async function scopeGaps(
  tx: Tx,
  brainId: string,
  at: ScopeKey,
  limits: { limit: number; chars: number },
): Promise<CodeLine[]> {
  const s = scopeSql(at);
  const k = 1 + s.args.length;
  const sql = `
    select c.id::text, c.body as text, (${s.level})::int as sensitivity
      from claim c ${s.joins}
     where c.brain_id = $1 and c.kind = 'gap' and c.state = 'live' and ${levelOk(s.level)} and ${s.where}
       and not exists (select 1 from claim_tie t join claim x on x.id = t.from_id and x.brain_id = t.brain_id
                        where t.brain_id = c.brain_id and t.to_id = c.id and t.tie = 'closes' and x.state = 'live')
     order by c.created_at desc, c.id limit $${k + 1}::int`;
  const rows = await inBrain(tx, brainId, () =>
    tx.query<CodeLine>(sql, [brainId, ...s.args, limits.limit]),
  );
  return rows.map((r) => ({ ...r, text: wholeLine(r.text, limits.chars) }));
}

/**
 * How many facts of the scope were written after `since`, counted up to `limit` (so it never walks past what it needs).
 * The facts are those a report reads.
 */
export async function newSince(
  tx: Tx,
  brainId: string,
  at: ScopeKey,
  since: Date,
  limit: number,
): Promise<number> {
  const s = scopeSql(at);
  const k = 1 + s.args.length;
  const sql = `
    select count(*)::int as n from (
      select 1 from claim c ${s.joins}
       where c.brain_id = $1 and c.state = 'live' and c.kind not in ${NOT_FACTS} and ${SHOWN_OK}
         and ${levelOk(s.level)} and ${s.where} and c.created_at > $${k + 1}
       limit $${k + 2}::int) x`;
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{ n: number }>(sql, [brainId, ...s.args, since, limit]),
  );
  return rows[0]?.n ?? 0;
}

export type ScopeEdition = {
  at: ScopeKey;
  edition: number;
  taskId: string;
  body: unknown;
  /** R4: the topic key of a sheet (report.topic). A sheet is written unfrozen: the freeze is a later step (R5). */
  topic?: string;
  links: { id: string; used: boolean }[];
  /** Called under the lock with the ids still live in a record not removed; the body and links without the others, or null. */
  rebuild: (
    live: ReadonlySet<string>,
  ) => { body: unknown; links: { id: string; used: boolean }[] } | null;
};
export type ScopeWritten =
  | { kind: "written"; reportId: string; edition: number }
  | { kind: "skipped"; why: "gone" | "newer" | "again" | "changed" };

/**
 * One edition, all or none, under `pg_advisory_xact_lock` on the scope: the scope still exists, the newest edition is
 * the one before this, this task has not written, the linked facts are still live in records not removed (the lines whose
 * facts left are pruned), then the report, its links in one insert, the deferred check run now with the Brain named, the
 * freeze (insert first, then update) and the task's handover. The level of the report is the database's.
 */
export async function writeScopeEdition(
  tx: Tx,
  brainId: string,
  w: ScopeEdition,
): Promise<ScopeWritten> {
  return inBrain(tx, brainId, async (): Promise<ScopeWritten> => {
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
      reportLockKey(brainId, w.at),
    ]);
    const exists = await scopeExists(tx, brainId, w.at);
    if (!exists) return { kind: "skipped", why: "gone" };
    const room = isRoom(w.at);
    const state = await tx.query<{ newest: number; mine: boolean }>(
      `select coalesce((select max(r.edition) from report r
                         where r.brain_id = $1 and r.scope = $2 and r.scope_key = $3 and r.room = $5), 0)::int as newest,
              coalesce((select t.handover like 'edition % written%' from task t
                         where t.id = $4::uuid and t.brain_id = $1), false) as mine`,
      [brainId, w.at.scope, w.at.key, w.taskId, room],
    );
    const s = state[0];
    if (!s) throw new Error("the scope's editions were not read");
    if (s.mine) return { kind: "skipped", why: "again" };
    if (s.newest !== w.edition - 1) return { kind: "skipped", why: "newer" };
    const stillLive = await tx.query<{ id: string }>(
      `select c.id::text as id from claim c
         left join record r on r.id = c.record_id and r.brain_id = c.brain_id
        where c.brain_id = $1 and c.id = any($2::uuid[]) and c.state = 'live' and r.removed_at is null
          and ${SHOWN_OK} and (not $3::boolean or public.claim_room_ok($1, c.id))`,
      [brainId, w.links.map((l) => l.id), room],
    );
    const live = new Set(stillLive.map((r) => r.id));
    const kept = live.size === w.links.length ? { body: w.body, links: w.links } : w.rebuild(live);
    if (kept === null) return { kind: "skipped", why: "changed" };
    const made = await tx.query<{ id: string }>(
      `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, frozen, written_by, topic)
       values ($1, $2, $3, $4, $6, $5::jsonb, 1, false, 'reporter', $7::text) returning id::text as id`,
      [brainId, w.at.scope, w.at.key, w.edition, JSON.stringify(kept.body), room, w.topic ?? null],
    );
    const reportId = made[0]?.id;
    if (!reportId) throw new Error("the report was not written");
    await tx.query(
      `insert into report_claim (report_id, brain_id, claim_id, used)
       select $1::uuid, $2, x.id, x.used from unnest($3::uuid[], $4::boolean[]) as x (id, used)`,
      [reportId, brainId, kept.links.map((l) => l.id), kept.links.map((l) => l.used)],
    );
    // The check that every claim a body names is one of its links is deferred to the end of the piece of work, when
    // no Brain is named and the seal would hide the links from it. Run it now, with the Brain named.
    await tx.query("set constraints report_cites_linked immediate");
    // W6 need 6: a room edition is never frozen by its writer: a person approves it in Bekleyen first.
    if (!room && w.topic === undefined) {
      await tx.query("update report set frozen = true where brain_id = $1 and id = $2::uuid", [
        brainId,
        reportId,
      ]);
    }
    await tx.query("update task set handover = $3 where id = $1::uuid and brain_id = $2", [
      w.taskId,
      brainId,
      `edition ${w.edition} written (report ${reportId})`,
    ]);
    return { kind: "written", reportId, edition: w.edition };
  });
}

/** Whether the scope exists, inside a piece of work that has named the Brain (scopeOf names it itself, so it cannot be used there). */
async function scopeExists(tx: Tx, brainId: string, at: ScopeKey): Promise<boolean> {
  if (at.scope === "brain") return true;
  if (at.scope === "thing") {
    const rows = await tx.query<{ ok: boolean }>(
      "select exists (select 1 from thing where brain_id = $1 and id = $2::uuid and merged_into is null) as ok",
      [brainId, at.key],
    );
    return rows[0]?.ok === true;
  }
  const rows = await tx.query<{ ok: boolean }>(
    `select exists (
       select 1 from brain b
        where b.id = $1 and b.kind = 'company'
          and (exists (select 1 from brain_type o where o.brain_id = $1 and o.key = $2 and o.state = 'approved')
               or exists (select 1 from thing_type t where t.key = $2 and (t.pack = 'core' or t.pack = b.pack)))) as ok`,
    [brainId, at.key],
  );
  return rows[0]?.ok === true;
}

export type RoundScope = { scope: ReportScope; key: string; edition: number; writtenAt: Date };
export type RoundState = {
  archived: boolean;
  live: number;
  /** Reporter tasks the schedule made in the last 24 hours (counted up to `autoLimit`). */
  auto: number;
  hasBrain: boolean;
  /** The newest non-room edition of each scope whose next edition has no first try yet, oldest first, at most `limit`. */
  scopes: RoundScope[];
};

/** What the round needs to know about a Brain, in one statement. */
export async function roundScopes(
  tx: Tx,
  brainId: string,
  limit: number,
  autoLimit: number,
): Promise<RoundState> {
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{
      archived: boolean;
      live: number;
      auto: number;
      has_brain: boolean;
      scope: ReportScope | null;
      scope_key: string | null;
      edition: number | null;
      written_at: Date | null;
    }>(
      `with latest as (
         select distinct on (scope, scope_key) scope, scope_key, edition, written_at
           from report where brain_id = $1 and not room and scope in ('brain', 'group', 'thing')
          order by scope, scope_key, edition desc),
       -- A scope whose next edition already has a first try (failed, open, or done without giving its k back) is
       -- left out, so it cannot hold one of the oldest places for good and starve the busy scopes behind it.
       waiting as (
         select l.* from latest l
          where not exists (
            select 1 from task t
             where t.dedupe = 'report:' || $1::uuid::text || ':' || l.scope || ':'
                              || case when l.scope_key = '' then '-' else l.scope_key end || ':' || (l.edition + 1) || ':1')),
       oldest as (select * from waiting order by written_at, scope, scope_key limit $2)
       select (select b.life in ('archived', 'to_be_deleted') from brain b where b.id = $1) as archived,
              (select coalesce(sum(n), 0)::int from tally_sum
                where brain_id = $1 and batch_id is null and key = 'facts:live') as live,
              (select count(*)::int from (select 1 from task
                where brain_id = $1 and worker = 'reporter' and trigger = 'schedule'
                  and created_at > now() - interval '24 hours' limit $3) a) as auto,
              exists (select 1 from report where brain_id = $1 and scope = 'brain' and not room) as has_brain,
              o.scope, o.scope_key, o.edition, o.written_at
         from (select 1) one left join oldest o on true`,
      [brainId, limit, autoLimit],
    ),
  );
  const head = rows[0];
  return {
    archived: head?.archived ?? true,
    live: head?.live ?? 0,
    auto: head?.auto ?? 0,
    hasBrain: head?.has_brain ?? false,
    scopes: rows.flatMap((r) =>
      r.scope === null || r.scope_key === null || r.edition === null || r.written_at === null
        ? []
        : [{ scope: r.scope, key: r.scope_key, edition: r.edition, writtenAt: r.written_at }],
    ),
  };
}

/**
 * A reporter try that ended done without writing gives its `k` back: its dedupe is cleared, so the edition's tries are
 * never used up by tries that never failed (the scope gone, an edition written meanwhile, nothing to write yet).
 */
export async function releaseTry(tx: Tx, brainId: string, taskId: string): Promise<void> {
  await tx.query(
    "update task set dedupe = null where id = $1::uuid and brain_id = $2 and worker = $3 and state <> 'failed'",
    [taskId, brainId, REPORTER],
  );
}

/** Whether any task already holds the dedupe (the first try of an edition: the round never tries a number twice). */
export async function dedupeTaken(tx: Tx, dedupe: string): Promise<boolean> {
  const rows = await tx.query<{ ok: boolean }>(
    "select exists (select 1 from task where dedupe = $1) as ok",
    [dedupe],
  );
  return rows[0]?.ok === true;
}

/** Whether the month has room for the reporter's budget (under the month's lock), as POST reports asks it. */
export async function monthRoom(tx: Tx, month: MonthWindow, lockWaitMs: number): Promise<boolean> {
  await tx.query("select set_config('lock_timeout', $1, true)", [`${lockWaitMs}ms`]);
  try {
    await tx.query("select pg_advisory_xact_lock($1)", [MONTH_LOCK]);
  } catch (cause) {
    if (lockTimedOut(cause)) throw new LockWaitEnded("month", { cause });
    throw cause;
  }
  const budgetUsd = await reporterBudget(tx);
  const room = await monthSpend(tx, month);
  if (room.monthCapUsd === null) return false;
  const fits = await tx.query<{ fits: boolean }>(
    "select $1::numeric + $2::numeric <= $3::numeric as fits",
    [room.month, budgetUsd, room.monthCapUsd],
  );
  return fits[0]?.fits === true;
}

/** P.3 (0065): the loop kept this frozen whole-Brain report's files. Once; a second call changes nothing. */
export async function markPrinted(tx: Tx, brainId: string, id: string): Promise<void> {
  await inBrain(tx, brainId, () =>
    tx.query(
      `update report set printed_at = now()
        where brain_id = $1 and id = $2::uuid and scope = 'brain' and frozen and printed_at is null`,
      [brainId, id],
    ),
  );
}
