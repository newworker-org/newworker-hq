// Drops and uploads (docs/contracts/api.md, "Drops and uploads"; tables batch, upload, upload_part).
// Every function is one piece of work in one Brain (inBrain). None holds a transaction open while
// bytes stream: the route reads the upload in one piece of work, streams, then writes the part
// row in another.

import type { RecordState, ReportView, UploadState, UploadView } from "@hq/contracts";
import {
  BATCH_THINGS_CAP,
  UPLOAD_PART_BYTES,
  UPLOAD_RATE_DAYS,
  UPLOAD_RATE_MIN_PAGES,
} from "@hq/contracts";
import type { AskerView } from "./answer.js";
import { askedAsOf } from "./ask.js";
import { replacesOk, startReplaceOrKeep } from "./file-actions.js";
import { changeFileTotals, fileStance } from "./file-totals.js";
import { dropCounts, unreadableOf, writeUploadJob } from "./jobs.js";
import { inBrain, type Tx } from "./tx.js";

export type BatchRow = {
  id: string;
  hint: string | null;
  files: number | null;
  bytes: number | null;
  pages: number | null;
  made_at: string;
};

type RawBatch = Omit<BatchRow, "files" | "bytes" | "pages"> & {
  files: number | null;
  bytes: string | null;
  pages: number | null;
};

const BATCH_COLUMNS = `id, hint, files, bytes::text as bytes, pages, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as made_at`;

const batchOf = (r: RawBatch): BatchRow => ({
  ...r,
  bytes: r.bytes === null ? null : Number(r.bytes),
});

/**
 * Makes the drop's row. `created` is false when it exists in this Brain. Null when the id belongs to
 * another Brain (the seal hides that row from this one, so "on conflict do nothing" skips it and
 * the read finds nothing).
 */
export async function makeBatch(
  tx: Tx,
  brainId: string,
  batch: {
    id: string;
    hint?: string | undefined;
    files?: number | undefined;
    bytes?: number | undefined;
    pages?: number | undefined;
  },
  madeBy: string | null,
): Promise<{ batch: BatchRow; created: boolean } | null> {
  return inBrain(tx, brainId, async () => {
    const made = await tx.query<{ id: string }>(
      `insert into batch (id, brain_id, hint, files, bytes, pages, made_by)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (id) do nothing
       returning id`,
      [
        batch.id,
        brainId,
        batch.hint ?? null,
        batch.files ?? null,
        batch.bytes ?? null,
        batch.pages ?? null,
        madeBy,
      ],
    );
    // 0042 (C6): a new drop is a job of its own, written in the same piece of work.
    if (made.length > 0) await writeUploadJob(tx, brainId, batch.id, madeBy);
    const rows = await tx.query<RawBatch>(
      `select ${BATCH_COLUMNS} from batch where brain_id = $1 and id = $2`,
      [brainId, batch.id],
    );
    const row = rows[0];
    return row ? { batch: batchOf(row), created: made.length > 0 } : null;
  });
}

/** The drop's row only when it is in this Brain. */
export async function ensureBatch(
  tx: Tx,
  brainId: string,
  batchId: string,
  madeBy: string | null,
): Promise<boolean> {
  return (await makeBatch(tx, brainId, { id: batchId }, madeBy)) !== null;
}

export async function listBatches(
  tx: Tx,
  brainId: string,
  before: Date | null,
  limit: number,
): Promise<BatchRow[]> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<RawBatch>(
      `select ${BATCH_COLUMNS} from batch
        where brain_id = $1 and ($2::timestamptz is null or made_at < $2)
        order by made_at desc, id desc limit $3`,
      [brainId, before, limit],
    );
    return rows.map(batchOf);
  });
}

export type UploadRateFacts = { files: number; pages: number; usd: number; seconds: number };

/** The kinds whose page count the reader takes from the file itself (a PDF's pages, a deck's slides). */
const PAGED_MIMES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];

/**
 * Contract line F5.1: what reading a page has cost, from the uploaded files of the last `days` days whose work has
 * ended. A file counts when it was read (`read`), is a PDF or a deck (other kinds are one page each to the reader, so
 * their cost would land on one page), has pages, ran for real (no dry run) and none of its tasks still waits or runs.
 * Its work is its parser task (`parse:<record id>`, the root) and everything under it (`root_id`): the parts, the
 * Reader, the Checker, the Linker, the Sorter. Its money is their steps' `cost_usd` (never `spent_usd`, events.md
 * rule 7); its time is their steps' working time (`ms`), not the wait in the queue, so the screen's "pages times
 * seconds over readers" holds. `record` is sealed, so each Brain with a parser task in the window is named in turn;
 * `task` and `run_step` are not. The sums are returned; the rates are worked out by the caller.
 */
