// The running totals of a Brain's files per folder (Dosyalar, contract line D-F11, migration 0089; data.md "Running
// totals of files"). The explorer and its start page never count files on load: whoever changes a file adds the
// change to the rows of its folder and of every folder above it, in the same piece of work, as its last statement.
//
// Two small helpers, for every writer:
//   - addFileTotals(tx, brainId, path, deltas): the low one. One `insert ... on conflict (brain_id, path) do update`
//     that adds the deltas to the row of `path` and of every folder above it, '' included.
//   - changeFileTotals(tx, brainId, before, after): the file's stance before and after a change (fileStance), turned
//     into deltas: out of the old folders, into the new, from one level to another, a fault found or cleared.
//     trackFile(tx, brainId, recordId, work) takes the stance round a piece of work.
// Moves (S4) and `POST files/read` (S7) do not exist yet: they call these two helpers, as the writers below do.
//
// The level a file stands at follows the rules of api.md "FileLine.read_level" (FILE_LEVEL_SQL); a fault is a mark of
// FILE_FAULTS (`failed`, `needs_ocr`, or a page range that ended failed: `partial`). The rebuild (rebuildFileTotals)
// works every row out again from the records, their passages, their parts and their Reader tasks.
// SQL takes parameters only; the fragments below are fixed text.

import { FILE_FAULTS } from "@hq/contracts";
import { inBrain, type Tx } from "./tx.js";

/** The four reading levels of a file, as the columns of `file_total`. */
export const FILE_LEVELS = ["listed", "searchable", "reading", "read"] as const;
export type FileLevelName = (typeof FILE_LEVELS)[number];

/** The origins whose records are files the tree shows (data.md "Running totals of files"). */
const FILE_ORIGINS_SQL = "('upload', 'import', 'share_link')";

/** The states that leave a file with no passage "listed". The python twin is `LISTED_STATES` in file_totals.py. */
const LISTED_STATES_SQL = "('received', 'needs_ocr', 'failed', 'skipped')";

/**
 * api.md "FileLine.read_level", for a record `r` (D-F8): `listed` the file has no passage (state received, needs_ocr,
 * failed or skipped), `reading` a Reader task for it has not ended, `read` its state is read, `searchable` any other.
 * `reading` is the SQL that says whether a Reader task is open for `r` (READER_OPEN_SQL, or a join in a bulk read).
 */
export function fileLevelSql(r: string, reading: string): string {
  return `case
    when not exists (select 1 from passage p where p.brain_id = ${r}.brain_id and p.record_id = ${r}.id)
         and ${r}.state in ${LISTED_STATES_SQL} then 'listed'
    when ${reading} then 'reading'
    when ${r}.state = 'read' then 'read'
    else 'searchable' end`;
}

/** A Reader task of record `r` that has not ended (queued, running, waiting, or waiting for a person). */
export function readerOpenSql(r: string): string {
  return `exists (select 1 from task t where t.brain_id = ${r}.brain_id and t.worker = 'reader'
                    and t.input ->> 'record_id' = ${r}.id::text and t.state not in ('done', 'failed', 'stopped'))`;
}

/** The marks of FILE_FAULTS for record `r`, as one boolean: the file is a fault (Sorun). */
export function fileFaultSql(r: string): string {
  const states = FILE_FAULTS.filter((f) => f !== "partial")
    .map((f) => `'${f}'`)
    .join(", ");
  return `(${r}.state in (${states}) or exists (select 1 from record_part rp
              where rp.brain_id = ${r}.brain_id and rp.record_id = ${r}.id and rp.state = 'failed'))`;
}

/** The folder a file is counted in: its path, or '' when it has none (or one the table's check would refuse). */
export function fileFolderSql(r: string): string {
  return `case when ${r}.path is null or char_length(${r}.path) > 1000 or ${r}.path ~ '(^/|/$|//)'
                     or ${r}.path ~ '[\\x01-\\x1f\\x7f]' then '' else ${r}.path end`;
}

/** A file counts when it is one of the origins the tree shows and is not removed. */
export function fileCountsSql(r: string): string {
  return `${r}.removed_at is null and ${r}.origin in ${FILE_ORIGINS_SQL}`;
}

/** What a file adds to the totals: its folder, its bytes, its level and whether it is a fault. */
export type FileStance = { path: string; bytes: number; level: FileLevelName; fault: boolean };

/** The changes to the row of a folder and the rows above it. Each is added; the levels may go down. */
export type FileDeltas = {
  files?: number;
  bytes?: number;
  listed?: number;
  searchable?: number;
  reading?: number;
  read?: number;
  faults?: number;
};

