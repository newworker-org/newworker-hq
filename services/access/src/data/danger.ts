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
import type { HouseRules } from "../rules/house.js";
import { type CopyMade, makeCopy } from "./copies.js";
import { writeHistory } from "./history.js";
import { storageUsed } from "./storage.js";
import { inBrain, type Tx, work } from "./tx.js";

/** What an act gets when it runs, inside the request's piece of work, with the Brain named. */
/** config/danger.yaml wait_days: how long a Brain marked for deletion waits, by its state. */
export type WaitDays = HouseRules["danger"]["wait_days"];

export type DangerContext = {
  brainId: string;
  /** The house's wait days (Kalıcı sil), or null when this service read none. */
  waits: WaitDays | null;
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
  /** Work of the act still open on the Brain (Yeniden kur: a Reader job queued or running): the act waits for it. */
  busy?: (tx: Tx, brainId: string) => Promise<boolean>;
  /** What the act costs to run, in USD, for the screen (Yeniden kur). Null: nothing. */
  price?: (tx: Tx, brainId: string) => Promise<number | null>;
  /** The days a Brain waits after the act (Kalıcı sil), for the screen. Null: no wait. */
  wait?: (tx: Tx, brainId: string, waits: WaitDays | null) => Promise<number | null>;
  /** The word of its line in the log of danger acts, when it is not the action's own (erase: to_be_deleted). */
  logAs?: "to_be_deleted";
  /** The act writes its own line in the log of danger acts (the door danger_clear does, so it runs once). */
  logsItself?: true;
};

/**
 * Kalıcı sil (plan 6, task S4.3): from an archived Brain only. The Brain moves to to_be_deleted with its erase day,
 * delete_after, the house's wait from today (config/danger.yaml): a customer's or a sector Brain 14 days, a prospect's
 * 14 with a file that did not come from the web (an upload, a share link, an import, typed text) and 1 without, a target's 1. The erase itself is the hand job of S5.3, not here. Any founder
 * may stop the wait (cancelDeleteWait): the Brain goes back to archived, as it was.
 */
export async function eraseWait(
  tx: Tx,
  brainId: string,
  waits: WaitDays | null,
): Promise<number | null> {
  if (waits === null) return null;
  const rows = await tx.query<{ state: string; files: boolean }>(
    `select b.state,
            exists (select 1 from record r where r.brain_id = b.id and r.origin not in ('crawl', 'lookup')) as files
       from brain b where b.id = $1`,
    [brainId],
  );
  const b = rows[0];
  if (!b) return null;
  switch (b.state) {
    case "customer":
      return waits.customer;
    case "sector":
      return waits.sector;
    case "target":
      return waits.target;
    case "prospect":
      return b.files ? waits.prospect_with_files : waits.prospect_public_only;
    default:
      return null; // our own Brain: never deleted
  }
}

const ERASE: DangerRun = {
  from: ["archived"],
  logAs: "to_be_deleted",
  wait: eraseWait,
  run: async (tx, ctx) => {
    const days = await eraseWait(tx, ctx.brainId, ctx.waits);
    if (days === null) throw new Error("No wait days for this Brain: it is not deleted.");
    await tx.query(
      // The day is counted from Istanbul's date, the later of the two: the 0041 trigger refuses a day before
      // tomorrow in either, and from 00:00 to 03:00 in Istanbul the UTC date is still yesterday's.
      `update brain set life = 'to_be_deleted',
              delete_after = greatest(current_date, (now() at time zone 'Europe/Istanbul')::date) + $2::int
        where id = $1`,
      [ctx.brainId, days],
    );
    return undefined;
  },
};

/** A failure after the act whose message holds counts only, so the route may log it as it is. */
export class CountedFailure extends Error {
  override name = "CountedFailure";
}

/** Only a key under the Brain's own folder is removed: a key of another Brain is never touched. */
const ownKey = (brainId: string, key: string) => key.startsWith(`brains/${brainId}/`);

/**
 * Boşalt (plan 6, task S4.2): through the door danger_clear (migration 0067), which checks everything again under the
 * Brain's lock, deletes the Brain's knowledge and keeps its shell, and writes the line in the log of danger acts. The
 * kept files it answers are removed from the store after the commit. The copy made first holds the rows; it does not
 * hold the files (data/copies.ts: their keys and fingerprints only).
 */
const FLUSH: DangerRun = {
  from: ["active", "paused"],
  logsItself: true,
  run: async (tx, ctx) => {
    const rows = await tx.query<{ file_keys: string[] }>(
      "select file_keys from danger_clear($1::uuid)",
      [ctx.requestId],
    );
    const keys = rows[0]?.file_keys ?? [];
    return {
      // Every file is tried; one that fails is left (the route logs it, ids only) and the rest still go.
      after: async ({ files }) => {
        let failed = 0;
        for (const key of keys) {
          if (!ownKey(ctx.brainId, key)) failed++;
          else await files.remove(key).catch(() => failed++);
        }
        if (failed > 0)
          throw new CountedFailure(`${failed} of ${keys.length} kept files were not removed.`);
      },
    };
  },
};