export async function uploadRateFacts(tx: Tx, days: number): Promise<UploadRateFacts> {
  const brains = await tx.query<{ id: string }>(
    `select distinct brain_id::text as id from task
      where worker = 'parser' and parent_id is null and brain_id is not null
        and created_at >= now() - $1::int * interval '1 day'`,
    [days],
  );
  const sum: UploadRateFacts = { files: 0, pages: 0, usd: 0, seconds: 0 };
  for (const b of brains) {
    const rows = await inBrain(tx, b.id, () =>
      tx.query<{ files: number; pages: string; usd: string; seconds: string }>(
        `select count(*)::int as files, coalesce(sum(r.pages), 0)::text as pages,
                coalesce(sum(d.usd), 0)::text as usd, (coalesce(sum(d.ms), 0) / 1000.0)::text as seconds
           from task p
           join record r on r.brain_id = $1 and r.id::text = p.input ->> 'record_id'
           cross join lateral (
             select bool_or(t.state in ('queued', 'running', 'waiting', 'person') or t.dry_run) as open
               from task t where t.root_id = p.id) w
           cross join lateral (
             select coalesce(sum(s.cost_usd), 0) as usd, coalesce(sum(s.ms), 0) as ms
               from task t join run_step s on s.task_id = t.id where t.root_id = p.id) d
          where p.brain_id = $1 and p.worker = 'parser' and p.parent_id is null
            and p.dedupe = 'parse:' || r.id::text
            and p.created_at >= now() - $2::int * interval '1 day'
            and r.batch_id is not null and r.state = 'read' and r.pages > 0
            and r.mime = any ($3::text[])
            and not w.open`,
        [b.id, days, PAGED_MIMES],
      ),
    );
    const r = rows[0];
    if (!r || r.files === 0) continue;
    sum.files += r.files;
    sum.pages += Number(r.pages);
    sum.usd += Number(r.usd);
    sum.seconds += Number(r.seconds);
  }
  return sum;
}

type Rate = { value: number | null; measured_on: string | null; source: string | null };
const NO_RATE: Rate = { value: null, measured_on: null, source: null };

/**
 * Contract line F5.1, pure: the two rates from the sums. Each stays null (every field) until the files measured hold
 * UPLOAD_RATE_MIN_PAGES pages, so no rate is ever a guess. Dollars are kept to the millionth, seconds to the hundredth.
 * `money` false (a role that sees no money) leaves the dollars out.
 */
export function uploadRates(f: UploadRateFacts, now: Date, money: boolean) {
  const enough = f.pages >= UPLOAD_RATE_MIN_PAGES;
  const measured_on = now.toISOString().slice(0, 10);
  const source = `${f.files} PDF and deck files, ${f.pages} pages, uploaded in the last ${UPLOAD_RATE_DAYS} days`;
  const rate = (value: number): Rate => (enough ? { value, measured_on, source } : NO_RATE);
  return {
    seconds_per_page: rate(Math.round((f.seconds / Math.max(f.pages, 1)) * 100) / 100),
    usd_per_page: money ? rate(Math.round((f.usd / Math.max(f.pages, 1)) * 1e6) / 1e6) : NO_RATE,
    files: f.files,
    pages: f.pages,
  };
}

export type RecentBatchRow = BatchRow & {
  brain: { slug: string; name: string };
  facts_added: number;
  unreadable: number;
};

/**
 * Contract line F5.2: the newest drops across the Brains that can take files (life `active` or `paused`), each with
 * its Brain and the two counts its row shows. `batch` is sealed, so each Brain is named in turn (one keyed read of
 * `batch_brain` per Brain, as the Brains list reads its cards), and the newest `limit` of all of them are kept: newest
 * first by `made_at`, then id. Then each kept drop's counts are read in its Brain, as its upload job reads them
 * (`facts_added` is `facts:live`, `unreadable` the job's Okunamayan, duplicates moved out).
 */
