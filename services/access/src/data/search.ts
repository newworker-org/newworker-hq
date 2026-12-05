// What the searcher (src/search/) reads and writes in the Brain: the result list of each query as a
// "lookup" record, and a placeholder record with a task for the fetcher for each address to read
// (docs/contracts/worker.md, "Search is a priced tool" and "The placeholder record for an address").
// Every function names its Brain, through inBrain, like the rest of this module.

import { keptKey } from "../search/address.js";
import { inBrain, type Tx } from "./tx.js";

export type LookupRecord = {
  /** Made before the text is stored, so the text's key can hold it. */
  id: string;
  brainId: string;
  /** The query: the record's title. */
  title: string;
  textKey: string | null;
  meta: Record<string, unknown>;
};

/** Writes the lookup record of one query: kind web, origin lookup, level 1. Returns its id. */
export async function keepLookup(tx: Tx, record: LookupRecord): Promise<string> {
  return inBrain(tx, record.brainId, async () => {
    const rows = await tx.query<{ id: string }>(
      `insert into record (id, brain_id, kind, origin, title, sensitivity, state, text_key, meta)
       values ($1, $2, 'web', 'lookup', $3, 1, $4, $5, $6::jsonb)
       returning id`,
      [
        record.id,
        record.brainId,
        record.title,
        record.textKey === null ? "received" : "parsed",
        record.textKey,
        JSON.stringify(record.meta),
      ],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error("the lookup record was not written");
    return id;
  });
}

export type FetchAddress = { url: string };
export type QueuedFetch = { url: string; recordId: string; taskId: string };

/**
 * The compared forms of every address this Brain has as a "web" record, whatever its state: pages
 * read, tried, waiting, and the lookups' own placeholders. A lookup record has no address.
 */
export async function knownAddresses(tx: Tx, brainId: string): Promise<Set<string>> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ url: string }>(
      "select url from record where brain_id = $1 and kind = 'web' and url is not null",
      [brainId],
    );
    const keys = new Set<string>();
    for (const row of rows) {
      const key = keptKey(row.url);
      if (key !== null) keys.add(key);
    }
    return keys;
  });
}

/**
 * Writes a placeholder record (web, crawl, url set, received) and a task for the worker "fetcher"
 * ({ record_id }) for each address the Brain does not have yet, in one transaction. The Brain's
 * addresses are read and the new ones written under one lock per Brain, so two batches that meet
 * never queue one address twice. The addresses come already checked and in their compared form
 * (src/search/index.ts, queueAddresses).
 */
export async function queueFetches(
  tx: Tx,
  input: {
    brainId: string;
    /** The task that found them: kept in the placeholder's meta, so the trace says where it came from. */
    foundBy: string;
    addresses: FetchAddress[];
  },
): Promise<{ queued: QueuedFetch[]; known: string[] }> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `fetch-queue:${input.brainId}`,
  ]);
  const have = await knownAddresses(tx, input.brainId);
  const queued: QueuedFetch[] = [];
  const known: string[] = [];
  await inBrain(tx, input.brainId, async () => {
    for (const { url } of input.addresses) {
      const key = keptKey(url);
      if (key === null || have.has(key)) {
        known.push(url);
        continue;
      }
      have.add(key);
      const records = await tx.query<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, url, sensitivity, state, meta)
         values ($1, 'web', 'crawl', $2, $2, 1, 'received', $3::jsonb)
         returning id`,
        [input.brainId, url, JSON.stringify({ found_by_task: input.foundBy })],
      );
      const recordId = records[0]?.id;
      if (!recordId) throw new Error("the placeholder record was not written");
      // Ids only in a task's input (data.md, rule 8). One fetcher task a record.
      const tasks = await tx.query<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, input, dedupe)
         values ($1, 'fetcher', 'intake', 'event', $2::jsonb, $3)
         returning id`,
        [input.brainId, JSON.stringify({ record_id: recordId }), `fetch:${recordId}`],
      );
      const taskId = tasks[0]?.id;
      if (!taskId) throw new Error("the fetcher's task was not written");
      queued.push({ url, recordId, taskId });
    }
  });
  return { queued, known };
}
