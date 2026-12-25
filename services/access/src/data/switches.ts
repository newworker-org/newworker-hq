// The worker switch (data.md, worker_switch): one row a worker, paused or not, for every Brain.
// Written here and nowhere else, through POST /api/workers/:worker/pause and /resume (api.md C6).

import { writeAudit } from "./audit.js";
import { CASE_RUN } from "./customer/runs.js";
import type { Tx } from "./tx.js";

/** Sets the worker's switch and writes one audit line, worker.pause or worker.resume, without detail. */
export async function setPaused(
  tx: Tx,
  worker: string,
  paused: boolean,
  personId: string,
): Promise<{ paused: boolean }> {
  const rows = await tx.query<{ paused: boolean }>(
    `insert into worker_switch (worker, paused) values ($1, $2)
     on conflict (worker) do update set paused = excluded.paused
     returning paused`,
    [worker, paused],
  );
  await writeAudit(tx, personId, paused ? "worker.pause" : "worker.resume", `worker:${worker}`);
  return { paused: rows[0]?.paused ?? paused };
}

/** True when the worker has a card (any version), or is the line that stops every customer's runs. */
export async function workerKnown(tx: Tx, worker: string): Promise<boolean> {
  const rows = await tx.query<{ known: boolean }>(
    "select $1 = $2 or exists (select 1 from worker_card where worker = $1) as known",
    [worker, CASE_RUN],
  );
  return rows[0]?.known === true;
}
