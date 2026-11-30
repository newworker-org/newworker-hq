// pnpm file:keep <brain-slug> <file-or-folder> [--passages-only]
//
// With --passages-only the files are read into passages and no Reader task is started for them (the
// bulk of a big Brain: the Answerer reads passages, not facts). The mark is record.meta.passages_only.
//
// Step 1 of a file drop (docs/contracts/intake.md), from a laptop: each file is kept exactly as
// it is, under STORAGE_DIR, and gets a record (origin upload, level 3, state received) and a
// task for the record service's worker "parser". The record service reads it from there.
//
// It signs in as the access service's own login (ACCESS_DATABASE_URL), never as the owner.
// A folder is one batch: its files share a batch_id and keep their folder path, with the
// dropped folder's own name first. A file seen before in the same Brain (the same SHA-256) is
// skipped and said so. Hidden files and folders (a name that starts with ".") and links are
// left out and counted. The limits of the contract hold: 50 MB a file, 500 files a drop.
// Each file is read once: copied to a private folder while it is hashed, so the copy that is
// stored is the file its SHA-256 names, even if the file changes while it is kept.
// The file's own date (record.file_date) is the modified time of the very file that is copied,
// read from the open handle, so it belongs to the bytes the SHA-256 names. The stored copy has
// no such date: writing it makes a new file with the time of the copy, which nothing reads.
// A date before 1980 or more than a day ahead is not kept (trustedDate): the column stays empty.
// Sorting, and moving a file dropped on Home to another Brain, are not done here.

import { createHash, randomUUID } from "node:crypto";
import { constants, createReadStream, createWriteStream, existsSync } from "node:fs";
import { lstat, mkdtemp, open, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createData } from "../data/index.js";
import { readNeverLoad, underNeverLoad } from "../exam/folders.js";
import { folderStore, nodePool, storageDir } from "../platform/node.js";
import type { FileStore } from "../platform/types.js";
import { rawKey } from "../storage-keys.js";

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_FILES = 500;
const REPO = join(import.meta.dirname, "..", "..", "..", "..");
const USAGE = "usage: pnpm file:keep <brain-slug> <file-or-folder> [--passages-only]";

type Found = { full: string; path: string | null; name: string; bytes: number; mtime: Date };
type Walk = { files: Found[]; hidden: number; links: number; exam: number };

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

async function walk(target: string, never: readonly string[][]): Promise<Walk> {
  const out: Walk = { files: [], hidden: 0, links: 0, exam: 0 };
  const top = await lstat(target);
  if (top.isSymbolicLink()) {
    out.links += 1;
    return out;
  }
  if (top.isFile()) {
    out.files.push({
      full: target,
      path: null,
      name: basename(target),
      bytes: top.size,
      mtime: top.mtime,
    });
    return out;
  }
  async function into(folder: string, path: string): Promise<void> {
    const entries = (await readdir(folder, { withFileTypes: true })).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    for (const entry of entries) {
      const full = join(folder, entry.name);
      if (entry.name.startsWith(".")) out.hidden += 1;
      else if (entry.isSymbolicLink()) out.links += 1;
      else if (entry.isDirectory()) {
        // The exam's folders are never loaded, also when a parent folder is dropped (E6).
        if (underNeverLoad(full, never) !== null) out.exam += 1;
        else await into(full, `${path}/${entry.name}`);
      } else if (entry.isFile()) {
        const facts = await lstat(full);
        out.files.push({ full, path, name: entry.name, bytes: facts.size, mtime: facts.mtime });
      }
    }
  }
  await into(target, basename(resolve(target)));
  return out;
}

class TooLarge extends Error {}

export type Copy =
  | { copy: string; sha256: string; bytes: number; mtime: Date }
  | { tooLarge: number };

/** Reads the file once: into a copy in `folder`, hashing what it copies. A link put in the
 * file's place after the walk is not followed. Stops past the size limit. */
export async function copyAndHash(full: string, folder: string): Promise<Copy> {
  const copy = join(folder, randomUUID());
  const hash = createHash("sha256");
  let bytes = 0;
  const source = await open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  let mtime: Date;
  try {
    mtime = (await source.stat()).mtime;
    await pipeline(
      source.createReadStream(),
      async function* (chunks: AsyncIterable<Buffer>) {
        for await (const chunk of chunks) {
          bytes += chunk.length;
          if (bytes > MAX_FILE_BYTES) throw new TooLarge();
          hash.update(chunk);
          yield chunk;
        }
      },
      createWriteStream(copy, { flags: "wx", mode: 0o600 }),
    );
  } catch (cause) {
    await rm(copy, { force: true });
    if (cause instanceof TooLarge) return { tooLarge: bytes };
    throw cause;
  } finally {
    await source.close().catch(() => undefined);
  }
  return { copy, sha256: hash.digest("hex"), bytes, mtime };
}

