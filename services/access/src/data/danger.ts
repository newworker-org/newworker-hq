// The danger request (plan 6, task S4.1; migration 0041): one way for every act of the Yok et level.
//
//   1. A founder sees the numbers of what would go (records, facts, things, links, kept files, bytes: numbers only).
//   2. They type the Brain's name; it must be the name, in Turkish case rules (sameName).
//   3. On a customer's Brain the request waits for a second founder (Onayla, or Reddet). Nobody confirms their own
//      request (the database refuses it too: danger_request_not_self). Any founder may cancel while it waits.
//   4. Before the act a copy is made (data/copies.ts, plan 3 U2.1) and its key written to the request's snapshot_key.
//      A copy that fails stops everything: "Yedek alınamadı; işlem başlamadı." and nothing changes.
//   5. The act runs in the same piece of work as the request's end, and writes one danger_act line (numbers only),
//      which writes its Geçmiş line (0057).
//
// The acts themselves are built by later tasks (S4.2 Boşalt and Yeniden kur, S4.3 Kalıcı sil) and register in
// DANGER_RUNS. An act that is not there is not offered and is refused. Our own Brain is never emptied, rebuilt or
// deleted. No agent, no key and no Ask command reaches this module: only routes/danger.ts imports it.

import type { BrainLife, DangerAction, DangerNumbers } from "@hq/contracts";
import type { DbPool, FileStore } from "../platform/types.js";
import { type CopyMade, makeCopy } from "./copies.js";
import { writeHistory } from "./history.js";
import { storageUsed } from "./storage.js";
import { inBrain, type Tx, work } from "./tx.js";

/** What an act gets when it runs, inside the request's piece of work, with the Brain named. */
export type DangerContext = {
  brainId: string;
  requestId: string;
  askedBy: string;
  confirmedBy: string | null;
  numbers: DangerNumbers;
  copy: CopyMade;
};

/** Work to do once the piece of work is committed (the kept files to remove, for example). */
export type After = (stores: { files: FileStore }) => Promise<void>;

export type DangerRun = {
  /** The lives a Brain may be in for the act to start. */
  from: readonly BrainLife[];
  /** The act. Throws to roll everything back (the request stays as it was). May give work for after the commit. */
  run: (tx: Tx, ctx: DangerContext) => Promise<{ after?: After } | undefined>;
  /** What the act costs to run, in USD, for the screen (Yeniden kur). Null: nothing. */
  price?: (tx: Tx, brainId: string) => Promise<number | null>;
};

/** The acts that are built. S4.2 and S4.3 add theirs. */
export const DANGER_RUNS: Partial<Record<DangerAction, DangerRun>> = {};

/** The Brain's name as it was typed is its name: the same letters, in Turkish case rules, spaces at the ends aside. */
export function sameName(typed: string, name: string): boolean {
  const fold = (s: string) => s.normalize("NFC").trim().toLocaleLowerCase("tr-TR");
  return typed.trim() !== "" && fold(typed) === fold(name);
}

type DangerBrain = {
  id: string;
  kind: string;
  state: string;
  life: BrainLife;
  name: string;
};

/** A customer's Brain waits for a second founder. */
export const needsSecond = (b: Pick<DangerBrain, "state">) => b.state === "customer";

export async function dangerBrain(tx: Tx, slug: string): Promise<DangerBrain | null> {
  const rows = await tx.query<DangerBrain>(
    "select id::text, kind, state, life, name from brain where slug = $1",
    [slug],
  );
  return rows[0] ?? null;
}

