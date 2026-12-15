// A Brain's copy (plan 3, task U2.1; migration 0064). One copy is one folder in the copy store (the bucket hq-copies on
// the Worker, COPIES_DIR on a laptop), never in the store of kept files:
//   brains/<brain id>/<copy id>/<table>.jsonl.gz   the Brain's rows of one table, one JSON object a line, gzip; a big
//                                                 table goes on in <table>.2.jsonl.gz, <table>.3.jsonl.gz, ... so no
//                                                 more than one part is ever held in memory (PART_BYTES)
//   brains/<brain id>/<copy id>/cover.json         the cover sheet: Brain, time, why, the database's shape, the rows per
//                                                 table, each file with its size and SHA-256, and the kept files the
//                                                 Brain points at (their keys and fingerprints; never the files again)
// and one row in brain_copy. The reading is one moment: it runs in its own piece of work, read only, at "repeatable
// read" (COPY_MOMENT), so every table is read as it was when the first one was, whatever the worker loop writes
// meanwhile. That is the one exception to data.md's "Levels" (read committed everywhere): it writes nothing, and it
// runs as hq_app, never as a share link's account, so neither of the two reasons there applies. test/sql-forms.test.ts
// lets that one statement through in this file only. The row and the log line are written after, in a second piece of
// work at read committed. The tables are still read children first (copyOrder), which costs nothing. Columns the
// database builds itself (generated) are left out.
// A copy that fails leaves no row, and the files it wrote are removed (best effort; the
// bucket's lock may keep a written file for its 35 days, which is harmless: no row points at it).
//
// The tables whose rows the database builds by itself from others (passage_word, record_seen, tally, tally_delta)
// are left out: they come back when the rows they are built from come back. The exam's three tables (its questions,
// runs and marks) are left out too: nothing built into the Data object may read them (test/exam.test.ts), and the exam
// is our own test set, not the Brain's work. The cover says both.
//
// Every query takes the Brain as a parameter. The table names are this file's own fixed list, never a value from a
// request (test/db/copies.test.ts holds the list to the database).

import type { CopyWhy } from "@hq/contracts";
import type { DbPool, FileStore } from "../platform/types.js";
import { inBrain, type Tx, work } from "./tx.js";

/** Every table with a Brain whose rows a copy holds. */
export const COPY_TABLES = [
  "answer",
  "answer_fact",
  "ask_back_choice",
  "batch",
  "brain_rule",
  "brain_section",
  "brain_type",
  "card_edit",
  "change_set",
  "change_set_line",
  "claim",
  "claim_act",
  "claim_act_undo",
  "claim_tie",
  "clash_group",
  "conversation",
  "danger_act",
  "danger_request",
  "gold_case",
  "grade",
  "group_hint",
  "history_line",
  "invitation",
  "job_note",
  "look",
  "looked",
  "mark",
  "mark_undo",
  "measure_result",
  "member",
  "output",
  "output_claim",
  "package",
  "package_lift",
  "passage",
  "phase_event",
  "queue_item",
  "record",
  "record_part",
  "relation_kind",
  "report",
  "report_claim",
  "round_event",
  "run_step",
  "section_summary",
  "share_link",
  "task",
  "team_message",
  "thing",
  "thing_match",
  "upload",
  "upload_part",
] as const;

/** Tables with a Brain that the database builds from others: left out, and named on the cover. */
export const DERIVED_TABLES = [
  "file_total",
  "passage_word",
  "record_seen",
  "tally",
  "tally_delta",
] as const;

/**
 * Tables with a Brain that are about copies, not the Brain's own work, or a re-sort's draft and its preview (0073),
 * which a restore must not bring back as if it were still to apply: never in a copy.
 */
export const NOT_COPIED = ["brain_copy", "erased_id", "resection", "resection_move"] as const;

/**
 * Every column of a copied table that names a kept file in the store of kept files: the cover lists them all. Other
 * columns ending in "_key" name no file (test/db/copies.test.ts holds this list to the database).
 */
export const KEPT_FILE_KEYS = [
  "output.storage_key",
  "record.storage_key",
  "record.text_key",
  "record_part.text_key",
  "upload.storage_key",
] as const;
/** "_key" columns that are not kept files: a copy's own key, and labels. */
export const NOT_FILE_KEYS = [
  "card_edit.group_key",
  "danger_request.snapshot_key",
  "group_hint.label_key",
  "report.scope_key",
  "thing.type_key",
] as const;

/** The first statement of the copy's reading: one moment, and nothing written (see the head of this file). */
const COPY_MOMENT = "set transaction isolation level repeatable read, read only";

/** The cover sheet's own name inside a copy's folder. */
export const COVER = "cover.json";