export async function recentBatches(tx: Tx, limit: number): Promise<RecentBatchRow[]> {
  const brains = await tx.query<{ id: string; slug: string; name: string }>(
    "select id::text, slug, name from brain where life in ('active', 'paused')",
  );
  const all: (BatchRow & { brainId: string; brain: { slug: string; name: string } })[] = [];
  for (const b of brains) {
    const rows = await inBrain(tx, b.id, () =>
      tx.query<RawBatch>(
        `select ${BATCH_COLUMNS} from batch where brain_id = $1 order by made_at desc, id desc limit $2`,
        [b.id, limit],
      ),
    );
    for (const r of rows) {
      all.push({ ...batchOf(r), brainId: b.id, brain: { slug: b.slug, name: b.name } });
    }
  }
  // made_at is a fixed-width UTC moment, so its text sorts as its time; a uuid's text sorts as the uuid.
  all.sort((x, y) =>
    x.made_at === y.made_at ? (x.id < y.id ? 1 : -1) : x.made_at < y.made_at ? 1 : -1,
  );
  const kept: RecentBatchRow[] = [];
  for (const { brainId, ...row } of all.slice(0, limit)) {
    const counts = await dropCounts(tx, brainId, row.id, true);
    kept.push({ ...row, facts_added: counts["facts:live"] ?? 0, unreadable: unreadableOf(counts) });
  }
  return kept;
}

/** `settled`: nothing of the drop is still on its way (api.md, GET batches/:id). */
export function settledOf(counts: Record<string, number>): boolean {
  return ["upload:sending", "file:received", "file:parsed", "file:sorted"].every(
    (key) => (counts[key] ?? 0) === 0,
  );
}

/**
 * The drop, its counts and its newest summary. A report is read only when its level is at most the asker's
 * (api.md): above it the summary is null and the counts stay. `view` null is the asker of v1 (level 4, every
 * area) until wave 5, as the sheets read it.
 */
export async function readBatch(
  tx: Tx,
  brainId: string,
  batchId: string,
  view: AskerView | null = null,
): Promise<{
  batch: BatchRow;
  counts: Record<string, number>;
  summary: (Omit<ReportView, "written_at"> & { written_at: string }) | null;
} | null> {
  return inBrain(tx, brainId, async () => {
    const found = await tx.query<RawBatch>(
      `select ${BATCH_COLUMNS} from batch where brain_id = $1 and id = $2`,
      [brainId, batchId],
    );
    const batch = found[0];
    if (!batch) return null;
    // A file the record service ended `skipped`, reason `duplicate`, has content the Brain already had (a hash
    // it checked itself): a repeat, counted under Tekrar (`upload:seen`) and never as unread (SW3 review 2,
    // finding 7). The tally counts it as `file:skipped`, so it moves from there. Read in the same statement as
    // the counts, under a key no tally row has (`#duplicate`).
    const rows = await tx.query<{ key: string; n: string }>(
      `select key, n::text as n from tally_sum where brain_id = $1 and batch_id = $2
       union all
       select '#duplicate', count(*)::text from record
        where brain_id = $1 and batch_id = $2 and state = 'skipped' and meta ->> 'reason' = 'duplicate'`,
      [brainId, batchId],
    );
    const counts: Record<string, number> = {};
    let copies = 0;
    for (const r of rows) {
      if (r.key === "#duplicate") copies = Number(r.n);
      else counts[r.key] = Number(r.n);
    }
    const moved = Math.min(copies, counts["file:skipped"] ?? 0);
    if (moved > 0) {
      counts["file:skipped"] = (counts["file:skipped"] ?? 0) - moved;
      if (counts["file:skipped"] === 0) delete counts["file:skipped"];
      counts["upload:seen"] = (counts["upload:seen"] ?? 0) + moved;
    }
    const reports = await tx.query<
      Omit<ReportView, "written_at"> & { written_at: string; sensitivity: number }
    >(
      `select id, scope, scope_key, edition, room, frozen, written_by, body, sensitivity,
              to_char(written_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as written_at
         from report
        where brain_id = $1 and scope = 'batch' and scope_key = $2 and not room
        order by edition desc limit 1`,
      [brainId, batchId],
    );
    const report = reports[0];
    let summary: (Omit<ReportView, "written_at"> & { written_at: string }) | null = null;
    if (report) {
      const { sensitivity, ...shown } = report;
      const asked = view ?? (await askedAsOf(tx, brainId));
      if (sensitivity <= asked.level) summary = shown;
    }
    return { batch: batchOf(batch), counts, summary };
  });
}

