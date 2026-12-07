// Reports: the reads and the ask (docs/contracts/api.md, "Reports (C4)" and "Groups"; task B6A).
//
// A report is a row of `report` that the `reporter` worker writes (B6B). Here: which scope a call names, the
// newest edition and the list of editions, one report by id, the ask that queues the reporter, and the Brain's
// groups from the kept counts. Every statement on a knowledge table names the Brain (inBrain) and takes its
// values as parameters. Nothing is counted on load.

import { type ReportBody, reportBody } from "@hq/contracts";
import type { AskerView } from "./answer.js";
import { askedAsOf } from "./ask.js";
import { LockWaitEnded, lockTimedOut, MONTH_LOCK, type MonthWindow, monthSpend } from "./money.js";
import { inBrain, type Tx } from "./tx.js";
import { allowedTypes } from "./types.js";

/** The scopes a call may name. `batch` is the review's own and answers 400 here. */
export type ReportScope = "brain" | "group" | "thing";
export type ScopeKey = { scope: ReportScope; key: string };

/** The worker that writes a report. */
export const REPORTER = "reporter";
/** Task tries for one edition number (config/reports.yaml `tries_per_edition`, which B6B adds). */
export const TRIES_PER_EDITION = 3;
/**
 * Only a try that ended `failed` uses one up. A try that ended `done` without writing the edition (no facts yet, the
 * scope gone, an edition written meanwhile) still holds its dedupe, so the next try takes a later `k`: this many
 * more `k` are looked at beyond `tries`.
 */
const SPENT_SLACK = 20;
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
): Promise<{ id: string; state: string } | null> {
  const rows = await tx.query<{ id: string; state: string }>(
    "select id::text, state from brain where slug = $1",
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
  body: ReportBody;
};
export type EditionRow = Pick<
  ReportViewRow,
  "id" | "edition" | "room" | "frozen" | "written_at" | "written_by"
>;

type Row = EditionRow & {
  scope: ReportViewRow["scope"];
  scope_key: string;
  body: unknown;
};

const moment = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));

function shaped(row: Row): { view: ReportViewRow | null } {
  const parsed = reportBody.safeParse(row.body);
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

/** One report of this Brain at or below the asker's level (any scope, room editions included). Null: not found. */
export async function reportById(
  tx: Tx,
  brainId: string,
  id: string,
  view: AskerView,
): Promise<{ report: ReportViewRow | null; unreadable: boolean } | null> {
  const rows = await inBrain(tx, brainId, () =>
    tx.query<Row>(
      `select r.id::text, r.scope, r.scope_key, r.edition, r.room, r.frozen, r.written_at, r.written_by, r.body
         from report r where r.brain_id = $1 and r.id = $2 and r.sensitivity <= $3`,
      [brainId, id, view.level],
    ),
  );
  const row = rows[0];
  if (!row) return null;
  const { view: report } = shaped(row);
  return { report, unreadable: report === null };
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
  `report:${brainId}:${at.scope}:${at.key === "" ? "-" : at.key}:${edition}:${k}`;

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
    edition: number;
    trigger: "ask" | "schedule" | "hand";
    askedBy: string | null;
    tries: number;
  },
): Promise<{ taskId: string; created: boolean }> {
  const at: ScopeKey = { scope: input.scope, key: input.key };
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
      JSON.stringify({ scope: input.scope, key: input.key, edition: input.edition }),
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
  if (brain.state === "archived") return { kind: "archived" };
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
