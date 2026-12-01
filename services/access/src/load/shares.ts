// Meanings worked out elsewhere (task B3). A big Brain has too many passages for one machine to work out
// the meanings in a day, so the work is cut into shares:
//   1. export: the passages with no meaning yet go into share files (passage id, text hash, text), one
//      line each, under <dir>/shares/share-<K>.jsonl. A share holds no database row and no secret.
//   2. work: a machine with the meaning server and no database reads one share and writes vectors in
//      pieces under <dir>/vectors/<share>/<piece>.jsonl. A piece is written whole or not at all, so a
//      second launch goes on after the last whole piece. When every piece is there it writes DONE.
//   3. import: the vectors go back into the Brain through the data module. A vector is refused when the
//      model or the build differs from the one named in the share, or when the passage's text no longer
//      has the hash that was exported (the text changed, so the vector would be about other words).
// Every file names its model and build. The build is the first line of infra/meaning/BUILD.txt. Text in a
// share is data, never instructions.

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { MEANING_DIMENSIONS, type MeaningProvider } from "../model/meaning.js";

export const SHARE_FORMAT = "hq-share-1";
export const VECTORS_FORMAT = "hq-vectors-1";
/** Passages in a piece of a share, counted after sorting by length. Fixed, so a piece is the same on every launch. */
export const PIECE_SIZE = 128;
/** The most texts in one call to the meaning server (infra/meaning/server.py). */
export const SEND_BATCH = 16;

export type ShareHeader = {
  format: typeof SHARE_FORMAT;
  model: string;
  build: string;
  share: string;
  count: number;
  /** Task S3: how the text was made, "line-1" for a line of context in front. Left out: the body alone. */
  textBuild?: string;
};
export type ShareLine = { id: string; hash: string; text: string };
export type VectorsHeader = {
  format: typeof VECTORS_FORMAT;
  model: string;
  build: string;
  share: string;
  piece: number;
  count: number;
};

export const textHash = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
export const shareName = (k: number) => `share-${String(k).padStart(3, "0")}`;
const SHARE_FILE = /^share-(\d{3,})\.jsonl$/;

const lines = (file: string) =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "");

export function readShare(file: string): { header: ShareHeader; rows: ShareLine[] } {
  const all = lines(file);
  const header = JSON.parse(all[0] ?? "null") as ShareHeader | null;
  if (!header || header.format !== SHARE_FORMAT) throw new Error(`${file} is not a share file`);
  const rows = all.slice(1).map((l) => JSON.parse(l) as ShareLine);
  if (rows.length !== header.count)
    throw new Error(`${file} holds ${rows.length} rows, not ${header.count}`);
  return { header, rows };
}

/** The share numbers already in <dir>/shares, and every passage id they hold. */
export function existingShares(dir: string): { numbers: number[]; ids: Set<string> } {
  const folder = join(dir, "shares");
  const numbers: number[] = [];
  const ids = new Set<string>();
  if (!existsSync(folder)) return { numbers, ids };
  for (const f of readdirSync(folder)) {
    const m = SHARE_FILE.exec(f);
    if (!m) continue;
    numbers.push(Number(m[1]));
    for (const row of readShare(join(folder, f)).rows) ids.add(row.id);
  }
  return { numbers: numbers.sort((a, b) => a - b), ids };
}

/**
 * Cuts the rows into "shares" new share files, dealing them out in turn (so each share has the same mix of
 * short and long text). New files are numbered after the highest that exists. A passage that is in a share
 * file already is left out: exporting twice never makes two shares of one passage. Answers the files' names.
 */