/**
 * Which of these hashes the Brain already has, with the record. Only a hash the server or the record service
 * computed counts: a parts upload's claim (`meta.sha256_claim`) is the browser's word and never makes another
 * file be skipped, or a false claim would drop a real file (SW3 review 2, finding 7). A second true copy sent
 * before the first was read is kept; the record service ends it `skipped`, reason `duplicate`, and the review
 * counts that under Tekrar (`readBatch`, `dropLines`).
 */
export async function seenHashes(
  tx: Tx,
  brainId: string,
  hashes: string[],
): Promise<{ sha256: string; record_id: string }[]> {
  return inBrain(tx, brainId, () =>
    tx.query<{ sha256: string; record_id: string }>(
      "select sha256, id as record_id from record where brain_id = $1 and sha256 = any($2::text[])",
      [brainId, hashes],
    ),
  );
}

type UploadRow = {
  id: string;
  batch_id: string;
  name: string;
  path: string;
  bytes: string;
  last_modified: Date | null;
  sha256: string | null;
  doc_kind: "transcript" | null;
  how: "one_call" | "parts";
  storage_key: string | null;
  r2_upload_id: string | null;
  part_bytes: number | null;
  parts: number | null;
  state: UploadState;
  reason: string | null;
  record_id: string | null;
  made_by: string | null;
  replaces: string | null;
};

export type Upload = Omit<UploadRow, "bytes"> & { bytes: number };

const UPLOAD_COLUMNS = `id, batch_id, name, path, bytes::text as bytes, last_modified, sha256, doc_kind, how,
  storage_key, r2_upload_id, part_bytes, parts, state, reason, record_id, made_by, replaces`;

const uploadOf = (r: UploadRow): Upload => ({ ...r, bytes: Number(r.bytes) });

export function viewOf(u: Upload, done: number[]): UploadView {
  return {
    id: u.id,
    batch_id: u.batch_id,
    name: u.name,
    bytes: u.bytes,
    state: u.state,
    reason: (u.reason as UploadView["reason"]) ?? null,
    part_bytes: u.part_bytes,
    parts: u.parts,
    done,
    record_id: u.record_id,
  };
}

/** The upload and the part numbers kept. Null when this Brain has no such upload. */
export async function readUpload(
  tx: Tx,
  brainId: string,
  uploadId: string,
): Promise<{ upload: Upload; parts: { n: number; bytes: number; etag: string }[] } | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<UploadRow>(
      `select ${UPLOAD_COLUMNS} from upload where brain_id = $1 and id = $2`,
      [brainId, uploadId],
    );
    const row = rows[0];
    if (!row) return null;
    const parts = await tx.query<{ n: number; bytes: number; etag: string }>(
      "select n, bytes, etag from upload_part where brain_id = $1 and upload_id = $2 order by n",
      [brainId, uploadId],
    );
    return { upload: uploadOf(row), parts };
  });
}

type StartedFields = {
  batchId: string;
  name: string;
  path: string;
  bytes: number;
  lastModified: Date | null;
  sha256: string | null;
  docKind: "transcript" | null;
  madeBy: string | null;
  /** B10C: this file is a new version of that record (a parts upload keeps it to its finish). */
  replaces?: string | null;
};

/** The id of a record of this Brain that has this hash as the server computed it, or null. */
export async function recordWithHash(
  tx: Tx,
  brainId: string,
  sha256: string,
): Promise<string | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string }>(
      "select id from record where brain_id = $1 and sha256 = $2",
      [brainId, sha256],
    );
    return rows[0]?.id ?? null;
  });
}

/** An upload row that ends at once: `seen` (with its record) or `refused` (with its reason). */
export async function endedUpload(
  tx: Tx,
  brainId: string,
  f: StartedFields & { how: "one_call" | "parts" },
  end: { state: "seen"; recordId: string } | { state: "refused"; reason: string },
): Promise<string> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string }>(
      `insert into upload (brain_id, batch_id, name, path, bytes, last_modified, sha256, doc_kind, how,
                           state, reason, record_id, made_by, ended_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, now())
       returning id`,
      [
        brainId,
        f.batchId,
        f.name,
        f.path,
        f.bytes,
        f.lastModified,
        f.sha256,
        f.docKind,
        f.how,
        end.state,
        end.state === "refused" ? end.reason : null,
        end.state === "seen" ? end.recordId : null,
        f.madeBy,
      ],
    );
    return rows[0]?.id ?? "";
  });
}

