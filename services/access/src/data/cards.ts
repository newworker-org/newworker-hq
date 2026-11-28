// Worker cards in the database (worker_card; docs/contracts/worker.md, "The card").
//
// "pnpm workers:sync" writes the files of workers/ here (syncCards). Version 1 of a card is the
// file, and it is current (worker.md). A changed file is the new current version, and the old
// current one is retired: by the coordinator's ruling (E0, fix round 1), the file changes only
// through a merged pull request that a second agent reviewed, and that is the yes. An edit made
// on the Agents page still waits for a person (not built). A file the table already holds as its
// current version writes nothing.
//
// Every writer of worker_card takes CARD_LOCK first, so two writers never pick the same number.
// One that did not would be refused by the primary key: safe, only noisy.

import { writeAudit } from "./audit.js";
import type { Tx } from "./tx.js";

/** The lock that keeps two syncs from giving two versions the same number. */
export const CARD_LOCK = 4_242_002;

export type CardSync = {
  worker: string;
  n: number;
  did: "added" | "changed" | "same";
  /** The version a changed file took the place of. */
  retired?: number | null;
};

/** Writes each card, all in one piece of work. "cards" were checked with readLoopCard first. */
export async function syncCards(
  tx: Tx,
  cards: { worker: string; card: unknown }[],
): Promise<CardSync[]> {
  await tx.query("select pg_advisory_xact_lock($1)", [CARD_LOCK]);
  const done: CardSync[] = [];
  for (const { worker, card } of cards) {
    const json = JSON.stringify(card);
    const rows = await tx.query<{ n: number; status: string; same: boolean }>(
      `select n, status, card = $2::jsonb as same from worker_card where worker = $1 order by n`,
      [worker, json],
    );
    if (rows.length === 0) {
      await tx.query(
        `insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')`,
        [worker, json],
      );
      await writeAudit(tx, null, "card.add", `worker_card:${worker}/1`, { status: "current" });
      done.push({ worker, n: 1, did: "added" });
      continue;
    }
    const current = rows.find((r) => r.status === "current");
    if (current?.same) {
      done.push({ worker, n: current.n, did: "same" });
      continue;
    }
    const n = Math.max(...rows.map((r) => r.n)) + 1;
    // The one current card is unique per worker (worker_card_one_current): retire the old first.
    if (current) {
      await tx.query(
        "update worker_card set status = 'retired' where worker = $1 and status = 'current'",
        [worker],
      );
    }
    await tx.query(
      `insert into worker_card (worker, n, card, status) values ($1, $2, $3::jsonb, 'current')`,
      [worker, n, json],
    );
    await writeAudit(tx, null, "card.add", `worker_card:${worker}/${n}`, {
      status: "current",
      retired: current?.n ?? null,
    });
    done.push({ worker, n, did: "changed", retired: current?.n ?? null });
  }
  return done;
}

/** The current card of a worker, with its number. Null when it has none. */
export async function currentCard(
  tx: Tx,
  worker: string,
): Promise<{ n: number; card: unknown } | null> {
  const rows = await tx.query<{ n: number; card: unknown }>(
    "select n, card from worker_card where worker = $1 and status = 'current'",
    [worker],
  );
  return rows[0] ?? null;
}