/** What the acts would remove or touch, in numbers. The Brain is named by the caller. */
export async function dangerNumbers(tx: Tx, brainId: string): Promise<DangerNumbers> {
  const rows = await tx.query<{
    records: number;
    kept_files: number;
    facts: number;
    links: number;
    things: number;
  }>(
    `select (select count(*)::int from record where brain_id = $1) as records,
            (select count(*)::int from record where brain_id = $1 and storage_key is not null) as kept_files,
            (select count(*)::int from claim where brain_id = $1 and kind <> 'relation') as facts,
            (select count(*)::int from claim where brain_id = $1 and kind = 'relation') as links,
            (select count(*)::int from thing where brain_id = $1) as things`,
    [brainId],
  );
  const r = rows[0];
  return {
    records: r?.records ?? 0,
    facts: r?.facts ?? 0,
    things: r?.things ?? 0,
    links: r?.links ?? 0,
    kept_files: r?.kept_files ?? 0,
    bytes: await storageUsed(tx, brainId),
  };
}

type RequestRow = {
  id: string;
  action: DangerAction;
  asked_by: string;
  asked_name: string;
  created_at: Date;
  confirmed_by: string | null;
  confirmed_name: string | null;
  cancelled_by: string | null;
  cancelled_name: string | null;
  snapshot_key: string | null;
  counts: Record<string, number>;
};

const REQUEST_SELECT = `select d.id::text, d.action, d.asked_by::text, a.name as asked_name, d.created_at,
          d.confirmed_by::text, c.name as confirmed_name, d.cancelled_by::text, x.name as cancelled_name,
          d.snapshot_key, d.counts
     from danger_request d
     join person a on a.id = d.asked_by
     left join person c on c.id = d.confirmed_by
     left join person x on x.id = d.cancelled_by`;

export type RequestState = "waiting" | "done" | "cancelled";

/** Waiting: neither ended nor run. A run request has its copy named (snapshot_key). */
export const stateOf = (r: Pick<RequestRow, "cancelled_by" | "snapshot_key">): RequestState =>
  r.cancelled_by !== null ? "cancelled" : r.snapshot_key !== null ? "done" : "waiting";

const NUMBER_KEYS = ["records", "facts", "things", "links", "kept_files", "bytes"] as const;

export function requestView(r: RequestRow) {
  const numbers = Object.fromEntries(
    NUMBER_KEYS.map((k) => [k, Number(r.counts[k] ?? 0)]),
  ) as DangerNumbers;
  return {
    id: r.id,
    action: r.action,
    state: stateOf(r),
    asked_by: { id: r.asked_by, name: r.asked_name },
    asked_at: r.created_at.toISOString(),
    confirmed_by:
      r.confirmed_by && r.confirmed_name ? { id: r.confirmed_by, name: r.confirmed_name } : null,
    cancelled_by:
      r.cancelled_by && r.cancelled_name ? { id: r.cancelled_by, name: r.cancelled_name } : null,
    numbers,
  };
}
export type RequestView = ReturnType<typeof requestView>;

async function requestOf(tx: Tx, brainId: string, id: string, lock = false) {
  const rows = await tx.query<RequestRow>(
    `${REQUEST_SELECT} where d.brain_id = $1 and d.id = $2${lock ? " for update of d" : ""}`,
    [brainId, id],
  );
  return rows[0] ?? null;
}

/** The requests of a Brain that wait for a second founder, newest first. */
export async function waitingOf(tx: Tx, brainId: string): Promise<RequestView[]> {
  const rows = await tx.query<RequestRow>(
    `${REQUEST_SELECT}
      where d.brain_id = $1 and d.cancelled_by is null and d.snapshot_key is null
      order by d.created_at desc, d.id limit 10`,
    [brainId],
  );
  return rows.map(requestView);
}

/** GET danger: the acts that are built, with their numbers and price, and the requests that wait. */
export async function dangerRead(pool: DbPool, brain: DangerBrain) {
  return work(pool, (tx) =>
    inBrain(tx, brain.id, async () => {
      const numbers = await dangerNumbers(tx, brain.id);
      const acts = [];
      for (const [action, act] of Object.entries(DANGER_RUNS) as [DangerAction, DangerRun][]) {
        acts.push({
          action,
          numbers,
          price_usd: act.price ? await act.price(tx, brain.id) : null,
          closed:
            brain.kind === "own"
              ? ("own" as const)
              : act.from.includes(brain.life)
                ? null
                : ("life" as const),
        });
      }
      return { acts, second_founder: needsSecond(brain), waiting: await waitingOf(tx, brain.id) };
    }),
  );
}