/** The row of a parts upload that is sending. The R2 upload exists already. */
export async function startedUpload(
  tx: Tx,
  brainId: string,
  id: string,
  f: StartedFields,
  where: { storageKey: string; r2UploadId: string },
): Promise<Upload> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<UploadRow>(
      `insert into upload (id, brain_id, batch_id, name, path, bytes, last_modified, sha256, doc_kind, how,
                           storage_key, r2_upload_id, part_bytes, parts, made_by, replaces)
       values ($1, $2, $3, $4, $5, $6::bigint, $7, $8, $9, 'parts', $10, $11, $12::int,
               greatest(1, ceil($6::bigint::numeric / $12::int)::int), $13, $14)
       returning ${UPLOAD_COLUMNS}`,
      [
        id,
        brainId,
        f.batchId,
        f.name,
        f.path,
        f.bytes,
        f.lastModified,
        f.sha256,
        f.docKind,
        where.storageKey,
        where.r2UploadId,
        UPLOAD_PART_BYTES,
        f.madeBy,
        f.replaces ?? null,
      ],
    );
    const row = rows[0];
    if (!row) throw new Error("The upload was not written.");
    return uploadOf(row);
  });
}

/** One part kept: sent again, it replaces. */
export async function keepPart(
  tx: Tx,
  brainId: string,
  uploadId: string,
  n: number,
  bytes: number,
  etag: string,
): Promise<void> {
  await inBrain(tx, brainId, async () => {
    await tx.query(
      `insert into upload_part (brain_id, upload_id, n, bytes, etag)
       values ($1, $2, $3, $4, $5)
       on conflict (upload_id, n) do update set bytes = excluded.bytes, etag = excluded.etag, at = now()`,
      [brainId, uploadId, n, bytes, etag],
    );
  });
}

/** `seen`: another file of the Brain has this hash. The upload ends with that record. */
export async function seenAtFinish(
  tx: Tx,
  brainId: string,
  uploadId: string,
  recordId: string,
): Promise<void> {
  await inBrain(tx, brainId, async () => {
    await tx.query(
      `update upload set state = 'seen', record_id = $3, ended_at = now()
        where brain_id = $1 and id = $2 and state = 'sending'`,
      [brainId, uploadId, recordId],
    );
  });
}

export type FinishedKept =
  | { kept: true; recordId: string; state: RecordState }
  | { kept: false; why: "closed" };

/**
 * The last step of a parts upload (seam with the record service, docs/contracts/intake.md): lock the
 * upload, and when it is still sending, write the record and the parser task and end the upload
 * `kept`. The record has no `sha256` (the record service checks the claim against what it computes)
 * and its file is the object under `storage_key`.
 */
