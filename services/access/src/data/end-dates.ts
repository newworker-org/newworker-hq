// Task R19a: end dates and "this replaces that", written after the Checker (switch reader_end_dates).
//
// The Reader only notes what it saw (a step with ids and dates, never quote text). This module
// writes `true_to` and `replaces` when the Checker holds the fact, and never before. Every
// statement names the Brain first (inBrain), takes parameters only, and cannot reach a fact of
// another Brain: both ids are looked up with this Brain's id. A fact stays "live" with its
// period closed. Nothing is deleted. The undo clears exactly what a run wrote.

import { inBrain, type Tx } from "./tx.js";

/** One thing the Reader noted for a fact it wrote. All values are ids and ISO dates. */
export type EndNote =
  | { kind: "to"; claim: string; trueTo: string }
  | { kind: "link"; claim: string; old: string; closeOn: string };

export type AppliedEnd =
  | { kind: "to"; claim: string; trueTo: string }
  /** setOld: this run itself set the old fact's `true_to` (undo clears it only then). */
  | { kind: "link"; claim: string; old: string; closeOn: string; setOld: boolean };

/** Why a note was not written, counted by the CLI and the step. */
export type EndRefusal = "not_held" | "no_period" | "already_set" | "gone";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The notes of a record's Reader steps, read back as data. A malformed item is skipped. */
export async function notesOfRecord(tx: Tx, brainId: string, recordId: string): Promise<EndNote[]> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ message: unknown }>(
      `select message from run_step
        where brain_id = $1 and verb = 'end_dates' and state = 'ok'
          and target like $2 order by task_id, n`,
      [brainId, `record:${recordId} batch %`],
    );
    const out: EndNote[] = [];
    for (const r of rows) {
      const items = (r.message as { items?: unknown } | null)?.items;
      if (!Array.isArray(items)) continue;
      for (const i of items as Record<string, unknown>[]) {
        const claim = String(i.claim ?? "");
        if (!UUID.test(claim)) continue;
        if (i.kind === "to" && ISO.test(String(i.trueTo))) {
          out.push({ kind: "to", claim, trueTo: String(i.trueTo) });
        } else if (
          i.kind === "link" &&
          UUID.test(String(i.old)) &&
          ISO.test(String(i.closeOn)) &&
          i.old !== claim
        ) {
          out.push({ kind: "link", claim, old: String(i.old), closeOn: String(i.closeOn) });
        }
      }
    }
    return out;
  });
}

/**
 * Writes the notes whose facts the Checker holds (trust checked or confirmed, state live).
 * A fact the Checker broke or left alone retires nothing. A link needs both facts held. Only an
 * empty `true_to` / `replaces` is filled, so a second run changes nothing.
 */
export async function applyEndDates(
  tx: Tx,
  brainId: string,
  notes: EndNote[],
): Promise<{ applied: AppliedEnd[]; refused: Record<EndRefusal, number> }> {
  return inBrain(tx, brainId, async () => {
    const applied: AppliedEnd[] = [];
    const refused: Record<EndRefusal, number> = {
      not_held: 0,
      no_period: 0,
      already_set: 0,
      gone: 0,
    };
    for (const n of notes) {
      if (n.kind === "to") {
        const rows = await tx.query<{ id: string }>(
          `update claim set true_to = $2::date
            where id = $1 and brain_id = $3 and kind = 'fact' and state = 'live'
              and trust in ('checked', 'confirmed') and true_to is null
              and (true_from is null or true_from <= $2::date)
          returning id::text`,
          [n.claim, n.trueTo, brainId],
        );
        if (rows[0]) applied.push(n);
        else refused[await why(tx, brainId, n.claim, n.trueTo)] += 1;
        continue;
      }
      // A link: the old fact is closed on that day and the new fact points at it.
      const before = await tx.query<{ true_to: string | null }>(
        "select true_to::text from claim where id = $1 and brain_id = $2",
        [n.old, brainId],
      );
      const setOld = before[0] !== undefined && before[0].true_to === null;
      const old = await tx.query<{ id: string }>(
        `update claim set true_to = $2::date
          where id = $1 and brain_id = $3 and kind = 'fact' and state = 'live'
            and trust in ('checked', 'confirmed') and (true_to is null or true_to = $2::date)
            and (true_from is null or true_from <= $2::date)
            and exists (select 1 from claim nw where nw.id = $4 and nw.brain_id = $3
                         and nw.kind = 'fact' and nw.state = 'live'
                         and nw.trust in ('checked', 'confirmed') and nw.replaces is null)
        returning id::text`,
        [n.old, n.closeOn, brainId, n.claim],
      );
      if (!old[0]) {
        refused[await why(tx, brainId, n.old, n.closeOn)] += 1;
        continue;
      }
      await tx.query(
        `update claim set replaces = $1 where id = $2 and brain_id = $3 and replaces is null`,
        [n.old, n.claim, brainId],
      );
      applied.push({ ...n, setOld });
    }
    return { applied, refused };
  });
}

async function why(tx: Tx, brainId: string, claim: string, date: string): Promise<EndRefusal> {
  const rows = await tx.query<{ held: boolean; set: boolean; period: boolean }>(
    `select state = 'live' and trust in ('checked', 'confirmed') as held,
            true_to is not null as set,
            true_from is null or true_from <= $3::date as period
       from claim where id = $1 and brain_id = $2`,
    [claim, brainId, date],
  );
  const r = rows[0];
  if (!r) return "gone";
  if (!r.held) return "not_held";
  if (!r.period) return "no_period";
  return r.set ? "already_set" : "not_held";
}