export type DangerRefusal =
  | "not_built"
  | "own"
  | "life"
  | "wrong_name"
  | "waiting"
  | "own_request"
  | "already_decided"
  | "not_found"
  | "copy_failed"
  /** The Brain became a customer's while the copy was made: it now needs a second founder. */
  | "second_needed";

/** The act ran, or waits for a second founder. */
export type DangerDone = { request: RequestView; after: After | null };

/**
 * Runs a request that may run now: the copy first, then in one piece of work the request's end (its copy named, and
 * its confirm when a second founder gave one), the act and its line in the log of danger acts.
 */
async function runNow(
  pool: DbPool,
  copies: FileStore | null,
  brain: DangerBrain,
  input: {
    action: DangerAction;
    act: DangerRun;
    askedBy: string;
    confirmedBy: string | null;
    /** An existing request (a confirm), or null to add it now. */
    requestId: string | null;
  },
): Promise<DangerDone | DangerRefusal> {
  let copy: CopyMade;
  if (copies === null) return "copy_failed";
  try {
    copy = await makeCopy(pool, copies, {
      brainId: brain.id,
      why: input.action,
      personId: input.confirmedBy ?? input.askedBy,
    });
  } catch {
    return "copy_failed";
  }
  return work(pool, (tx) =>
    inBrain(tx, brain.id, async () => {
      // The copy may have taken minutes: the Brain's life and state are read again, locked, before the act.
      const now = await tx.query<{ life: BrainLife; state: string }>(
        "select life, state from brain where id = $1 for update",
        [brain.id],
      );
      if (!now[0] || !input.act.from.includes(now[0].life)) return "life" as const;
      if (input.confirmedBy === null && now[0].state === "customer")
        return "second_needed" as const;
      const numbers = await dangerNumbers(tx, brain.id);
      let requestId = input.requestId;
      if (requestId === null) {
        const added = await tx.query<{ id: string }>(
          `insert into danger_request (brain_id, action, asked_by, counts) values ($1, $2, $3, $4)
           returning id::text`,
          [brain.id, input.action, input.askedBy, JSON.stringify(numbers)],
        );
        requestId = added[0]?.id ?? "";
      } else {
        const now = await requestOf(tx, brain.id, requestId, true);
        if (!now || stateOf(now) !== "waiting") return "already_decided" as const;
      }
      await tx.query(
        `update danger_request set snapshot_key = $3,
                confirmed_by = coalesce($4::uuid, confirmed_by),
                confirmed_at = case when $4::uuid is null then confirmed_at else now() end
          where brain_id = $1 and id = $2`,
        [brain.id, requestId, copy.key, input.confirmedBy],
      );
      const done = await input.act.run(tx, {
        brainId: brain.id,
        requestId,
        askedBy: input.askedBy,
        confirmedBy: input.confirmedBy,
        numbers,
        copy,
      });
      await tx.query(
        `insert into danger_act (brain_id, action, done_by, confirmed_by, counts) values ($1, $2, $3, $4, $5)`,
        [brain.id, input.action, input.askedBy, input.confirmedBy, JSON.stringify(numbers)],
      );
      const row = await requestOf(tx, brain.id, requestId);
      if (!row) throw new Error("The danger request is gone.");
      return { request: requestView(row), after: done?.after ?? null };
    }),
  );
}

/**
 * POST danger: a founder asks for an act. Refused before anything is written: an act that is not built, our own
 * Brain, a life the act does not start from, a name that is not the Brain's, a request that already waits. A
 * customer's Brain then waits for a second founder (one Geçmiş line); any other runs now.
 */