export async function keepFinished(
  tx: Tx,
  brainId: string,
  uploadId: string,
  fileDate: Date | null,
): Promise<FinishedKept> {
  return inBrain(tx, brainId, async () => {
    const locked = await tx.query<UploadRow>(
      `select ${UPLOAD_COLUMNS} from upload where brain_id = $1 and id = $2 for update`,
      [brainId, uploadId],
    );
    const u = locked[0];
    if (!u || u.state !== "sending" || u.storage_key === null)
      return { kept: false, why: "closed" };
    // The hash the browser sent is kept as a claim for the record service to check, never as
    // the record's own sha256.
    const meta =
      u.sha256 !== null && /^[0-9a-f]{64}$/.test(u.sha256)
        ? { file_name: u.name, sha256_claim: u.sha256 }
        : { file_name: u.name };
    const rows = await tx.query<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, path, bytes, sha256, storage_key,
                           sensitivity, state, batch_id, meta, file_date, doc_kind, sorted_by,
                           created_by)
       values ($1, 'file', 'upload', $2, $3, $4, null, $5, 3, 'received', $6, $7, $8, $9,
               case when $9::text is null then null else 'hand' end, $10)
       returning id`,
      [
        brainId,
        u.name,
        u.path === "" ? null : u.path,
        Number(u.bytes),
        u.storage_key,
        u.batch_id,
        JSON.stringify(meta),
        fileDate,
        u.doc_kind,
        u.made_by,
      ],
    );
    const recordId = rows[0]?.id;
    if (!recordId) throw new Error("The record was not written.");
    await tx.query(
      `insert into task (brain_id, worker, kind, trigger, input, dedupe)
       values ($1, 'parser', 'intake', 'event', $2, $3)`,
      [brainId, JSON.stringify({ record_id: recordId }), `parse:${recordId}`],
    );
    await tx.query(
      "update upload set state = 'kept', record_id = $3, ended_at = now() where brain_id = $1 and id = $2",
      [brainId, uploadId, recordId],
    );
    // A new version (B10C): its set is written in this piece of work. If the old file cannot be replaced any more
    // (removed, or a set is busy on it since the upload began), the file is kept as an ordinary file.
    if (u.replaces !== null && (await replacesOk(tx, brainId, u.replaces)))
      await startReplaceOrKeep(tx, brainId, u.replaces, recordId, u.made_by);
    // Last: the file is one more in its folders (data.md "Running totals of files").
    await changeFileTotals(tx, brainId, null, await fileStance(tx, brainId, recordId));
    return { kept: true, recordId, state: "received" };
  });
}

/** A record's state, for a finish asked twice. */
export async function recordState(
  tx: Tx,
  brainId: string,
  recordId: string,
): Promise<RecordState | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ state: RecordState }>(
      "select state from record where brain_id = $1 and id = $2",
      [brainId, recordId],
    );
    return rows[0]?.state ?? null;
  });
}

/**
 * Ends an upload as aborted. True when this call ended it; false when it was not found or had already ended (it
 * stays as it is).
 */
export async function abortUpload(tx: Tx, brainId: string, uploadId: string): Promise<boolean> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string }>(
      `update upload set state = 'aborted', ended_at = now()
        where brain_id = $1 and id = $2 and state = 'sending' returning id`,
      [brainId, uploadId],
    );
    return rows.length > 0;
  });
}

/** Uploads still sending after this many days, oldest first, at most `limit`. */
export async function staleUploads(
  tx: Tx,
  brainId: string,
  days: number,
  limit: number,
): Promise<{ id: string; storage_key: string | null; r2_upload_id: string | null }[]> {
  return inBrain(tx, brainId, () =>
    tx.query(
      `select id, storage_key, r2_upload_id from upload
        where brain_id = $1 and state = 'sending' and made_at < now() - make_interval(days => $2)
        order by made_at limit $3`,
      [brainId, days, limit],
    ),
  );
}

// ---------- the lines of a drop ----------

export type FileFilter = "all" | "waiting" | "problems";

export type DropLine = {
  id: string;
  upload_id: string | null;
  name: string;
  state: RecordState;
  doc_kind: string | null;
  claims: number;
  needs_you: boolean;
  reason: string | null;
  bytes: number | null;
  pages: number | null;
  summary: string | null;
  /** Contract line F5.3: the areas of the file's live facts, most facts first, then code. */
  sections: string[];
  key: [string, string];
};

type LineRow = Omit<DropLine, "key" | "claims" | "bytes" | "pages"> & {
  claims: string;
  bytes: string | null;
  pages: number | null;
  made_key: string;
  sort_id: string;
  sections: string[] | null;
};

/** What a line shows for an upload that has no record yet (or never will). */
const STATE_OF_UPLOAD = `case u.state when 'refused' then 'skipped' when 'failed' then 'failed'
                                 when 'aborted' then 'failed' else 'received' end`;

// The areas of a file's live facts (the same set CLAIMS counts), most facts first, then code; $7 is the areas to leave out.
const SECTIONS = `coalesce((select array_agg(s.code order by s.n desc, s.code)
                              from (select c.section_code as code, count(*) as n from claim c
                                     where c.brain_id = r.brain_id and c.record_id = r.id and c.state = 'live'
                                       and c.section_code <> all($7::text[]) group by c.section_code) s), '{}')`;
const CLAIMS = `(select count(*) from claim c where c.brain_id = r.brain_id and c.record_id = r.id and c.state = 'live')`;
// A file waits for its person while its sort item is open, or while any of its facts waits.
const NEEDS_YOU = `exists (select 1 from queue_item q where q.brain_id = r.brain_id and q.record_id = r.id
                           and q.state = 'open' and q.kind in ('sort', 'clash', 'approve'))`;

/**
 * One page of a drop's lines, oldest first. A drop that has `upload` rows reads them (through
 * `upload_batch`, keyed by `(made_at, id)`), each joined to its record; a drop made before the
 * uploads were written reads its records (keyed by `(fetched_at, id)`). `after` is the key of the
 * last line of the page before. One line more than `limit` is read to know whether `next` exists.
 */
export async function dropLines(
  tx: Tx,
  brainId: string,
  batchId: string,
  filter: FileFilter,
  after: [string, string] | null,
  limit: number,
  hide: readonly string[] = [],
): Promise<{ lines: DropLine[]; more: boolean }> {
  return inBrain(tx, brainId, async () => {
    const hasUploads =
      (
        await tx.query<{ x: number }>(
          "select 1 as x from upload where brain_id = $1 and batch_id = $2 limit 1",
          [brainId, batchId],
        )
      ).length > 0;
    // A seen line is this drop's own file: it takes the earlier record's state, and nothing else
    // of it (not its id, claims or waiting), so two seen lines never share an id. It carries the
    // reason `seen`.
    // A record the record service ended as a `duplicate` is a repeat, never a problem (finding 7).
    const COPY = `(r.state = 'skipped' and r.meta ->> 'reason' = 'duplicate')`;
    const problems = `(u.state in ('refused', 'failed', 'aborted')
                      or (u.state <> 'seen' and not coalesce(${COPY}, false)
                          and (r.state in ('failed', 'skipped', 'needs_ocr') or r.meta ? 'reason')))`;
    const recordProblems = `(not ${COPY} and (r.state in ('failed', 'skipped', 'needs_ocr') or r.meta ? 'reason'))`;
    const rows = hasUploads
      ? await tx.query<LineRow>(
          `select case when u.state = 'seen' then u.id else coalesce(r.id, u.id) end as id,
                  u.id as upload_id,
                  coalesce(u.name, r.title) as name,
                  coalesce(r.state, ${STATE_OF_UPLOAD}) as state,
                  coalesce(r.doc_kind, u.doc_kind) as doc_kind,
                  case when r.id is null or u.state = 'seen' then 0 else ${CLAIMS} end as claims,
                  case when r.id is null or u.state = 'seen' then false else ${NEEDS_YOU} end as needs_you,
                  case when u.state = 'seen' then 'seen' else coalesce(u.reason, r.meta ->> 'reason') end as reason,
                  coalesce(r.bytes, u.bytes)::text as bytes, r.pages, r.summary,
                  case when r.id is null or u.state = 'seen' then '{}'::text[] else ${SECTIONS} end as sections,
                  u.made_at::text as made_key, u.id::text as sort_id
             from upload u
             left join record r on r.brain_id = u.brain_id and r.id = u.record_id
            where u.brain_id = $1 and u.batch_id = $2 and r.removed_at is null
              and ($3::timestamptz is null or (u.made_at, u.id) > ($3::timestamptz, $4::uuid))
              and (case $5 when 'problems' then ${problems}
                           when 'waiting' then (r.id is not null and u.state <> 'seen' and ${NEEDS_YOU})
                           else true end)
            order by u.made_at, u.id
            limit $6`,
          [brainId, batchId, after?.[0] ?? null, after?.[1] ?? null, filter, limit + 1, [...hide]],
        )
      : await tx.query<LineRow>(
          `select r.id, null::uuid as upload_id, r.title as name, r.state, r.doc_kind,
                  ${CLAIMS} as claims, ${NEEDS_YOU} as needs_you,
                  r.meta ->> 'reason' as reason, r.bytes::text as bytes, r.pages, r.summary,
                  ${SECTIONS} as sections,
                  r.fetched_at::text as made_key, r.id::text as sort_id
             from record r
            where r.brain_id = $1 and r.batch_id = $2 and r.removed_at is null
              and not exists (select 1 from change_set s where s.brain_id = r.brain_id and s.instruction_record_id = r.id)
              and ($3::timestamptz is null or (r.fetched_at, r.id) > ($3::timestamptz, $4::uuid))
              and (case $5 when 'problems' then ${recordProblems}
                           when 'waiting' then ${NEEDS_YOU}
                           else true end)
            order by r.fetched_at, r.id
            limit $6`,
          [brainId, batchId, after?.[0] ?? null, after?.[1] ?? null, filter, limit + 1, [...hide]],
        );
    const page = rows.slice(0, limit).map(
      (r): DropLine => ({
        id: r.id,
        upload_id: r.upload_id,
        name: r.name,
        state: r.state,
        doc_kind: r.doc_kind,
        claims: Number(r.claims),
        needs_you: r.needs_you,
        reason: r.reason,
        bytes: r.bytes === null ? null : Number(r.bytes),
        pages: r.pages,
        summary: r.summary,
        sections: r.sections ?? [],
        key: [r.made_key, r.sort_id],
      }),
    );
    return { lines: page, more: rows.length > limit };
  });
}

// ---------- counts kept as work lands (data.md, "Counts kept as work lands") ----------

/** More than this many unfolded delta rows in a Brain make the loop fold them. */
export const TALLY_BACKLOG = 1000;

/** True when the Brain has more than TALLY_BACKLOG delta rows (read to the limit, never counted whole). */
export async function tallyBacklog(tx: Tx, brainId: string): Promise<boolean> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ n: string }>(
      "select count(*)::text as n from (select 1 from tally_delta where brain_id = $1 limit $2) d",
      [brainId, TALLY_BACKLOG + 1],
    );
    return Number(rows[0]?.n ?? 0) > TALLY_BACKLOG;
  });
}

/**
 * Folds the Brain's deltas into its counts. The form with no argument only: it folds the Brain
 * that `hq.brain` names, and answers 0 when another fold of that Brain holds the lock.
 */
export async function tallyCompact(tx: Tx, brainId: string): Promise<number> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ folded: string }>("select tally_compact()::text as folded");
    return Number(rows[0]?.folded ?? 0);
  });
}

// ---------- Haritada gör: the things a drop touched (api.md, GET batches/:id/things; contract line F5.4) ----------

export type BatchThing = { id: string; section_code: string; facts: string[] };

/**
 * The live facts written from a drop's files, grouped under the things they are about, for the Map to light. The
 * drop's records are found as `dropLines` finds them: through `upload_batch` (the uploads' records) and through
 * `record_batch` (a drop made before F1), both by index. Then the claims by `claim_record`. A link is listed under
 * both its things. A merge never moves a claim, so a fact of a merged thing is listed under the thing it went into
 * (the root, through any chain, as the Map counts it); a fact whose two ends meet in one root is listed once.
 * Facts in the areas of `hide` are left out, as the Map leaves them out. One statement; the cap is read plus one
 * to know whether `more` is true. Things: most listed facts first, then id; facts: newest first, then id.
 */
export async function batchThings(
  tx: Tx,
  brainId: string,
  batchId: string,
  hide: readonly string[] = [],
  cap: number = BATCH_THINGS_CAP,
): Promise<{ things: BatchThing[]; more: boolean } | null> {
  return inBrain(tx, brainId, async () => {
    const found = await tx.query<{ id: string }>(
      "select id::text from batch where brain_id = $1 and id = $2",
      [brainId, batchId],
    );
    if (found.length === 0) return null;
    const rows = await tx.query<{ thing_id: string; section_code: string; claim_id: string }>(
      `with recursive recs as (
         select r.id from record r where r.brain_id = $1 and r.batch_id = $2 and r.removed_at is null
         union
         select u.record_id from upload u
          where u.brain_id = $1 and u.batch_id = $2 and u.record_id is not null
       ), cl as (
         select c.id, c.about_id, c.to_id, c.created_at from claim c
          where c.brain_id = $1 and c.state = 'live' and c.record_id in (select id from recs)
            and c.section_code <> all($3::text[])
       ), ends as (
         select id, created_at, about_id as tid from cl where about_id is not null
         union
         select id, created_at, to_id from cl where to_id is not null
       ), up (start, id, merged_into) as (
         select t.id, t.id, t.merged_into from thing t
          where t.brain_id = $1 and t.id in (select tid from ends)
         union all
         select u.start, t.id, t.merged_into from up u join thing t on t.brain_id = $1 and t.id = u.merged_into
       ), listed as (
         select distinct r.id as thing_id, e.id as claim_id, e.created_at
           from ends e
           join up s on s.start = e.tid and s.merged_into is null
           join thing r on r.id = s.id and r.brain_id = $1
          where r.section_code <> all($3::text[])
       ), ranked as (
         select thing_id, claim_id, created_at,
                count(*) over (partition by thing_id) as n
           from listed
       )
       select k.thing_id::text, t.section_code, k.claim_id::text
         from ranked k join thing t on t.id = k.thing_id and t.brain_id = $1
        order by k.n desc, k.thing_id, k.created_at desc, k.claim_id desc
        limit $4`,
      [brainId, batchId, hide, cap + 1],
    );
    const more = rows.length > cap;
    const things: BatchThing[] = [];
    for (const row of rows.slice(0, cap)) {
      const last = things[things.length - 1];
      if (last && last.id === row.thing_id) last.facts.push(row.claim_id);
      else things.push({ id: row.thing_id, section_code: row.section_code, facts: [row.claim_id] });
    }
    return { things, more };
  });
}
