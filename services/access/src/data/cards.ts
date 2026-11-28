// Worker cards in the database (worker_card; docs/contracts/worker.md, "The card").
//
// "pnpm workers:sync" writes the files of workers/ here (syncCards). The rule, from worker.md:
// version 1 of a card is the file, and it is current. Any later version waits for a person's yes
// in the Queue before it runs. The page names no other way for a file change to become current,
// so a changed file is a new version with status "waiting" and an "approve" item in the Queue
// (call). A file the table already holds, as its current or as a waiting version, writes nothing.

import { writeAudit } from "./audit.js";
import type { Tx } from "./tx.js";

/** The lock that keeps two syncs from giving two versions the same number. */
export const CARD_LOCK = 4_242_002;

export type CardSync = {
  worker: string;
  n: number;
  did: "added" | "waiting" | "same" | "waiting_already";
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
    const waiting = rows.find((r) => r.status === "waiting" && r.same);
    if (waiting) {
      done.push({ worker, n: waiting.n, did: "waiting_already" });
      continue;
    }
    const n = Math.max(...rows.map((r) => r.n)) + 1;
    await tx.query(
      `insert into worker_card (worker, n, card, status) values ($1, $2, $3::jsonb, 'waiting')`,
      [worker, n, json],
    );
    await tx.query(
      `insert into queue_item (kind, title, payload, worker)
       values ('approve', $1, $2::jsonb, $3)`,
      [
        `Version ${n} of the card of ${worker} waits for a yes`.slice(0, 200),
        JSON.stringify({ worker, n, from: "file" }),
        worker,
      ],
    );
    await writeAudit(tx, null, "card.add", `worker_card:${worker}/${n}`, { status: "waiting" });
    done.push({ worker, n, did: "waiting" });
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