export async function askDanger(
  pool: DbPool,
  copies: FileStore | null,
  brain: DangerBrain,
  input: { action: DangerAction; typedName: string; personId: string },
): Promise<DangerDone | DangerRefusal> {
  const act = DANGER_RUNS[input.action];
  if (!act) return "not_built";
  if (brain.kind === "own") return "own";
  if (!act.from.includes(brain.life)) return "life";
  if (!sameName(input.typedName, brain.name)) return "wrong_name";
  if (!needsSecond(brain)) {
    const open = await work(pool, (tx) => inBrain(tx, brain.id, () => waitingOf(tx, brain.id)));
    if (open.length > 0) return "waiting";
    return runNow(pool, copies, brain, {
      action: input.action,
      act,
      askedBy: input.personId,
      confirmedBy: null,
      requestId: null,
    });
  }
  return work(pool, (tx) =>
    inBrain(tx, brain.id, async () => {
      // One request waits at a time: the Brain's row is the lock, so two asks at once queue here.
      await tx.query("select 1 from brain where id = $1 for update", [brain.id]);
      if ((await waitingOf(tx, brain.id)).length > 0) return "waiting" as const;
      const numbers = await dangerNumbers(tx, brain.id);
      const added = await tx.query<{ id: string }>(
        `insert into danger_request (brain_id, action, asked_by, counts) values ($1, $2, $3, $4)
         returning id::text`,
        [brain.id, input.action, input.personId, JSON.stringify(numbers)],
      );
      const id = added[0]?.id ?? "";
      await writeHistory(tx, {
        brainId: brain.id,
        kind: "danger",
        act: `ask ${input.action}`,
        personId: input.personId,
        source: "brain",
        sourceId: brain.id,
        detail: { request: id, action: input.action },
      });
      const row = await requestOf(tx, brain.id, id);
      if (!row) throw new Error("The danger request is gone.");
      return { request: requestView(row), after: null };
    }),
  );
}

/** POST danger/:id/confirm: a second founder's Onayla. Then the copy and the act, as an ask that needs none. */
export async function confirmDanger(
  pool: DbPool,
  copies: FileStore | null,
  brain: DangerBrain,
  input: { requestId: string; personId: string },
): Promise<DangerDone | DangerRefusal> {
  const row = await work(pool, (tx) =>
    inBrain(tx, brain.id, () => requestOf(tx, brain.id, input.requestId)),
  );
  if (!row) return "not_found";
  if (stateOf(row) !== "waiting") return "already_decided";
  if (row.asked_by === input.personId) return "own_request";
  const act = DANGER_RUNS[row.action];
  if (!act) return "not_built";
  if (brain.kind === "own") return "own";
  if (!act.from.includes(brain.life)) return "life";
  return runNow(pool, copies, brain, {
    action: row.action,
    act,
    askedBy: row.asked_by,
    confirmedBy: input.personId,
    requestId: row.id,
  });
}

/** POST danger/:id/cancel: any founder's Reddet or Vazgeç while the request waits. One Geçmiş line. */
export async function cancelDanger(
  pool: DbPool,
  brain: DangerBrain,
  input: { requestId: string; personId: string },
): Promise<DangerDone | DangerRefusal> {
  return work(pool, (tx) =>
    inBrain(tx, brain.id, async () => {
      const row = await requestOf(tx, brain.id, input.requestId, true);
      if (!row) return "not_found" as const;
      if (stateOf(row) !== "waiting") return "already_decided" as const;
      await tx.query(
        "update danger_request set cancelled_by = $3, cancelled_at = now() where brain_id = $1 and id = $2",
        [brain.id, row.id, input.personId],
      );
      await writeHistory(tx, {
        brainId: brain.id,
        kind: "danger",
        act: `refuse ${row.action}`,
        personId: input.personId,
        source: "brain",
        sourceId: brain.id,
        detail: { request: row.id, action: row.action },
      });
      const now = await requestOf(tx, brain.id, row.id);
      if (!now) throw new Error("The danger request is gone.");
      return { request: requestView(now), after: null };
    }),
  );
}