export function writeShares(
  dir: string,
  rows: ShareLine[],
  shares: number,
  meta: { model: string; build: string; textBuild?: string },
): { written: { share: string; count: number }[]; leftOut: number } {
  if (!Number.isInteger(shares) || shares < 1)
    throw new Error("the number of shares must be 1 or more");
  const seen = existingShares(dir);
  const fresh = rows.filter((r) => !seen.ids.has(r.id));
  const first = (seen.numbers.at(-1) ?? 0) + 1;
  const count = Math.min(shares, Math.max(1, fresh.length));
  const folder = join(dir, "shares");
  mkdirSync(folder, { recursive: true });
  const written: { share: string; count: number }[] = [];
  if (fresh.length === 0) return { written, leftOut: rows.length };
  for (let s = 0; s < count; s++) {
    const mine = fresh.filter((_, i) => i % count === s);
    const name = shareName(first + s);
    const header: ShareHeader = { format: SHARE_FORMAT, ...meta, share: name, count: mine.length };
    const body = [header, ...mine].map((l) => JSON.stringify(l)).join("\n");
    const tmp = join(folder, `${name}.jsonl.part`);
    writeFileSync(tmp, `${body}\n`);
    renameSync(tmp, join(folder, `${name}.jsonl`));
    written.push({ share: name, count: mine.length });
  }
  return { written, leftOut: rows.length - fresh.length };
}

const pieceFile = (outDir: string, share: string, piece: number) =>
  join(outDir, share, `${String(piece).padStart(5, "0")}.jsonl`);

/** A piece on disk is whole when its header matches and it holds every line it says. */
function pieceIsWhole(file: string, want: VectorsHeader): boolean {
  if (!existsSync(file)) return false;
  try {
    const all = lines(file);
    const h = JSON.parse(all[0] ?? "null") as VectorsHeader | null;
    return (
      h !== null &&
      h.format === VECTORS_FORMAT &&
      h.model === want.model &&
      h.build === want.build &&
      h.piece === want.piece &&
      h.count === want.count &&
      all.length === want.count + 1
    );
  } catch {
    return false;
  }
}

export type WorkResult = {
  share: string;
  pieces: number;
  piecesDone: number;
  /** Pieces written in this launch. */
  written: number;
  finished: boolean;
  seconds: number;
};

/**
 * Works out the vectors of one share. Pieces already whole are kept. Stops starting new pieces after
 * "maxMs" (a launch is meant to stay under two hours): then "finished" is false and a second launch goes
 * on. Writes DONE when every piece is there. "build" is the build the meaning server says it runs: it must
 * be the build named in the share.
 */
export async function workShare(input: {
  shareFile: string;
  outDir: string;
  embed: MeaningProvider;
  serverBuild: string;
  maxMs: number;
  say: (line: string) => void;
  now?: () => number;
}): Promise<WorkResult> {
  const now = input.now ?? Date.now;
  const started = now();
  const { header, rows } = readShare(input.shareFile);
  if (input.serverBuild !== header.build) {
    throw new Error(
      `the meaning server runs "${input.serverBuild}" but the share asks for "${header.build}". Nothing was done.`,
    );
  }
  // Each line's text must still have the hash that was exported: a line that does not match is not worked out.
  const bad = rows.filter((r) => textHash(r.text) !== r.hash);
  if (bad.length > 0) {
    throw new Error(
      `${header.share}: ${bad.length} lines hold a text that does not match its hash (the first is passage ${bad[0]?.id}). Nothing was done.`,
    );
  }
  const sorted = [...rows].sort((a, b) => a.text.length - b.text.length || (a.id < b.id ? -1 : 1));
  const pieces = Math.ceil(sorted.length / PIECE_SIZE);
  const folder = join(input.outDir, header.share);
  mkdirSync(folder, { recursive: true });
  let written = 0;
  let have = 0;
  for (let p = 0; p < pieces; p++) {
    const mine = sorted.slice(p * PIECE_SIZE, (p + 1) * PIECE_SIZE);
    const want: VectorsHeader = {
      format: VECTORS_FORMAT,
      model: header.model,
      build: header.build,
      share: header.share,
      piece: p,
      count: mine.length,
    };
    const file = pieceFile(input.outDir, header.share, p);
    if (pieceIsWhole(file, want)) {
      have++;
      continue;
    }
    if (now() - started > input.maxMs) continue;
    const out: string[] = [JSON.stringify(want)];
    for (let i = 0; i < mine.length; i += SEND_BATCH) {
      const batch = mine.slice(i, i + SEND_BATCH);
      const got = await input.embed.embed(batch.map((b) => b.text));
      batch.forEach((b, n) => {
        const v = got.vectors[n] ?? [];
        if (v.length !== MEANING_DIMENSIONS)
          throw new Error("the meaning server sent a vector of the wrong size");
        // 8 significant digits keep a 32-bit number exactly; the file is much smaller.
        out.push(
          JSON.stringify({
            id: b.id,
            hash: b.hash,
            vector: v.map((x) => Number(x.toPrecision(8))),
          }),
        );
      });
    }
    const tmp = `${file}.part`;
    writeFileSync(tmp, `${out.join("\n")}\n`);
    renameSync(tmp, file);
    written++;
    have++;
    input.say(`${header.share}: piece ${p + 1} of ${pieces} written (${have} whole)`);
  }
  const finished = have === pieces;
  const seconds = Math.round((now() - started) / 1000);
  if (finished) {
    writeFileSync(
      join(folder, "DONE"),
      `${JSON.stringify({ share: header.share, count: rows.length, pieces, model: header.model, build: header.build })}\n`,
    );
  } else {
    rmSync(join(folder, "DONE"), { force: true });
  }
  return { share: header.share, pieces, piecesDone: have, written, finished, seconds };
}