/** Rows read from the database at a time, per table (a passage with its meaning is some 20 KB as text). */
const ROWS_AT_ONCE = 500;

/** A part file closes once this many bytes of lines went into it, so a big table never sits whole in memory. */
export const PART_BYTES = 16 * 1024 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The folder of one copy in the copy store. */
export function copyKey(brainId: string, copyId: string): string {
  if (!UUID.test(brainId) || !UUID.test(copyId)) {
    throw new Error("A copy's key needs a Brain id and a copy id.");
  }
  return `brains/${brainId}/${copyId}`;
}

/** A copy that could not be made. Nothing was kept, and no act that needed it started. */
export class CopyFailed extends Error {
  readonly code = "copy_failed";
  constructor(cause?: unknown) {
    super("The copy could not be made.", cause === undefined ? undefined : { cause });
    this.name = "CopyFailed";
  }
}

export type CoverFile = { name: string; rows: number; bytes: number; sha256: string };
export type Cover = {
  kind: "newworker-brain-copy";
  version: 1;
  brain_id: string;
  copy_id: string;
  made_at: string;
  why: CopyWhy;
  /** The last migration the database had: the shape the rows are in. */
  shape: string;
  counts: Record<string, number>;
  files: CoverFile[];
  /** The kept files the Brain's records point at. They stay in the store of kept files. */
  kept_files: { key: string; sha256: string | null; bytes: number | null }[];
  left_out: { derived: string[]; exam: true };
};

export type CopyMade = {
  id: string;
  key: string;
  made_at: Date;
  bytes: number;
  counts: Record<string, number>;
};

/** The SHA-256 of bytes, as 64 small hex letters. Web Crypto: the same on Node and on a Worker. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>),
  );
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

function joined(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/**
 * Packs lines into one gzip file, batch by batch, as `next` gives them (null: no more). Only the packed bytes are held,
 * never all the lines at once.
 */
export async function packLines(
  next: () => Promise<string[] | null>,
  budget = Number.POSITIVE_INFINITY,
): Promise<{ body: Uint8Array; rows: number; more: boolean }> {
  const zip = new CompressionStream("gzip");
  const writer = zip.writable.getWriter();
  const chunks: Uint8Array[] = [];
  const reading = (async () => {
    const reader = zip.readable.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      chunks.push(value);
    }
  })();
  const encoder = new TextEncoder();
  let rows = 0;
  let size = 0;
  let more = false;
  try {
    for (;;) {
      const batch = await next();
      if (batch === null) break;
      if (batch.length === 0) continue;
      const bytes = encoder.encode(`${batch.join("\n")}\n`);
      await writer.write(bytes);
      rows += batch.length;
      size += bytes.byteLength;
      if (size >= budget) {
        more = true;
        break;
      }
    }
    await writer.close();
  } catch (cause) {
    await writer.abort(cause).catch(() => undefined);
    await reading.catch(() => undefined);
    throw cause;
  }
  await reading;
  return { body: joined(chunks), rows, more };
}

/** Unpacks one packed file back into its lines (tests, and later the restore). */
export async function unpackLines(body: Uint8Array): Promise<string[]> {
  const text = await new Response(
    new Blob([body as Uint8Array<ArrayBuffer>])
      .stream()
      .pipeThrough(new DecompressionStream("gzip")),
  ).text();
  return text === "" ? [] : text.replace(/\n$/, "").split("\n");
}

const streamOf = (bytes: Uint8Array) =>
  new Blob([bytes as Uint8Array<ArrayBuffer>]).stream() as ReadableStream<Uint8Array>;

/**
 * The order the tables are read in: each table before every table it points at (children first; see the head of
 * this file). Cycles, and a table pointing at itself, are broken in the list's own order.
 */
export async function copyOrder(tx: Tx, tables: readonly string[]): Promise<string[]> {
  const edges = await tx.query<{ child: string; parent: string }>(
    `select distinct c.relname as child, p.relname as parent
       from pg_constraint k
       join pg_class c on c.oid = k.conrelid
       join pg_class p on p.oid = k.confrelid
       join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
      where k.contype = 'f' and c.relname = any($1::text[]) and p.relname = any($1::text[])
        and c.relname <> p.relname`,
    [[...tables]],
  );
  const pointedAtBy = new Map<string, Set<string>>(tables.map((t) => [t, new Set()]));
  for (const e of edges) pointedAtBy.get(e.parent)?.add(e.child);
  const order: string[] = [];
  const done = new Set<string>();
  const busy = new Set<string>();
  // A table goes in once every table pointing at it is in.
  const visit = (t: string) => {
    if (done.has(t) || busy.has(t)) return;
    busy.add(t);
    for (const child of pointedAtBy.get(t) ?? []) visit(child);
    busy.delete(t);
    done.add(t);
    order.push(t);
  };
  for (const t of tables) visit(t);
  return order;
}