/** The folder path and every folder above it, `''` last: "A/B" gives ["A/B", "A", ""]. */
export function folderChain(path: string): string[] {
  if (path === "") return [""];
  const parts = path.split("/");
  const chain: string[] = [];
  for (let i = parts.length; i >= 1; i -= 1) chain.push(parts.slice(0, i).join("/"));
  chain.push("");
  return chain;
}

/**
 * The stance of one record of this Brain, read now: null when it is not a counted file (removed, or not one of the
 * origins). Inside the piece of work that changes it.
 */
export async function fileStance(
  tx: Tx,
  brainId: string,
  recordId: string,
): Promise<FileStance | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{
      path: string;
      bytes: string;
      level: FileLevelName;
      fault: boolean;
    }>(
      `select ${fileFolderSql("r")} as path, coalesce(r.bytes, 0)::text as bytes,
              ${fileLevelSql("r", readerOpenSql("r"))} as level, ${fileFaultSql("r")} as fault
         from record r where r.brain_id = $1 and r.id = $2 and ${fileCountsSql("r")}`,
      [brainId, recordId],
    );
    const r = rows[0];
    return r ? { path: r.path, bytes: Number(r.bytes), level: r.level, fault: r.fault } : null;
  });
}

/**
 * Adds `deltas` to the row of `path` and of every folder above it, `''` included: one `insert ... on conflict do
 * update`. Call it as the last statement of the piece of work that changed the file, so the row lock is held to the
 * commit only. A file's own change keeps the totals' checks (the levels add up to `files`) if the deltas do.
 */
export async function addFileTotals(
  tx: Tx,
  brainId: string,
  path: string,
  deltas: FileDeltas,
): Promise<void> {
  const d = {
    files: deltas.files ?? 0,
    bytes: deltas.bytes ?? 0,
    listed: deltas.listed ?? 0,
    searchable: deltas.searchable ?? 0,
    reading: deltas.reading ?? 0,
    read: deltas.read ?? 0,
    faults: deltas.faults ?? 0,
  };
  if (Object.values(d).every((n) => n === 0)) return;
  await inBrain(tx, brainId, async () => {
    // The proposed row of the insert must be legal before the conflict is looked at (the table's checks): a row that
    // does not exist yet can only grow, so only a change that adds a file makes one; any other makes a row of zeros.
    // greatest(0, ...) keeps a drifted row from refusing the work.
    await tx.query(
      `insert into file_total (brain_id, path, files, bytes, listed, searchable, reading, read, faults)
       select $1, p, greatest($3::int, 0), case when $3::int > 0 then greatest($4::bigint, 0) else 0 end,
              case when $3::int > 0 then greatest($5::int, 0) else 0 end,
              case when $3::int > 0 then greatest($6::int, 0) else 0 end,
              case when $3::int > 0 then greatest($7::int, 0) else 0 end,
              case when $3::int > 0 then greatest($8::int, 0) else 0 end,
              case when $3::int > 0 then least(greatest($9::int, 0), $3::int) else 0 end
         from unnest($2::text[]) as p
       on conflict (brain_id, path) do update
          set files = greatest(file_total.files + $3::int, 0),
              bytes = greatest(file_total.bytes + $4::bigint, 0),
              listed = greatest(file_total.listed + $5::int, 0),
              searchable = greatest(file_total.searchable + $6::int, 0),
              reading = greatest(file_total.reading + $7::int, 0),
              read = greatest(file_total.read + $8::int, 0),
              faults = least(greatest(file_total.faults + $9::int, 0), greatest(file_total.files + $3::int, 0)),
              updated_at = now()`,
      [
        brainId,
        folderChain(path),
        d.files,
        d.bytes,
        d.listed,
        d.searchable,
        d.reading,
        d.read,
        d.faults,
      ],
    );
  });
}

function stanceDeltas(s: FileStance, sign: 1 | -1): FileDeltas {
  return {
    files: sign,
    bytes: sign * s.bytes,
    [s.level]: sign,
    faults: s.fault ? sign : 0,
  };
}

function sum(a: FileDeltas, b: FileDeltas): FileDeltas {
  const out: FileDeltas = {};
  for (const k of ["files", "bytes", "listed", "searchable", "reading", "read", "faults"] as const)
    out[k] = (a[k] ?? 0) + (b[k] ?? 0);
  return out;
}

/**
 * A file's change as totals: `before` out of its old folders, `after` into its new ones. Either may be null (kept:
 * no before; removed: no after). A folder both stances share gets the difference only, so the row that holds the file
 * before and after is written once. Last statement of the piece of work that changed the file.
 */
