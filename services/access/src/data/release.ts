// The re-sort pass (line E14, 15 Dec 2026): facts that wait under the old Sorter rule are judged again by code, and
// those the rule no longer holds are released, one file at a time. No model call, no cost.
//
// One file's release is one change set, kind `release_rule`, state `applied` at once, with one line for each fact
// (action `release`, before_state `proposed`). A person can undo it from Geçmiş (data/changes.ts, undoPage).
// The words of a fact never come into this file: ids, states and fixed codes only (the runner prints counts only).
//
// The locks follow data/changes.ts: queue items (by id), then the set, then its lines, then facts (by id). Every
// statement runs inside `inBrain`; SQL takes parameters only. The runner runs each file through `workAgain`.

import { CHANGE_SET_UNDO_DAYS } from "@hq/contracts";
import { lockSorterWrites } from "./sorting.js";
import { inBrain, type Tx } from "./tx.js";

/** What the rule needs of the config: the Checker verdicts that count as low confidence (config/sorter.yaml). */
export type ReleaseConfig = {
  lowConfidence: { verdicts: ReadonlySet<string> };
};

/** The only old reasons that may let a fact go. Any other reason, or one this code does not know, holds it. */
const RELEASING = new Set(["area_money", "area_people", "low_confidence"]);

export type OpenItem = { kind: string; reasons: readonly string[] | null };

/**
 * The rule, by code, as an allow list. A fact is released only when every reason of every open Sorter item it has is
 * `area_money`, `area_people` or `low_confidence`, and `low_confidence` only when the fact's Checker verdict is not one
 * the config counts as low confidence. Everything else holds it: a clash, `touches_confirmed`, `not_compared`, a
 * reason this code does not know, an item with no list of reasons (not the Sorter's) or with an empty one.
 */
export function holds(
  items: readonly OpenItem[],
  checkVerdict: string | null,
  config: ReleaseConfig,
): boolean {
  if (items.length === 0) return true;
  return items.some((i) => {
    if (i.reasons === null || i.reasons.length === 0) return true;
    if (i.kind !== "approve") return true;
    if (!i.reasons.every((r) => RELEASING.has(r))) return true;
    return (
      i.reasons.includes("low_confidence") &&
      checkVerdict !== null &&
      config.lowConfidence.verdicts.has(checkVerdict)
    );
  });
}

/** The name a fact's old reason counts under in the numbers: the first reason of its first item, or the kind. */
export function oldReason(items: readonly OpenItem[]): string {
  const first = items[0];
  return first?.reasons?.[0] ?? first?.kind ?? "none";
}

export type FilePlan = { recordId: string; release: string[]; hold: string[] };
export type Plan = {
  files: FilePlan[];
  releaseCount: number;
  holdCount: number;
  releaseBy: Record<string, number>;
  holdBy: Record<string, number>;
  /** Open spot-check items (kind `score`) of the Brain. Counted, never closed. */
  openScore: number;
  /** Open cards of the Brain, all kinds. */
  openCards: number;
};

type PlanRow = {
  claim_id: string;
  record_id: string;
  check_verdict: string | null;
  kind: string;
  reasons: unknown;
};

const reasonsOf = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((v) => typeof v === "string") ? (value as string[]) : null;

/** The facts the pass looks at, with every open item of kind approve or clash they have. Reads only. */
const WAITING = `select c.id::text as claim_id, c.record_id::text as record_id, c.check_verdict,
                         q.kind, q.payload->'reasons' as reasons
                    from claim c
                    join record r on r.brain_id = c.brain_id and r.id = c.record_id
                    join queue_item q on q.brain_id = c.brain_id and q.claim_id = c.id
                   where c.brain_id = $1 and c.state = 'proposed' and c.trust <> 'confirmed'
                     and r.removed_at is null and q.state = 'open' and q.kind in ('approve', 'clash')
                     and ($2::uuid[] is null or c.id = any($2::uuid[]))
                     and not exists (select 1 from change_set_line l
                                       join change_set s on s.brain_id = l.brain_id and s.id = l.set_id
                                      where l.brain_id = c.brain_id and l.new_claim_id = c.id
                                        and s.state in ('proposed', 'approved', 'applying'))
                   order by c.id, q.id`;

function judge(rows: PlanRow[], config: ReleaseConfig) {
  const byFact = new Map<string, { recordId: string; verdict: string | null; items: OpenItem[] }>();
  for (const r of rows) {
    const fact = byFact.get(r.claim_id) ?? {
      recordId: r.record_id,
      verdict: r.check_verdict,
      items: [],
    };
    fact.items.push({ kind: r.kind, reasons: reasonsOf(r.reasons) });
    byFact.set(r.claim_id, fact);
  }
  return [...byFact].map(([id, f]) => ({
    id,
    recordId: f.recordId,
    items: f.items,
    held: holds(f.items, f.verdict, config),
  }));
}

