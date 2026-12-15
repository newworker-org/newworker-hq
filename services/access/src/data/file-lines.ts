// The lines of the files page (Dosyalar, contract lines D-F1, D-F6, D-F8; api.md "Dosyalar").
//
// One place for the two rules of a file's line that later calls reuse (the search, a file's sheet, the read estimate):
//   - `read_level` (D-F8): listed, searchable, reading or read, worked out from the file's passages, its Reader task
//     and its state;
//   - `health` (D-F6): its marks, in the contract's order, each once.
// Both are worked out in the same statement as the line, as SQL over the alias of `record`, and never stored on the
// record. The fragments take no values, so a statement that uses them is still parameters only.
//
// `fileTree` is the tree read itself: the folder's totals from `file_total`, its subfolders from `file_total_parent`,
// and its files from `record_folder`, keyed, 50 a page. Nothing here counts rows of a Brain on load.

import {
  FILE_FAULTS,
  FILE_HEALTH_PAGES_MAX,
  FILE_READ_LEVELS,
  type FILE_TREE_SORTS,
  type FileHealth,
  type FileReadLevel,
  REASON_CODES,
} from "@hq/contracts";
import { inBrain, type Tx } from "./tx.js";

type FileTreeSort = (typeof FILE_TREE_SORTS)[number];

/** The origins of a file the tree shows (data.md, "Running totals of files"). */
export const FILE_ORIGINS = ["upload", "import", "share_link"] as const;
const ORIGINS_SQL = FILE_ORIGINS.map((o) => `'${o}'`).join(", ");

/** A Reader task that has not ended. */
const READER_OPEN = (r: string) => `exists (select 1 from task t
        where t.brain_id = ${r}.brain_id and t.worker = 'reader' and t.input ->> 'record_id' = ${r}.id::text
          and t.state in ('queued', 'running', 'waiting', 'person'))`;

const HAS_PASSAGE = (r: string) => `exists (select 1 from passage p where p.record_id = ${r}.id)`;

/**
 * D-F8 as SQL for the record `r`: `listed` (no passage), else `reading` (a Reader task not ended), else `read` (state
 * `read`), else `searchable` (any other file with passages, a held one too).
 */
export const readLevelSql = (r = "r") => `(case
    when not ${HAS_PASSAGE(r)} then 'listed'
    when ${READER_OPEN(r)} then 'reading'
    when ${r}.state = 'read' then 'read'
    else 'searchable' end)`;

/** Live facts written from the file. */
export const claimsSql = (r = "r") =>
  `(select count(*) from claim c where c.brain_id = ${r}.brain_id and c.record_id = ${r}.id and c.state = 'live')`;

/** Live links: live facts of kind `relation` written from the file. */
export const linksSql = (r = "r") =>
  `(select count(*) from claim c where c.brain_id = ${r}.brain_id and c.record_id = ${r}.id and c.state = 'live' and c.kind = 'relation')`;

const PARTIAL = (r: string) =>
  `exists (select 1 from record_part rp where rp.record_id = ${r}.id and rp.state = 'failed')`;

/** The pages of the file's failed ranges, at most FILE_HEALTH_PAGES_MAX, lowest first. */
const PARTIAL_PAGES = (r: string) => `array(select pg from (
      select generate_series(rp.page_from, rp.page_to) as pg from record_part rp
       where rp.record_id = ${r}.id and rp.state = 'failed') s order by pg limit ${FILE_HEALTH_PAGES_MAX})`;

/** D-F6 `failed`, `needs_ocr` and `partial`: a fault (Sorun, `FILE_FAULTS`). */
export const faultSql = (r = "r") => `(${r}.state in ('failed', 'needs_ocr') or ${PARTIAL(r)})`;

/** D-F6 `no_facts`: read, and no live fact. */
export const noFactsSql = (r = "r") =>
  `(${r}.state = 'read' and not exists (select 1 from claim c where c.brain_id = ${r}.brain_id and c.record_id = ${r}.id and c.state = 'live'))`;

const NO_DATE = (r: string) => `(${r}.state = 'read' and ${r}.doc_date is null)`;
const HAS_PII = (r: string) =>
  `exists (select 1 from passage p where p.record_id = ${r}.id and p.pii is not null and jsonb_array_length(p.pii) > 0)`;