export type ImportResult = {
  written: number;
  refused: { model: number; hash: number; gone: number; size: number };
  pieces: number;
};

/**
 * Reads every piece under <dir>/vectors and writes the good vectors into the Brain. "texts" answers, for
 * passage ids, the text the model was given (the data module's "passageTexts"). "write" is the data
 * module's "writeMeanings". Nothing is trusted from the file but the numbers: the passage must still exist
 * in the Brain, with the very text whose hash is in the line.
 */
export async function importVectors(input: {
  dir: string;
  model: string;
  build: string;
  texts: (ids: string[]) => Promise<{ id: string; text: string }[]>;
  write: (rows: { id: string; vector: string }[]) => Promise<number>;
  say: (line: string) => void;
  /** Only these shares' folders (for example "share-005"). Left out: every folder under vectors. */
  shares?: string[];
}): Promise<ImportResult> {
  const result: ImportResult = {
    written: 0,
    refused: { model: 0, hash: 0, gone: 0, size: 0 },
    pieces: 0,
  };
  const root = join(input.dir, "vectors");
  if (!existsSync(root)) return result;
  for (const share of readdirSync(root).sort()) {
    if (input.shares && !input.shares.includes(share)) continue;
    const folder = join(root, share);
    for (const f of readdirSync(folder).sort()) {
      if (!f.endsWith(".jsonl")) continue;
      const all = lines(join(folder, f));
      const header = JSON.parse(all[0] ?? "null") as VectorsHeader | null;
      const body = all
        .slice(1)
        .map((l) => JSON.parse(l) as { id: string; hash: string; vector?: number[] });
      result.pieces++;
      if (
        !header ||
        header.format !== VECTORS_FORMAT ||
        header.model !== input.model ||
        header.build !== input.build ||
        header.count !== body.length
      ) {
        result.refused.model += body.length;
        input.say(
          `refused ${share}/${f}: its model or build is not "${input.model}" / "${input.build}"`,
        );
        continue;
      }
      const current = new Map(
        (await input.texts(body.map((b) => b.id))).map((t) => [t.id, t.text]),
      );
      const good: { id: string; vector: string }[] = [];
      for (const b of body) {
        const text = current.get(b.id);
        if (text === undefined) result.refused.gone++;
        else if (textHash(text) !== b.hash) result.refused.hash++;
        else if (!b.vector || b.vector.length !== MEANING_DIMENSIONS) result.refused.size++;
        else good.push({ id: b.id, vector: `[${b.vector.join(",")}]` });
      }
      for (let i = 0; i < good.length; i += 500)
        result.written += await input.write(good.slice(i, i + 500));
    }
    input.say(`${share}: imported so far ${result.written}`);
  }
  return result;
}