/**
 * Undo of one run: clears `true_to` and `replaces` where they still hold the values the run's
 * step names. The ids come from that step's own message. Returns how many facts were cleared.
 * `verb` names the step to read: step (a) by default; step (c) passes "replace_applied".
 */
export async function undoEndDates(
  tx: Tx,
  brainId: string,
  taskId: string,
  verb = "end_dates_applied",
): Promise<{ cleared: number; steps: number }> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ message: unknown }>(
      `select message from run_step
        where brain_id = $1 and task_id = $2 and verb = $3 and state = 'ok'`,
      [brainId, taskId, verb],
    );
    let cleared = 0;
    for (const r of rows) {
      const items = (r.message as { items?: AppliedEnd[] } | null)?.items ?? [];
      for (const i of items) {
        if (i.kind === "to") {
          cleared += (
            await tx.query(
              `update claim set true_to = null
                where id = $1 and brain_id = $3 and true_to = $2::date returning id`,
              [i.claim, i.trueTo, brainId],
            )
          ).length;
        } else {
          cleared += (
            await tx.query(
              `update claim set replaces = null
                where id = $1 and brain_id = $3 and replaces = $2 returning id`,
              [i.claim, i.old, brainId],
            )
          ).length;
          if (i.setOld === true) {
            cleared += (
              await tx.query(
                `update claim set true_to = null
                  where id = $1 and brain_id = $3 and true_to = $2::date returning id`,
                [i.old, i.closeOn, brainId],
              )
            ).length;
          }
        }
      }
    }
    return { cleared, steps: rows.length };
  });
}

export type LinkSample = {
  oldId: string;
  newId: string;
  oldQuote: string;
  newQuote: string;
  oldTitle: string;
  newTitle: string;
  trueTo: string;
};

/** The links written in a Brain: the new fact's `replaces`, both quotes. No verdict, no reason. */
export async function linksWritten(tx: Tx, brainId: string): Promise<LinkSample[]> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{
      old_id: string;
      new_id: string;
      old_quote: string | null;
      new_quote: string | null;
      old_title: string | null;
      new_title: string | null;
      true_to: string;
    }>(
      `select o.id::text as old_id, n.id::text as new_id, o.quote as old_quote, n.quote as new_quote,
              ro.title as old_title, rn.title as new_title, o.true_to::text as true_to
         from claim n
         join claim o on o.id = n.replaces and o.brain_id = n.brain_id
         left join record ro on ro.id = o.record_id and ro.brain_id = o.brain_id
         left join record rn on rn.id = n.record_id and rn.brain_id = n.brain_id
        where n.brain_id = $1 and n.origin = 'worker' and o.true_to is not null
        order by n.id`,
      [brainId],
    );
    return rows.map((r) => ({
      oldId: r.old_id,
      newId: r.new_id,
      oldQuote: r.old_quote ?? "",
      newQuote: r.new_quote ?? "",
      oldTitle: r.old_title ?? "",
      newTitle: r.new_title ?? "",
      trueTo: r.true_to,
    }));
  });
}

/** Facts in a Brain by what the end-date step left on them (for the counts by reason). */
export async function endCounts(
  tx: Tx,
  brainId: string,
): Promise<{ withEnd: number; links: number; draftWithEnd: number }> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ with_end: string; links: string; draft_end: string }>(
      `select count(*) filter (where true_to is not null)::text as with_end,
              count(*) filter (where replaces is not null)::text as links,
              count(*) filter (where true_to is not null and trust = 'draft')::text as draft_end
         from claim where brain_id = $1 and origin = 'worker' and kind = 'fact'`,
      [brainId],
    );
    const r = rows[0];
    return {
      withEnd: Number(r?.with_end ?? 0),
      links: Number(r?.links ?? 0),
      draftWithEnd: Number(r?.draft_end ?? 0),
    };
  });
}

/**
 * Counts by reason for a Brain: the Reader's refusals of an end date or a link (read from the
 * handover of its tasks, "end_*" and "ref_*" words) and the Checker step's own refusals.
 */
export async function reasonCounts(tx: Tx, brainId: string): Promise<Record<string, number>> {
  return inBrain(tx, brainId, async () => {
    const out: Record<string, number> = {};
    const add = (k: string, n: number) => {
      out[k] = (out[k] ?? 0) + n;
    };
    const tasks = await tx.query<{ handover: string | null }>(
      `select handover from task where brain_id = $1 and worker = 'reader' and handover like '%Refused:%'`,
      [brainId],
    );
    for (const t of tasks) {
      for (const m of (t.handover ?? "").matchAll(/\b((?:end|ref)_[a-z_]+) (\d+)/g)) {
        add(m[1] ?? "", Number(m[2]));
      }
    }
    const steps = await tx.query<{ message: unknown }>(
      `select message from run_step where brain_id = $1 and verb = 'end_dates_applied'`,
      [brainId],
    );
    for (const s of steps) {
      const m = (s.message ?? {}) as { items?: unknown[]; refused?: Record<string, number> };
      add("written", m.items?.length ?? 0);
      for (const [k, n] of Object.entries(m.refused ?? {})) add(`checker_${k}`, n);
    }
    return out;
  });
}