const mb = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

/** A file name is the sender's text: shown, never obeyed. No control sign reaches the terminal. */
export function printable(name: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control signs are what it removes
  return name.replace(/[\u0000-\u001f\u007f-\u009f]/g, "?");
}

/** Runs one command. Returns the exit status; "say" gets each line to print. */
export async function fileKeep(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  say: (line: string) => void,
  store: FileStore = folderStore(storageDir(env)),
): Promise<number> {
  const passagesOnly = args.includes("--passages-only");
  const [command, slug, target, ...extra] = args.filter((a) => a !== "--passages-only");
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  if (command !== "keep" || !slug?.trim() || !target?.trim() || extra.length > 0) {
    say(USAGE);
    return 2;
  }
  const where = resolve(target);
  if (!existsSync(where)) {
    say(`nothing at ${target}`);
    return 1;
  }
  // The exam keeps its true answers in these folders. Loading one would make the exam measure
  // nothing, so the load refuses it before it opens a database or reads a byte (E6).
  const never = readNeverLoad();
  const listed = underNeverLoad(where, never);
  if (listed !== null) {
    say(
      `${printable(target)} is in the folder "${listed}", which is never loaded into a Brain (config/exam-folders.yaml). Nothing was kept.`,
    );
    return 1;
  }

  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const brain = await data.brainBySlug(slug.trim());
    if (!brain) {
      say(`no Brain with the slug ${slug.trim()}`);
      return 1;
    }
    if (brain.state === "archived") {
      say(`Brain ${brain.slug} is archived. Nothing was kept.`);
      return 1;
    }
    const found = await walk(where, never);
    if (found.files.length > MAX_FILES) {
      say(`${found.files.length} files: a drop may hold ${MAX_FILES} at most. Nothing was kept.`);
      return 1;
    }
    const batchId = found.files.some((f) => f.path !== null) ? randomUUID() : null;
    let kept = 0;
    let seen = 0;
    let tooLarge = 0;
    const copies = await mkdtemp(join(tmpdir(), "hq-keep-"));
    try {
      for (const file of found.files) {
        const shown = printable(file.path ? `${file.path}/${file.name}` : file.name);
        const got: Copy =
          file.bytes > MAX_FILE_BYTES
            ? { tooLarge: file.bytes }
            : await copyAndHash(file.full, copies);
        if ("tooLarge" in got) {
          tooLarge += 1;
          say(`not kept, too large: ${shown} (${mb(got.tooLarge)}, the limit is 50 MB)`);
          continue;
        }
        try {
          const sameAs = await data.seenBefore(brain.id, got.sha256);
          if (sameAs !== null) {
            seen += 1;
            say(`seen before, skipped: ${shown} (the same file as "${printable(sameAs)}")`);
            continue;
          }
          const fileDate = trustedDate(got.mtime, new Date());
          if (!fileDate) {
            say(`no usable date, left empty: ${shown} (modified ${got.mtime.toISOString()})`);
          }
          const storageKey = rawKey(brain.id, got.sha256);
          const body = Readable.toWeb(createReadStream(got.copy)) as ReadableStream<Uint8Array>;
          await store.put(storageKey, body, got.bytes);
          const result = await data.keepFile({
            brainId: brain.id,
            name: file.name,
            path: file.path,
            bytes: got.bytes,
            sha256: got.sha256,
            storageKey,
            batchId,
            fileDate,
            passagesOnly,
          });
          if (result.kept) {
            kept += 1;
            say(`kept: ${shown}`);
          } else {
            seen += 1;
            say(`seen before, skipped: ${shown} (the same file as "${printable(result.sameAs)}")`);
          }
        } finally {
          await rm(got.copy, { force: true });
        }
      }
    } finally {
      await rm(copies, { recursive: true, force: true });
    }
    if (found.hidden > 0) say(`left out, hidden: ${found.hidden}`);
    if (found.links > 0) say(`left out, links: ${found.links}`);
    if (found.exam > 0) say(`left out, exam folders: ${found.exam}`);
    await data.noteDrop(brain.id, {
      kept,
      seen_before: seen,
      too_large: tooLarge,
      batch_id: batchId,
    });
    say(
      `Brain ${brain.slug}: ${kept} kept, ${seen} seen before, ${tooLarge} too large.` +
        (batchId ? ` Batch ${batchId}.` : ""),
    );
    return 0;
  } finally {
    await pool.end();
  }
}

// Run as a script: pnpm file:keep
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  fileKeep(process.argv.slice(2), process.env, (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