/** The columns of a table that the database builds itself (generated), left out of a copy. */
async function generatedOf(tx: Tx, table: string): Promise<string[]> {
  const rows = await tx.query<{ name: string }>(
    `select a.attname as name from pg_attribute a
      where a.attrelid = to_regclass('public.' || $1) and a.attgenerated <> '' and not a.attisdropped`,
    [table],
  );
  return rows.map((r) => r.name);
}

/**
 * The rows of one table of the named Brain, through a cursor, a batch at a time, in parts of about `partBytes`:
 * `put` is called once per part, and only that part is held.
 */
async function packTable(
  tx: Tx,
  table: string,
  brainId: string,
  partBytes: number,
  put: (part: number, body: Uint8Array, rows: number) => Promise<void>,
): Promise<number> {
  if (!/^[a-z_]+$/.test(table)) throw new Error("A copy reads only its own tables.");
  const generated = await generatedOf(tx, table);
  await tx.query(
    `declare copy_rows no scroll cursor for
       select (to_jsonb(x) - $2::text[])::text as j from public.${table} x where x.brain_id = $1`,
    [brainId, generated],
  );
  let failed = false;
  try {
    let rows = 0;
    let part = 1;
    let ended = false;
    const next = async () => {
      if (ended) return null;
      const got = await tx.query<{ j: string }>(`fetch forward ${ROWS_AT_ONCE} from copy_rows`);
      if (got.length < ROWS_AT_ONCE) ended = true;
      return got.length === 0 ? null : got.map((r) => r.j);
    };
    for (;;) {
      const packed = await packLines(next, partBytes);
      // The first part is always written, empty or not; a later part only when it holds rows.
      if (part === 1 || packed.rows > 0) await put(part, packed.body, packed.rows);
      rows += packed.rows;
      if (!packed.more) return rows;
      part += 1;
    }
  } catch (cause) {
    failed = true;
    throw cause;
  } finally {
    // After a failed statement the transaction is aborted and a close would fail too, hiding the real cause.
    if (!failed) await tx.query("close copy_rows");
  }
}

/**
 * Makes one copy of a Brain into `store`, in one piece of work: reads every table of COPY_TABLES and the Brain's own
 * row, writes one packed file each and the cover sheet, then the brain_copy row and, when a person made it, a
 * `copy` line in the log of danger acts (and so in Geçmiş). Throws CopyFailed when anything fails: then no row is
 * written and the files written so far are removed.
 */