/** The columns of one line, for the record `r` (every one worked out in the statement that reads the line). */
export const fileLineColumns = (
  r = "r",
) => `${r}.id::text as id, ${r}.title as name, ${r}.state, ${r}.doc_kind,
    ${claimsSql(r)}::int as claims, ${linksSql(r)}::int as links,
    exists (select 1 from queue_item q where q.brain_id = ${r}.brain_id and q.record_id = ${r}.id
             and q.state = 'open' and q.kind in ('sort', 'clash', 'approve')) as needs_you,
    ${r}.meta ->> 'reason' as reason, coalesce(${r}.path, '') as path, ${r}.mime, ${r}.bytes::text as bytes, ${r}.pages,
    ${r}.sensitivity::int as level, ${r}.sorted_by as level_by,
    ${r}.summary, to_char(${r}.fetched_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at,
    ${r}.created_by::text as created_by, (select p.name from person p where p.id = ${r}.created_by) as created_by_name,
    ${readLevelSql(r)} as read_level,
    (${r}.state = 'failed') as h_failed, (${r}.state = 'needs_ocr') as h_needs_ocr,
    ${PARTIAL_PAGES(r)} as h_partial_pages,
    ${noFactsSql(r)} as h_no_facts, ${NO_DATE(r)} as h_no_date, ${HAS_PII(r)} as h_pii`;

export type FileLineRow = {
  id: string;
  name: string;
  state: string;
  doc_kind: string | null;
  claims: number;
  links: number;
  needs_you: boolean;
  reason: string | null;
  path: string;
  mime: string | null;
  bytes: string | null;
  pages: number | null;
  level: number;
  level_by: "rule" | "model" | "hand" | null;
  summary: string | null;
  created_at: string;
  created_by: string | null;
  created_by_name: string | null;
  read_level: FileReadLevel;
  h_failed: boolean;
  h_needs_ocr: boolean;
  h_partial_pages: number[];
  h_no_facts: boolean;
  h_no_date: boolean;
  h_pii: boolean;
};

/** The marks of one line, in the contract's order, each once. */
export function healthOf(row: FileLineRow): FileHealth[] {
  const marks: FileHealth[] = [];
  if (row.h_failed) marks.push({ code: "failed" });
  if (row.h_needs_ocr) marks.push({ code: "needs_ocr" });
  if (row.h_partial_pages.length > 0) {
    marks.push({ code: "partial", pages: row.h_partial_pages.map(Number) });
  }
  if (row.h_no_facts) marks.push({ code: "no_facts" });
  if (row.h_no_date) marks.push({ code: "no_date" });
  if (row.h_pii) marks.push({ code: "pii" });
  return marks;
}

/** Whether a mark is a fault (Sorun). */
export const isFault = (m: FileHealth): boolean =>
  (FILE_FAULTS as readonly string[]).includes(m.code);

const REASONS: readonly string[] = REASON_CODES;

/** One row as a `FileLine` of the contract. */
export function fileLineOf(row: FileLineRow) {
  return {
    id: row.id,
    name: row.name,
    state: row.state,
    doc_kind: row.doc_kind,
    claims: Number(row.claims),
    needs_you: row.needs_you,
    ...(row.reason === null ? {} : { reason: REASONS.includes(row.reason) ? row.reason : "other" }),
    ...(row.bytes === null ? {} : { bytes: Number(row.bytes) }),
    ...(row.pages === null ? {} : { pages: row.pages }),
    ...(row.summary === null ? {} : { summary: row.summary }),
    level: row.level,
    level_by: row.level_by,
    path: row.path,
    mime: row.mime,
    created_at: row.created_at,
    created_by:
      row.created_by === null ? null : { id: row.created_by, name: row.created_by_name ?? "" },
    links: Number(row.links),
    health: healthOf(row),
    read_level: row.read_level,
  };
}

// ---------- the tree (D-F1) ----------

export type FolderRow = {
  path: string;
  files: number;
  bytes: string;
  listed: number;
  searchable: number;
  reading: number;
  read: number;
  faults: number;
};

/** A `folderLine` of the contract from a `file_total` row. */
export function folderLineOf(row: FolderRow) {
  return {
    path: row.path,
    name: row.path.slice(row.path.lastIndexOf("/") + 1),
    files: row.files,
    bytes: Number(row.bytes),
    levels: {
      listed: row.listed,
      searchable: row.searchable,
      reading: row.reading,
      read: row.read,
    },
    faults: row.faults,
  };
}

