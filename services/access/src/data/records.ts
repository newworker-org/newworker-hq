// Keeping a dropped file: step 1 of docs/contracts/intake.md. The record and the parser's task
// are written in one transaction, in the Brain the file was dropped on.

import type { BrainKind, BrainLife, BrainState } from "@hq/contracts";
import { startReplace } from "./file-actions.js";
import { changeFileTotals, fileStance } from "./file-totals.js";
import { inBrain, type Tx } from "./tx.js";

export type DropBrain = {
  id: string;
  kind: BrainKind;
  slug: string;
  name: string;
  state: BrainState;
  /** 0037: whether it works. A closed one (archived, to be deleted) takes no writes. */
  life: BrainLife;
};

/** A Brain by its slug, from the "brain" table, which is not sealed. Null when there is none. */
export async function brainBySlug(tx: Tx, slug: string): Promise<DropBrain | null> {
  const rows = await tx.query<DropBrain>(
    "select id, kind, slug, name, state, life from brain where slug = $1",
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
  /** True: read into passages only. The record service starts no Reader after it (meta.passages_only). */
  passagesOnly?: boolean;
  /** The screen said what the file is (C2: "transcript"). Written with sorted_by = 'hand'. */
  docKind?: "transcript";
  /** The signed-in person who dropped it. Null from the command line. */
  createdBy?: string | null;
  /**
   * The one-call upload's own row (api.md, "Drops and uploads"), written in this same piece of work:
   * `kept` with the record, or `seen` with the record that was there. The drop's row must exist.
   */
  upload?: { lastModified: Date | null };
  /**
   * A new version of this record (B10C): the upload row keeps it and, in this same piece of work, a `replace_file` set
   * is written. When the old file cannot be replaced (not in this Brain, removed, under a busy set) the piece of work
   * ends with `ChangeRefusal('busy')` and nothing is kept.
   */
  replaces?: string;
};

const EARLIEST = Date.UTC(1980, 0, 1);
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The file's own date, or null when it cannot be one: before 1980 (an epoch or zero time from
 * unzipping or copying) or more than a day after now (a wrong clock). A null date tells the
 * reader the file has none, so it never starts a claim in 1970 or 2100.
 */
export function trustedDate(at: Date, now: Date): Date | null {
  const t = at.getTime();
  return Number.isNaN(t) || t < EARLIEST || t > now.getTime() + DAY_MS ? null : at;
}

export type KeepResult =
  | { kept: true; recordId: string; taskId: string }
  | { kept: false; sameAs: string };

/** One upload row for a file that came in one call. */
async function oneCallRow(
  tx: Tx,
  file: KeptFile,
  state: "kept" | "seen",
  recordId: string,
  lastModified: Date | null,
  replaces: string | null = null,
): Promise<void> {
  await tx.query(
    `insert into upload (brain_id, batch_id, name, path, bytes, last_modified, sha256, doc_kind, how,
                         state, record_id, made_by, ended_at, replaces)
     values ($1, $2, $3, $4, $5, $6, $7, $8, 'one_call', $9, $10, $11, now(), $12)`,
    [
      file.brainId,
      file.batchId,
      file.name,
      file.path ?? "",
      file.bytes,
      lastModified,
      file.sha256,
      file.docKind ?? null,
      state,
      recordId,
      file.createdBy ?? null,
      replaces,
    ],
  );
}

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
    if (file.passagesOnly === true) meta.passages_only = "yes";
    const rows = await tx.query<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, path, bytes, sha256, storage_key,
                           sensitivity, state, batch_id, meta, file_date, doc_kind, sorted_by,
                           created_by)
       values ($1, 'file', 'upload', $2, $3, $4, $5, $6, 3, 'received', $7, $8, $9, $10,
               case when $10::text is null then null else 'hand' end, $11)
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
        file.docKind ?? null,
        file.createdBy ?? null,
      ],
    );
    const recordId = rows[0]?.id;
    if (!recordId) {
      const before = await tx.query<{ id: string; title: string }>(
        "select id, title from record where brain_id = $1 and sha256 = $2",
        [file.brainId, file.sha256],
      );
      const sameId = before[0]?.id ?? "";
      if (file.upload && sameId !== "") {
        await oneCallRow(tx, file, "seen", sameId, file.upload.lastModified);
      }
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
    if (file.upload)
      await oneCallRow(tx, file, "kept", recordId, file.upload.lastModified, file.replaces ?? null);
    // Last, still in this piece of work: the set of a new version (it never names the Brain again).
    if (file.replaces)
      await startReplace(tx, file.brainId, file.replaces, recordId, file.createdBy ?? null);
    // Last: the file is one more in its folders (data.md "Running totals of files").
    await changeFileTotals(tx, file.brainId, null, await fileStance(tx, file.brainId, recordId));
    return { kept: true, recordId, taskId };
  });
}

export type BatchFile = {
  id: string;
  name: string;
  state: string;
  doc_kind: string | null;
  claims: number;
  needs_you: boolean;
};

/** The files of one drop in this Brain, oldest first, with the facts written from each. */
export async function batchFiles(tx: Tx, brainId: string, batchId: string): Promise<BatchFile[]> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<Omit<BatchFile, "claims"> & { claims: string }>(
      `select r.id, r.title as name, r.state, r.doc_kind,
              (select count(*) from claim c
                where c.brain_id = r.brain_id and c.record_id = r.id
                  and c.state = 'live') as claims,
              exists (select 1 from queue_item q
                       where q.brain_id = r.brain_id and q.record_id = r.id
                         and q.kind = 'sort' and q.state = 'open') as needs_you
         from record r
        where r.brain_id = $1 and r.batch_id = $2
          and not exists (select 1 from change_set s where s.brain_id = r.brain_id and s.instruction_record_id = r.id)
        order by r.fetched_at, r.id`,
      [brainId, batchId],
    );
    return rows.map((r) => ({ ...r, claims: Number(r.claims) }));
  });
}