export async function makeCopy(
  pool: DbPool,
  store: FileStore,
  input: {
    brainId: string;
    why: CopyWhy;
    personId: string | null;
    copyId?: string;
    /** Tests only: a smaller part, to see a table go into several files. */
    partBytes?: number;
  },
): Promise<CopyMade> {
  const copyId = input.copyId ?? crypto.randomUUID();
  const key = copyKey(input.brainId, copyId);
  const written: string[] = [];
  const put = async (name: string, body: Uint8Array) => {
    const at = `${key}/${name}`;
    written.push(at);
    await store.put(at, streamOf(body), body.byteLength);
  };
  try {
    // One moment, read only: the tables, the files and the cover.
    const read = await work(pool, async (tx) => {
      await tx.query(COPY_MOMENT);
      return inBrain(tx, input.brainId, async () => {
        const head = await tx.query<{ made_at: Date; shape: string | null; brain: string | null }>(
          `select now() as made_at,
                  (select max(name) from public.schema_migrations) as shape,
                  (select to_jsonb(b)::text from public.brain b where b.id = $1) as brain`,
          [input.brainId],
        );
        const first = head[0];
        if (!first?.brain) throw new Error("There is no such Brain.");
        const files: CoverFile[] = [];
        const counts: Record<string, number> = {};
        const add = async (table: string, part: number, body: Uint8Array, rows: number) => {
          const name = part === 1 ? `${table}.jsonl.gz` : `${table}.${part}.jsonl.gz`;
          await put(name, body);
          files.push({ name, rows, bytes: body.byteLength, sha256: await sha256Hex(body) });
          counts[table] = (counts[table] ?? 0) + rows;
        };
        const brainRow = await packLines(
          (() => {
            let given = false;
            return async () => {
              if (given) return null;
              given = true;
              return [first.brain as string];
            };
          })(),
        );
        await add("brain", 1, brainRow.body, brainRow.rows);
        for (const table of await copyOrder(tx, COPY_TABLES)) {
          await packTable(
            tx,
            table,
            input.brainId,
            input.partBytes ?? PART_BYTES,
            (part, body, rows) => add(table, part, body, rows),
          );
        }
        const kept = await tx.query<{ key: string; sha256: string | null; bytes: string | null }>(
          `select storage_key as key, sha256, bytes::text as bytes from record
            where brain_id = $1 and storage_key is not null
           union all
           select text_key, null, null from record where brain_id = $1 and text_key is not null
           union all
           select text_key, null, null from record_part where brain_id = $1 and text_key is not null
           union all
           select storage_key, null, null from output where brain_id = $1 and storage_key is not null
           union all
           select storage_key, null, null from upload where brain_id = $1 and storage_key is not null
           order by 1`,
          [input.brainId],
        );
        const cover: Cover = {
          kind: "newworker-brain-copy",
          version: 1,
          brain_id: input.brainId,
          copy_id: copyId,
          made_at: first.made_at.toISOString(),
          why: input.why,
          shape: first.shape ?? "",
          counts,
          files,
          kept_files: kept.map((k) => ({
            key: k.key,
            sha256: k.sha256,
            bytes: k.bytes === null ? null : Number(k.bytes),
          })),
          left_out: { derived: [...DERIVED_TABLES], exam: true },
        };
        const coverBytes = new TextEncoder().encode(`${JSON.stringify(cover, null, 1)}\n`);
        await put(COVER, coverBytes);
        const bytes = files.reduce((n, f) => n + f.bytes, coverBytes.byteLength);
        return { bytes, files: files.length, counts };
      });
    });
    // Then the row and the line, at read committed. made_at is the row's own: kept_until is worked out from it.
    return await work(pool, (tx) =>
      inBrain(tx, input.brainId, async () => {
        const row = await tx.query<{ made_at: Date }>(
          `insert into brain_copy (id, brain_id, why, made_by, key, counts, bytes)
           values ($1, $2, $3, $4, $5, $6, $7) returning made_at`,
          [
            copyId,
            input.brainId,
            input.why,
            input.personId,
            key,
            JSON.stringify(read.counts),
            read.bytes,
          ],
        );
        if (input.personId !== null) {
          await tx.query(
            `insert into danger_act (brain_id, action, done_by, counts) values ($1, 'copy', $2, $3)`,
            [
              input.brainId,
              input.personId,
              JSON.stringify({ tables: read.files, bytes: read.bytes }),
            ],
          );
        }
        return {
          id: copyId,
          key,
          made_at: row[0]?.made_at as Date,
          bytes: read.bytes,
          counts: read.counts,
        };
      }),
    );
  } catch (cause) {
    for (const at of written) await store.remove(at).catch(() => undefined);
    throw cause instanceof CopyFailed ? cause : new CopyFailed(cause);
  }
}

/**
 * A risky act runs only after its copy is made (plan 3, U2.1): the copy first, then the act with the copy. A copy
 * that fails answers "copy_failed" and the act never starts.
 */
export async function copyFirst<T>(
  copy: () => Promise<CopyMade>,
  act: (made: CopyMade) => Promise<T>,
): Promise<T | "copy_failed"> {
  let made: CopyMade;
  try {
    made = await copy();
  } catch {
    return "copy_failed";
  }
  return act(made);
}

export type CopyRow = {
  id: string;
  made_at: Date;
  why: CopyWhy;
  made_by: { id: string; name: string } | null;
  bytes: number;
  kept_until: string;
  rows: number;
};

/** A Brain's copies still kept, newest first. */
export async function copiesOf(tx: Tx, brainId: string, limit: number): Promise<CopyRow[]> {
  const rows = await tx.query<{
    id: string;
    made_at: Date;
    why: CopyWhy;
    made_by: string | null;
    name: string | null;
    bytes: string;
    kept_until: string;
    rows: string;
  }>(
    `select c.id::text, c.made_at, c.why, c.made_by::text, p.name, c.bytes::text,
            to_char(c.kept_until, 'YYYY-MM-DD') as kept_until,
            (select coalesce(sum(v::numeric), 0)::text from jsonb_each_text(c.counts) as e(k, v)) as rows
       from brain_copy c left join person p on p.id = c.made_by
      where c.brain_id = $1 and c.kept_until >= (now() at time zone 'UTC')::date
      order by c.made_at desc, c.id
      limit $2`,
    [brainId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    made_at: r.made_at,
    why: r.why,
    made_by: r.made_by && r.name ? { id: r.made_by, name: r.name } : null,
    bytes: Number(r.bytes),
    kept_until: r.kept_until,
    rows: Number(r.rows),
  }));
}