const FOLDER_COLUMNS =
  "path, files, bytes::text as bytes, listed, searchable, reading, read, faults";
/** Turkish order (ICU), the one the name sort and the folder names use. */
const TR = `collate "tr-TR-x-icu"`;
export const FOLDERS_MAX = 500;

/** A sort as SQL: its key for the record `r`, and the way it runs (name A to Z; the others largest or newest first). */
const SORTS: Record<FileTreeSort, { key: (r: string) => string; asc: boolean }> = {
  name: { key: (r) => `${r}.title ${TR}`, asc: true },
  bytes: { key: (r) => `coalesce(${r}.bytes, 0)`, asc: false },
  added: { key: (r) => `${r}.fetched_at`, asc: false },
  facts: { key: (r) => claimsSql(r), asc: false },
};

export type TreeAsk = {
  path: string;
  sort: FileTreeSort;
  filter: "all" | "faults" | "reading" | "no_facts";
  readLevel: FileReadLevel | null;
  by: string | null;
  /** The id of the last file of the page before: the cursor is that file's key. */
  after: string | null;
  limit: number;
  /** The asker's level (1 to 4): a file above it is not seen. Ours is 4. */
  level: number;
};

export type TreeRead = {
  folder: FolderRow | null;
  folders: FolderRow[];
  foldersMore: boolean;
  files: FileLineRow[];
  /** The id the next page starts after, or null on the last page. */
  next: string | null;
};

/** The tree read, in one piece of work. Null: the cursor names no file of this folder. */
export async function fileTree(tx: Tx, brainId: string, ask: TreeAsk): Promise<TreeRead | null> {
  if (!(FILE_READ_LEVELS as readonly string[]).includes(ask.readLevel ?? "listed")) return null;
  return inBrain(tx, brainId, async () => {
    const sort = SORTS[ask.sort];
    if (ask.after !== null) {
      const there = await tx.query(
        `select 1 from record k where k.brain_id = $1 and k.id = $2 and k.origin in (${ORIGINS_SQL})`,
        [brainId, ask.after],
      );
      if (there.length === 0) return null;
    }
    const folder = await tx.query<FolderRow>(
      `select ${FOLDER_COLUMNS} from file_total where brain_id = $1 and path = $2 and files > 0`,
      [brainId, ask.path],
    );
    let folders: FolderRow[] = [];
    let foldersMore = false;
    if (ask.after === null) {
      folders = await tx.query<FolderRow>(
        `select ${FOLDER_COLUMNS} from file_total
          where brain_id = $1 and parent = $2 and files > 0
          order by path ${TR}, path limit $3`,
        [brainId, ask.path, FOLDERS_MAX + 1],
      );
      foldersMore = folders.length > FOLDERS_MAX;
      folders = folders.slice(0, FOLDERS_MAX);
    }
    const dir = sort.asc ? "asc" : "desc";
    const cmp = sort.asc ? ">" : "<";
    const rows = await tx.query<FileLineRow>(
      `select ${fileLineColumns("r")}
         from record r
        where r.brain_id = $1 and coalesce(r.path, '') = $2 and r.removed_at is null
          and r.origin in (${ORIGINS_SQL}) and r.sensitivity <= $3
          and ($4::uuid is null or r.created_by = $4)
          and ($5::text is null or ${readLevelSql("r")} = $5)
          and (case $6 when 'faults' then ${faultSql("r")}
                       when 'reading' then ${readLevelSql("r")} = 'reading'
                       when 'no_facts' then ${noFactsSql("r")}
                       else true end)
          and ($7::uuid is null or (${sort.key("r")}, r.id) ${cmp}
               (select ${sort.key("k")}, k.id from record k where k.brain_id = $1 and k.id = $7))
        order by ${sort.key("r")} ${dir}, r.id ${dir}
        limit $8`,
      [brainId, ask.path, ask.level, ask.by, ask.readLevel, ask.filter, ask.after, ask.limit + 1],
    );
    const files = rows.slice(0, ask.limit);
    const last = files.at(-1);
    return {
      folder: folder[0] ?? null,
      folders,
      foldersMore,
      files,
      next: rows.length > ask.limit && last ? last.id : null,
    };
  });
}