/**
 * The files Yeniden kur reads again: every record of the Brain that is kept and was read into passages. Each is one
 * Reader task, so the most it can cost is the files times the Reader's budget (its current card, worker_card).
 */
async function filesToRead(tx: Tx, brainId: string) {
  const rows = await tx.query<{ files: number; usd: string | null }>(
    `select (select count(*)::int from record r
              where r.brain_id = $1 and r.removed_at is null
                and exists (select 1 from passage p where p.brain_id = r.brain_id and p.record_id = r.id)) as files,
            (select card->'budget'->>'usd' from worker_card where worker = 'reader' and status = 'current') as usd`,
    [brainId],
  );
  return { files: rows[0]?.files ?? 0, usd: rows[0]?.usd ?? null };
}

/**
 * Yeniden kur (plan 6, task S4.2), priced first: the most it can cost is the files to read times the Reader's
 * budget (null when the Reader has no card: then it is not offered as priced and is refused). Through the same door,
 * it deletes the facts and what hangs on them; files, passages and things stay. Then every read file gets one Reader
 * task, queued as a hand task with the card's budget, the way pnpm engine:read queues one.
 */
export async function rebuildPrice(tx: Tx, brainId: string): Promise<number | null> {
  const { files, usd } = await filesToRead(tx, brainId);
  if (usd === null) return null;
  // Rounded up to the cent, so the price shown is never below what the jobs may spend.
  return Math.ceil(files * Number(usd) * 100 - 1e-9) / 100;
}

