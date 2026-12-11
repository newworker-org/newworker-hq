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

/**
 * A query in the one form it is compared in: spaces folded, Turkish lower case ("I" is "ı", "İ" is
 * "i"). A lookup keeps it as meta.query_key, so the same query in another case is found and not
 * paid twice.
 */
export const queryKey = (q: string) => q.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");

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
        JSON.stringify({ ...record.meta, query_key: queryKey(record.title) }),
      ],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error("the lookup record was not written");
    return id;
  });
}

/** An address to fetch. `passagesOnly`: read into passages only, no Reader after it (the list reader's pages, R1.1). */
export type FetchAddress = { url: string; passagesOnly?: boolean };
export type QueuedFetch = { url: string; recordId: string; taskId: string };
/** An address the Brain has as a "web" record already, and the task that queued it (its meta.found_by_task). */
export type KnownFetch = { url: string; recordId: string; foundBy: string | null };

/**
 * NOTE: the stored address is matched through an expression (the fragment and closing slashes cut
 * off), and no index serves it: G5 adds the index on record (brain_id, url). From now on W4 stores
 * the compared form (keptKey) in url, so a follow-up can drop the expression and read
 * "url = any($2)" once the older rows are normalized.
 *
 * The "web" records of this Brain that have one of these addresses, whatever their state: pages
 * read, tried, waiting, and the lookups' own placeholders. A keyed read of only the batch's
 * addresses (url = any(...)); a stored address is matched without its fragment and its closing slashes and then
 * compared in its compared form (keptKey), so no address of the Brain is loaded. A lookup record has no address.
 */
export async function knownAddresses(
  tx: Tx,
  brainId: string,
  urls: string[],
): Promise<Map<string, { recordId: string; foundBy: string | null }>> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string; url: string; found_by: string | null }>(
      `select id::text, url, meta->>'found_by_task' as found_by from record
        where brain_id = $1 and kind = 'web'
          and (address = any($2::text[]) or rtrim(split_part(url, '#', 1), '/') = any($2::text[]))`,
      [brainId, urls],
    );
    const found = new Map<string, { recordId: string; foundBy: string | null }>();
    for (const r of rows) {
      const key = keptKey(r.url);
      if (key !== null) found.set(key, { recordId: r.id, foundBy: r.found_by });
    }
    return found;
  });
}

/**
 * Writes a placeholder record (web, crawl, url set, received) and a task for the worker "fetcher"
 * ({ record_id }) for each address the Brain does not have yet, in one transaction. The batch's
 * addresses are read and the new ones written under one lock per Brain, so two batches that meet
 * never queue one address twice. The addresses come already checked and in their compared form
 * (src/search/index.ts, queueAddresses).
 *
 * With a round's root task, each fetcher task is a child of the root (parent_id), trigger "ask"
 * and asked by the root's person, so it counts in the round's cap and its Reader after it too
 * (src/data/rounds.ts). Not "event": the index task_one_follow_up allows one "event" child for a
 * parent and a worker. Without a root the task has no parent, as before.
 */
export async function queueFetches(
  tx: Tx,
  input: {
    brainId: string;
    /** The task that found them: kept in the placeholder's meta, so the trace says where it came from. */
    foundBy: string;
    /** The round's root task, or null/left out when the addresses belong to no round. */
    rootId?: string | null;
    addresses: FetchAddress[];
  },
): Promise<{ queued: QueuedFetch[]; known: string[]; knownRecords: KnownFetch[] }> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `fetch-queue:${input.brainId}`,
  ]);
  let askedBy: string | null = null;
  if (input.rootId) {
    const roots = await tx.query<{ asked_by: string | null }>(
      "select asked_by::text from task where id = $1 and brain_id = $2 and parent_id is null",
      [input.rootId, input.brainId],
    );
    if (!roots[0]) throw new Error("the round's root task is not a task of this Brain");
    askedBy = roots[0].asked_by;
  }
  const keys = input.addresses.map((a) => keptKey(a.url));
  const have = await knownAddresses(
    tx,
    input.brainId,
    keys.filter((k): k is string => k !== null),
  );
  const queued: QueuedFetch[] = [];
  const known: string[] = [];
  const knownRecords: KnownFetch[] = [];
  await inBrain(tx, input.brainId, async () => {
    for (const [i, { url, passagesOnly }] of input.addresses.entries()) {
      const key = keys[i] ?? null;
      const there = key === null ? undefined : have.get(key);
      if (key === null || there !== undefined) {
        known.push(url);
        if (there && there.recordId !== "") {
          knownRecords.push({ url, recordId: there.recordId, foundBy: there.foundBy });
        }
        continue;
      }
      // Seen in this batch too: a second spelling of one address is the same page.
      have.set(key, { recordId: "", foundBy: input.foundBy });
      // Task R1.2 (migration 0054): the page is keyed by its address, one record per address in the Brain. The lock
      // above already keeps two batches apart; the key holds it for any writer, and a save that meets it is known.
      const records = await tx.query<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, url, address, sensitivity, state, meta)
         values ($1, 'web', 'crawl', $2, $3, $3, 1, 'received', $4::jsonb)
         on conflict (brain_id, address) where address is not null do nothing
         returning id`,
        [
          input.brainId,
          url,
          key,
          JSON.stringify({
            found_by_task: input.foundBy,
            // The record service starts no Reader after such a page (data.md, record.meta passages_only).
            ...(passagesOnly === true ? { passages_only: "yes" } : {}),
          }),
        ],
      );
      const recordId = records[0]?.id;
      if (!recordId) {
        const kept = await tx.query<{ id: string; found_by: string | null }>(
          `select id::text, meta->>'found_by_task' as found_by from record
            where brain_id = $1 and address = $2`,
          [input.brainId, key],
        );
        const k = kept[0];
        if (!k) throw new Error("the placeholder record was not written");
        known.push(url);
        knownRecords.push({ url, recordId: k.id, foundBy: k.found_by });
        continue;
      }
      // Ids only in a task's input (data.md, rule 8). One fetcher task a record.
      const tasks = input.rootId
        ? await tx.query<{ id: string }>(
            `insert into task (brain_id, worker, kind, trigger, asked_by, input, dedupe, parent_id)
             values ($1, 'fetcher', 'intake', 'ask', $4, $2::jsonb, $3, $5)
             returning id`,
            [
              input.brainId,
              JSON.stringify({ record_id: recordId }),
              `fetch:${recordId}`,
              askedBy,
              input.rootId,
            ],
          )
        : await tx.query<{ id: string }>(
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
  return { queued, known, knownRecords };
}
