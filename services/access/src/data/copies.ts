// A Brain's copy (plan 3, task U2.1; migration 0064). One copy is one folder in the copy store (the bucket hq-copies on
// the Worker, COPIES_DIR on a laptop), never in the store of kept files:
//   brains/<brain id>/<copy id>/<table>.jsonl.gz   the Brain's rows of one table, one JSON object a line, gzip
//   brains/<brain id>/<copy id>/cover.json         the cover sheet: Brain, time, why, the database's shape, the rows per
//                                                 table, each file with its size and SHA-256, and the kept files the
//                                                 Brain points at (their keys and fingerprints; never the files again)
// and one row in brain_copy, written in the same piece of work as the reading, so the files, the rows and the time
// on the cover are one moment. A copy that fails leaves no row, and the files it wrote are removed (best effort; the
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
export const DERIVED_TABLES = ["passage_word", "record_seen", "tally", "tally_delta"] as const;

/** Tables with a Brain that are about copies, not the Brain's own work: never in a copy. */
export const NOT_COPIED = ["brain_copy", "erased_id"] as const;

/** The cover sheet's own name inside a copy's folder. */
export const COVER = "cover.json";

/** Rows read from the database at a time, per table. */
const ROWS_AT_ONCE = 2000;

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
): Promise<{ body: Uint8Array; rows: number }> {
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
  try {
    for (;;) {
      const batch = await next();
      if (batch === null) break;
      if (batch.length === 0) continue;
      await writer.write(encoder.encode(`${batch.join("\n")}\n`));
      rows += batch.length;
    }
    await writer.close();
  } catch (cause) {
    await writer.abort(cause).catch(() => undefined);
    await reading.catch(() => undefined);
    throw cause;
  }
  await reading;
  return { body: joined(chunks), rows };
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

/** The rows of one table of the named Brain, through a cursor, a batch at a time. */
async function packTable(tx: Tx, table: string, brainId: string) {
  if (!/^[a-z_]+$/.test(table)) throw new Error("A copy reads only its own tables.");
  await tx.query(
    `declare copy_rows no scroll cursor for
       select to_jsonb(x)::text as j from public.${table} x where x.brain_id = $1`,
    [brainId],
  );
  try {
    return await packLines(async () => {
      const rows = await tx.query<{ j: string }>(`fetch forward ${ROWS_AT_ONCE} from copy_rows`);
      return rows.length === 0 ? null : rows.map((r) => r.j);
    });
  } finally {
    await tx.query("close copy_rows");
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
  input: { brainId: string; why: CopyWhy; personId: string | null; copyId?: string },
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
    return await work(pool, (tx) =>
      inBrain(tx, input.brainId, async () => {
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
        const add = async (table: string, body: Uint8Array, rows: number) => {
          const name = `${table}.jsonl.gz`;
          await put(name, body);
          files.push({ name, rows, bytes: body.byteLength, sha256: await sha256Hex(body) });
          counts[table] = rows;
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
        await add("brain", brainRow.body, brainRow.rows);
        for (const table of COPY_TABLES) {
          const packed = await packTable(tx, table, input.brainId);
          await add(table, packed.body, packed.rows);
        }
        const kept = await tx.query<{ key: string; sha256: string | null; bytes: string | null }>(
          `select storage_key as key, sha256, bytes::text as bytes from record
            where brain_id = $1 and storage_key is not null order by storage_key`,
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
        await tx.query(
          `insert into brain_copy (id, brain_id, why, made_by, key, counts, bytes)
           values ($1, $2, $3, $4, $5, $6, $7)`,
          [copyId, input.brainId, input.why, input.personId, key, JSON.stringify(counts), bytes],
        );
        if (input.personId !== null) {
          await tx.query(
            `insert into danger_act (brain_id, action, done_by, counts) values ($1, 'copy', $2, $3)`,
            [input.brainId, input.personId, JSON.stringify({ tables: files.length, bytes })],
          );
        }
        return { id: copyId, key, made_at: first.made_at, bytes, counts };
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
      where c.brain_id = $1 and c.kept_until >= current_date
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