/** A Reader job of the Brain that has not ended: a rebuild now would read a file twice, or keep old facts. */
async function readerBusy(tx: Tx, brainId: string): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from task where brain_id = $1 and worker = 'reader'
        and state in ('queued', 'running', 'waiting', 'person') limit 1`,
    [brainId],
  );
  return rows.length > 0;
}

const REBUILD: DangerRun = {
  from: ["active", "paused"],
  logsItself: true,
  busy: readerBusy,
  price: rebuildPrice,
  run: async (tx, ctx) => {
    const { usd } = await filesToRead(tx, ctx.brainId);
    if (usd === null) throw new Error("The Reader has no current card: nothing can be read again.");
    await tx.query("select 1 from danger_clear($1::uuid)", [ctx.requestId]);
    await tx.query(
      `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
       select $1, 'reader', 'research', 'hand', jsonb_build_object('record_id', r.id::text), $2::numeric, 'queued'
         from record r
        where r.brain_id = $1 and r.removed_at is null
          and exists (select 1 from passage p where p.brain_id = r.brain_id and p.record_id = r.id)`,
      [ctx.brainId, usd],
    );
    return undefined;
  },
};

/** The acts that are built, in the screen's order. */
export const DANGER_RUNS: Partial<Record<DangerAction, DangerRun>> = {
  flush: FLUSH,
  rebuild: REBUILD,
  erase: ERASE,
};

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
export async function dangerRead(pool: DbPool, brain: DangerBrain, waits: WaitDays | null = null) {
  return work(pool, (tx) =>
    inBrain(tx, brain.id, async () => {
      const numbers = await dangerNumbers(tx, brain.id);
      const acts = [];
      for (const [action, act] of Object.entries(DANGER_RUNS) as [DangerAction, DangerRun][]) {
        acts.push({
          action,
          numbers,
          price_usd: act.price ? await act.price(tx, brain.id) : null,
          wait_days: act.wait ? await act.wait(tx, brain.id, waits) : null,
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
  | "second_needed"
  /** A priced act would now cost more than the price the asker was shown (more files, or a higher budget). */
  | "price_changed";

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
    waits: WaitDays | null;
    /** A priced act's most: the price the asker was shown. Null for an act with no price. */
    ceiling: number | null;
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
      // Read again under the lock: the price may have grown, or a Reader job started, while the copy was made.
      const shown = await ready(tx, brain.id, input.act, input.ceiling);
      if (typeof shown === "string") return shown;
      const numbers = await dangerNumbers(tx, brain.id);
      let requestId = input.requestId;
      if (requestId === null) {
        const added = await tx.query<{ id: string }>(
          `insert into danger_request (brain_id, action, asked_by, counts) values ($1, $2, $3, $4)
           returning id::text`,
          [brain.id, input.action, input.askedBy, keptCounts(numbers, shown.price)],
        );
        requestId = added[0]?.id ?? "";
      } else {
        const now = await requestOf(tx, brain.id, requestId, true);
        if (!now || stateOf(now) !== "waiting") return "already_decided" as const;
        // Closed before the act: Boşalt removes the Brain's cards, this one with them.
        if (input.confirmedBy !== null)
          await closeCard(tx, brain.id, requestId, "done", input.confirmedBy);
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
        waits: input.waits,
        requestId,
        askedBy: input.askedBy,
        confirmedBy: input.confirmedBy,
        numbers,
        copy,
      });
      if (!input.act.logsItself)
        await tx.query(
          `insert into danger_act (brain_id, action, done_by, confirmed_by, counts) values ($1, $2, $3, $4, $5)`,
          [
            brain.id,
            input.act.logAs ?? input.action,
            input.askedBy,
            input.confirmedBy,
            JSON.stringify(numbers),
          ],
        );
      const row = await requestOf(tx, brain.id, requestId);
      if (!row) throw new Error("The danger request is gone.");
      return { request: requestView(row), after: done?.after ?? null };
    }),
  );
}

// ---------- the cards (0072, S4.1b) ----------
/** The words of a card's title: fixed Turkish, no Brain words (the screen writes the sentence). */
const CARD_TITLE = {
  danger: "Tehlikeli adım onay bekliyor",
  danger_day: "Silme bekleyişi bitti",
} as const;

/** A request that waits for a second founder gets its card on Bugün and in the bar's count, once. */
async function openCard(
  tx: Tx,
  brainId: string,
  requestId: string,
  action: DangerAction,
  askedBy: string,
) {
  await tx.query(
    `insert into queue_item (brain_id, kind, title, payload)
     values ($1, 'danger', $2, jsonb_build_object('request_id', $3::text, 'action', $4::text, 'asked_by', $5::text))
     on conflict ((payload->>'request_id')) where kind = 'danger' do nothing`,
    [brainId, CARD_TITLE.danger, requestId, action, askedBy],
  );
}

/** The request's card closes: done when it ran, dismissed when it was cancelled. */
async function closeCard(
  tx: Tx,
  brainId: string,
  requestId: string,
  end: "done" | "dismissed",
  personId: string,
) {
  await tx.query(
    `update queue_item set state = $3, decision = case when $3 = 'done' then 'confirm' else 'refuse' end,
            decided_by = $4, decided_at = now()
      where brain_id = $1 and kind = 'danger' and payload->>'request_id' = $2 and state = 'open'`,
    [brainId, requestId, end, personId],
  );
}

/**
 * The loop's upkeep: each Brain marked for deletion whose day has come (`today`, Istanbul's date, YYYY-MM-DD) gets
 * one card, "bekleme bitti". The erase itself is a founder's step (S5.3). Returns how many cards it wrote.
 */
export async function dangerDayCards(tx: Tx, today: string): Promise<number> {
  const rows = await tx.query(
    `insert into queue_item (brain_id, kind, title, payload)
     select b.id, 'danger_day', $1, jsonb_build_object('day', to_char(b.delete_after, 'YYYY-MM-DD'))
       from brain b
      where b.life = 'to_be_deleted' and b.delete_after is not null
        and b.delete_after <= $2::date
        -- Stopping the wait locks the Brain's row: the two take turns, so a stopped wait never gets a card.
        for share of b
     on conflict (brain_id, (payload->>'day')) where kind = 'danger_day' do nothing
     returning id`,
    [CARD_TITLE.danger_day, today],
  );
  return rows.length;
}

/**
 * Before any copy: an act with open work waits for it, and a priced act (Yeniden kur) runs only when its price is
 * known and not above `ceiling`, the price the asker was shown (null: no price yet, at the ask). Gives the price.
 */
async function ready(
  tx: Tx,
  brainId: string,
  act: DangerRun,
  ceiling: number | null,
): Promise<DangerRefusal | { price: number | null }> {
  if (act.busy && (await act.busy(tx, brainId))) return "waiting";
  if (!act.price) return { price: null };
  const price = await act.price(tx, brainId);
  if (price === null) return "not_built";
  if (ceiling !== null && price > ceiling) return "price_changed";
  return { price };
}

const readyNow = (pool: DbPool, brainId: string, act: DangerRun, ceiling: number | null) =>
  work(pool, (tx) => inBrain(tx, brainId, () => ready(tx, brainId, act, ceiling)));

/** The numbers a request keeps: what would go, and the price shown when the act is priced. */
const keptCounts = (numbers: DangerNumbers, price: number | null) =>
  JSON.stringify(price === null ? numbers : { ...numbers, price_usd: price });

/**
 * POST danger: a founder asks for an act. Refused before anything is written: an act that is not built, our own
 * Brain, a life the act does not start from, a name that is not the Brain's, a request that already waits. A
 * customer's Brain then waits for a second founder (one Geçmiş line); any other runs now.
 */
export async function askDanger(
  pool: DbPool,
  copies: FileStore | null,
  brain: DangerBrain,
  input: { action: DangerAction; typedName: string; personId: string; waits?: WaitDays | null },
): Promise<DangerDone | DangerRefusal> {
  const act = DANGER_RUNS[input.action];
  if (!act) return "not_built";
  if (brain.kind === "own") return "own";
  if (!act.from.includes(brain.life)) return "life";
  if (!sameName(input.typedName, brain.name)) return "wrong_name";
  // An act that waits needs the house's wait days, a priced act its price: refused before any copy is made.
  if (act.wait && (input.waits ?? null) === null) return "not_built";
  const shown = await readyNow(pool, brain.id, act, null);
  if (typeof shown === "string") return shown;
  if (!needsSecond(brain)) {
    const open = await work(pool, (tx) => inBrain(tx, brain.id, () => waitingOf(tx, brain.id)));
    if (open.length > 0) return "waiting";
    return runNow(pool, copies, brain, {
      action: input.action,
      act,
      askedBy: input.personId,
      confirmedBy: null,
      requestId: null,
      waits: input.waits ?? null,
      ceiling: shown.price,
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
        [brain.id, input.action, input.personId, keptCounts(numbers, shown.price)],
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
      await openCard(tx, brain.id, id, input.action, input.personId);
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
  input: { requestId: string; personId: string; waits?: WaitDays | null },
): Promise<DangerDone | DangerRefusal> {
  const row = await work(pool, (tx) =>
    inBrain(tx, brain.id, () => requestOf(tx, brain.id, input.requestId)),
  );
  if (!row) return "not_found";
  if (stateOf(row) !== "waiting") return "already_decided";
  if (row.asked_by === input.personId) return "own_request";
  const act = DANGER_RUNS[row.action];
  if (!act) return "not_built";
  if (act.wait && (input.waits ?? null) === null) return "not_built";
  // A priced act runs at most at the price the asker was shown, which the request keeps.
  const asked = act.price ? (row.counts.price_usd ?? null) : null;
  if (act.price && asked === null) return "price_changed";
  const shown = await readyNow(pool, brain.id, act, asked);
  if (typeof shown === "string") return shown;
  if (brain.kind === "own") return "own";
  if (!act.from.includes(brain.life)) return "life";
  return runNow(pool, copies, brain, {
    action: row.action,
    act,
    askedBy: row.asked_by,
    confirmedBy: input.personId,
    requestId: row.id,
    waits: input.waits ?? null,
    ceiling: asked,
  });
}

/**
 * POST delete-wait/cancel: any founder stops a Brain's wait before its erase. It goes back to archived, as it was; one
 * cancel_delete line in the log of danger acts (and so in Geçmiş). The newest erase request that started the wait is
 * marked cancelled when nobody confirmed it (the database keeps a confirmed request's end as it is: one end only).
 */
export async function cancelDeleteWait(
  pool: DbPool,
  brain: DangerBrain,
  input: { personId: string },
): Promise<DangerDone | DangerRefusal> {
  return work(pool, (tx) =>
    inBrain(tx, brain.id, async () => {
      const now = await tx.query<{ life: BrainLife }>(
        "select life from brain where id = $1 for update",
        [brain.id],
      );
      if (now[0]?.life !== "to_be_deleted") return "life" as const;
      const rows = await tx.query<RequestRow>(
        `${REQUEST_SELECT}
          where d.brain_id = $1 and d.action = 'erase' and d.snapshot_key is not null and d.cancelled_by is null
          order by d.created_at desc, d.id limit 1 for update of d`,
        [brain.id],
      );
      const row = rows[0];
      if (!row) return "not_found" as const;
      await tx.query("update brain set life = 'archived', delete_after = null where id = $1", [
        brain.id,
      ]);
      // The wait stopped: a day card that said the erase may run is seen.
      await tx.query(
        `update queue_item set state = 'dismissed', decision = 'stopped', decided_by = $2, decided_at = now()
          where brain_id = $1 and kind = 'danger_day' and state = 'open'`,
        [brain.id, input.personId],
      );
      if (row.confirmed_by === null) {
        await tx.query(
          "update danger_request set cancelled_by = $3, cancelled_at = now() where brain_id = $1 and id = $2",
          [brain.id, row.id, input.personId],
        );
      }
      await tx.query(
        `insert into danger_act (brain_id, action, done_by, counts) values ($1, 'cancel_delete', $2, '{}')`,
        [brain.id, input.personId],
      );
      const after = await requestOf(tx, brain.id, row.id);
      if (!after) throw new Error("The danger request is gone.");
      return { request: requestView(after), after: null };
    }),
  );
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
      await closeCard(tx, brain.id, row.id, "dismissed", input.personId);
      const now = await requestOf(tx, brain.id, row.id);
      if (!now) throw new Error("The danger request is gone.");
      return { request: requestView(now), after: null };
    }),
  );
}