/** The plan for one Brain: per file the facts to release and to hold, and the counts by old reason. Reads only. */
export async function releasePlan(tx: Tx, brainId: string, config: ReleaseConfig): Promise<Plan> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<PlanRow>(WAITING, [brainId, null]);
    const files = new Map<string, FilePlan>();
    const plan: Plan = {
      files: [],
      releaseCount: 0,
      holdCount: 0,
      releaseBy: {},
      holdBy: {},
      openScore: 0,
      openCards: 0,
    };
    for (const f of judge(rows, config)) {
      const file = files.get(f.recordId) ?? {
        recordId: f.recordId,
        release: [],
        hold: [],
      };
      const why = oldReason(f.items);
      if (f.held) {
        file.hold.push(f.id);
        plan.holdCount += 1;
        plan.holdBy[why] = (plan.holdBy[why] ?? 0) + 1;
      } else {
        file.release.push(f.id);
        plan.releaseCount += 1;
        plan.releaseBy[why] = (plan.releaseBy[why] ?? 0) + 1;
      }
      files.set(f.recordId, file);
    }
    plan.files = [...files.values()].filter((f) => f.release.length > 0);
    const counts = await tx.query<{ score: number; cards: number }>(
      `select count(*) filter (where kind = 'score')::int as score, count(*)::int as cards
         from queue_item where brain_id = $1 and state = 'open'`,
      [brainId],
    );
    plan.openScore = counts[0]?.score ?? 0;
    plan.openCards = counts[0]?.cards ?? 0;
    return plan;
  });
}

/** The count of open cards of a Brain (the runner prints it before and after). */
export async function openCards(tx: Tx, brainId: string): Promise<number> {
  return inBrain(tx, brainId, async () => {
    const r = await tx.query<{ n: number }>(
      "select count(*)::int as n from queue_item where brain_id = $1 and state = 'open'",
      [brainId],
    );
    return r[0]?.n ?? 0;
  });
}

export type Released = {
  setId: string | null;
  released: number;
  skipped: number;
};

/**
 * Releases the given facts of one file in one piece of work. Each fact is read again under the lock and the rule is
 * applied again: a fact that changed (no longer proposed, confirmed, its file removed, a new open item that holds it)
 * is skipped. Writes nothing when no fact is left. Run it through `workAgain`.
 */
export async function releaseFile(
  tx: Tx,
  brainId: string,
  recordId: string,
  claimIds: string[],
  config: ReleaseConfig,
): Promise<Released> {
  if (claimIds.length === 0) return { setId: null, released: 0, skipped: 0 };
  // The Sorter's own locks first, as writeSort takes them: one Sorter write of a Brain at a time, then the record's.
  await lockSorterWrites(tx, brainId);
  return inBrain(tx, brainId, async () => {
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `sorter:record:${recordId}`,
    ]);
    // 1. The open items of these facts (every kind: a fact that has another open item stays out), by id.
    await tx.query<{ id: string; claim_id: string }>(
      `select id::text, claim_id::text from queue_item
        where brain_id = $1 and state = 'open' and claim_id = any($2::uuid[])
        order by id for update`,
      [brainId, claimIds],
    );
    // 2. Which facts are still for release, read under the item locks.
    const rows = await tx.query<PlanRow>(WAITING, [brainId, claimIds]);
    const other = new Set(
      (
        await tx.query<{ claim_id: string }>(
          `select distinct claim_id::text from queue_item
            where brain_id = $1 and state = 'open' and claim_id = any($2::uuid[])
              and kind not in ('approve', 'clash', 'score')`,
          [brainId, claimIds],
        )
      ).map((r) => r.claim_id),
    );
    const mine = judge(
      rows.filter((r) => r.record_id === recordId),
      config,
    ).filter((f) => !f.held && !other.has(f.id));
    const ids = mine.map((f) => f.id).sort();
    if (ids.length === 0) return { setId: null, released: 0, skipped: claimIds.length };
    // 3. The facts, by id, and only those still waiting: a fact that moved under the lock is dropped, the rest go on.
    const moved = await tx.query<{ id: string }>(
      `with locked as (
         select c.id from claim c
          where c.brain_id = $1 and c.id = any($2::uuid[]) and c.state = 'proposed' and c.trust <> 'confirmed'
          order by c.id for no key update of c)
       update claim c set state = 'live', retired_reason = null
         from locked where c.brain_id = $1 and c.id = locked.id
       returning c.id::text`,
      [brainId, ids],
    );
    const done = moved.map((m) => m.id).sort();
    if (done.length === 0) return { setId: null, released: 0, skipped: claimIds.length };
    // 4. The set and its lines (only the facts that moved).
    const set = await tx.query<{ id: string }>(
      `insert into change_set (brain_id, kind, state, record_id, made_by, applied_at, undo_until, lines)
       values ($1, 'release_rule', 'applied', $2::uuid, null, now(),
               now() + make_interval(days => $3::int), $4::int)
       returning id::text`,
      [brainId, recordId, CHANGE_SET_UNDO_DAYS, done.length],
    );
    const setId = set[0]?.id;
    if (!setId) throw new Error("the change set was not written");
    await tx.query(
      `insert into change_set_line (brain_id, set_id, n, claim_id, action, before_state, state)
       select $1, $2::uuid, x.n, x.id, 'release', 'proposed', 'applied'
         from unnest($3::uuid[]) with ordinality as x(id, n)`,
      [brainId, setId, done],
    );
    // 5. Every open Sorter item of the released facts is closed by rule, by claim_id, under the item locks taken above
    // (a fact that gained an open item of another kind was skipped in step 2). The set's id stays on them for the undo.
    await tx.query(
      `update queue_item
          set state = 'dismissed', decision = 'released_by_rule', decided_by = null, decided_at = now(),
              payload = payload || jsonb_build_object('closed_by_set', $3::text)
        where brain_id = $1 and claim_id = any($2::uuid[]) and state = 'open' and kind in ('approve', 'clash')`,
      [brainId, done, setId],
    );
    return {
      setId,
      released: done.length,
      skipped: claimIds.length - done.length,
    };
  });
}
