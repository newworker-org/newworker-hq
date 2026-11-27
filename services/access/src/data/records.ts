// Keeping a dropped file: step 1 of docs/contracts/intake.md. The record and the parser's task
// are written in one transaction, in the Brain the file was dropped on.

import type { BrainKind, BrainState } from "@hq/contracts";
import { inBrain, type Tx } from "./tx.js";

export type DropBrain = {
  id: string;
  kind: BrainKind;
  slug: string;
  name: string;
  state: BrainState;
};

/** A Brain by its slug, from the "brain" table, which is not sealed. Null when there is none. */
export async function brainBySlug(tx: Tx, slug: string): Promise<DropBrain | null> {
  const rows = await tx.query<DropBrain>(
    "select id, kind, slug, name, state from brain where slug = $1",
    [slug],
  );
  return rows[0] ?? null;
}

export type KeptFile = {
  brainId: string;
  /** The file's own name, as it arrived. It is the record's title until the reader finds one. */
  name: string;
  /** The folder path inside the dropped folder, with the folder's own name first. Null for a single file. */
  path: string | null;
  bytes: number;
  sha256: string;
  storageKey: string;
  batchId: string | null;
  /** The file's own modified time as it arrived: written to record.file_date (intake.md). */
  fileDate: Date | null;
  /**
   * The same instant's UTC day, YYYY-MM-DD (the record service reads a day), still written to meta.file_date for now: the record
   * service reads it from there until task P1c-follow moves it to the column. Then drop it.
   */
  fileDay?: string | null;
};

export type KeepResult =
  | { kept: true; recordId: string; taskId: string }
  | { kept: false; sameAs: string };

/** The title of a record with this SHA-256 in this Brain, or null. */
export async function seenBefore(tx: Tx, brainId: string, sha256: string): Promise<string | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ title: string }>(
      "select title from record where brain_id = $1 and sha256 = $2",
      [brainId, sha256],
    );
    return rows[0]?.title ?? null;
  });
}

/**
 * Writes the record (origin upload, level 3, state received) and a task for the record
 * service's worker "parser" that names it. A file with the same SHA-256 in the same Brain is
 * not written again, also when two drops meet at the same moment.
 */
export async function keepFile(tx: Tx, file: KeptFile): Promise<KeepResult> {
  return inBrain(tx, file.brainId, async () => {
    const meta: Record<string, string> = { file_name: file.name };
    if (file.fileDay) meta.file_date = file.fileDay;
    const rows = await tx.query<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, path, bytes, sha256, storage_key,
                           sensitivity, state, batch_id, meta, file_date)
       values ($1, 'file', 'upload', $2, $3, $4, $5, $6, 3, 'received', $7, $8, $9)
       on conflict (brain_id, sha256) do nothing
       returning id`,
      [
        file.brainId,
        file.name,
        file.path,
        file.bytes,
        file.sha256,
        file.storageKey,
        file.batchId,
        JSON.stringify(meta),
        file.fileDate,
      ],
    );
    const recordId = rows[0]?.id;
    if (!recordId) {
      const before = await tx.query<{ title: string }>(
        "select title from record where brain_id = $1 and sha256 = $2",
        [file.brainId, file.sha256],
      );
      return { kept: false, sameAs: before[0]?.title ?? "" };
    }
    // Ids only in a task's input (data.md, rule 8). The dedupe line makes one parser task per record.
    const tasks = await tx.query<{ id: string }>(
      `insert into task (brain_id, worker, kind, trigger, input, dedupe)
       values ($1, 'parser', 'intake', 'event', $2, $3)
       returning id`,
      [file.brainId, JSON.stringify({ record_id: recordId }), `parse:${recordId}`],
    );
    const taskId = tasks[0]?.id;
    if (!taskId) throw new Error("The parser's task was not written.");
    return { kept: true, recordId, taskId };
  });
}