export async function changeFileTotals(
  tx: Tx,
  brainId: string,
  before: FileStance | null,
  after: FileStance | null,
): Promise<void> {
  if (!before && !after) return;
  if (before && after && before.path === after.path) {
    await addFileTotals(
      tx,
      brainId,
      before.path,
      sum(stanceDeltas(before, -1), stanceDeltas(after, 1)),
    );
    return;
  }
  if (before) await addFileTotals(tx, brainId, before.path, stanceDeltas(before, -1));
  if (after) await addFileTotals(tx, brainId, after.path, stanceDeltas(after, 1));
}

/** Runs `work` (the change to one file), then adds what changed in the file's stance to the totals. */
export async function trackFile<T>(
  tx: Tx,
  brainId: string,
  recordId: string,
  work: () => Promise<T>,
): Promise<T> {
  const before = await fileStance(tx, brainId, recordId);
  const result = await work();
  await changeFileTotals(tx, brainId, before, await fileStance(tx, brainId, recordId));
  return result;
}

/** The stance of several records, by id (a bulk change: a job ended, a set applied). */
export async function fileStances(
  tx: Tx,
  brainId: string,
  recordIds: string[],
): Promise<Map<string, FileStance | null>> {
  const out = new Map<string, FileStance | null>();
  for (const id of recordIds) out.set(id, await fileStance(tx, brainId, id));
  return out;
}

/** Like trackFile for a list of records. */
export async function trackFiles<T>(
  tx: Tx,
  brainId: string,
  recordIds: string[],
  work: () => Promise<T>,
): Promise<T> {
  const ids = [...new Set(recordIds)];
  const before = await fileStances(tx, brainId, ids);
  const result = await work();
  const after = await fileStances(tx, brainId, ids);
  for (const id of ids)
    await changeFileTotals(tx, brainId, before.get(id) ?? null, after.get(id) ?? null);
  return result;
}

export type RebuildCount = { brains: number; rows: number; files: number };

/**
 * The repair (data.md "Drift and repair"): works every row of a Brain out again from its records, their passages,
 * their parts and their Reader tasks, and replaces the Brain's rows. `brainId` null: every Brain. Runs as the owner,
 * in one transaction of the caller, with `hq.all_brains` on (the command sets it). A folder whose files all left has no
 * row after a rebuild; the kept rows of such a folder are all zeros, which the tree leaves out.
 */
export async function rebuildFileTotals(tx: Tx, brainId: string | null): Promise<RebuildCount> {
  await tx.query("delete from file_total where $1::uuid is null or brain_id = $1::uuid", [brainId]);
  const rows = await tx.query<{ brains: string; rows: string; files: string }>(
    `with open as (
       select distinct t.brain_id, t.input ->> 'record_id' as record_id
         from task t
        where t.worker = 'reader' and t.brain_id is not null and t.state not in ('done', 'failed', 'stopped')
          and ($1::uuid is null or t.brain_id = $1::uuid)),
     files as (
       select r.brain_id, ${fileFolderSql("r")} as folder, coalesce(r.bytes, 0) as bytes,
              ${fileLevelSql("r", "exists (select 1 from open o where o.brain_id = r.brain_id and o.record_id = r.id::text)")} as level,
              ${fileFaultSql("r")} as fault
         from record r
        where ${fileCountsSql("r")} and ($1::uuid is null or r.brain_id = $1::uuid)),
     chain as (
       select f.brain_id, f.bytes, f.level, f.fault, c.path
         from files f
         cross join lateral (
           select '' as path
           union all
           select array_to_string((string_to_array(f.folder, '/'))[1:i], '/')
             from generate_series(1, case when f.folder = '' then 0 else cardinality(string_to_array(f.folder, '/')) end) as i
         ) c),
     made as (
       insert into file_total (brain_id, path, files, bytes, listed, searchable, reading, read, faults)
       select brain_id, path, count(*), sum(bytes),
              count(*) filter (where level = 'listed'), count(*) filter (where level = 'searchable'),
              count(*) filter (where level = 'reading'), count(*) filter (where level = 'read'),
              count(*) filter (where fault)
         from chain group by brain_id, path
       returning brain_id, path, files)
     select (select count(distinct brain_id) from made)::text as brains, (select count(*) from made)::text as rows,
            (select coalesce(sum(files), 0) from made where path = '')::text as files`,
    [brainId],
  );
  const r = rows[0];
  return {
    brains: Number(r?.brains ?? 0),
    rows: Number(r?.rows ?? 0),
    files: Number(r?.files ?? 0),
  };
}
