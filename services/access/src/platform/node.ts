// The platform on Node: a laptop, a test, or a container later.

import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, readFile, realpath, rename, rm, stat } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, resolve, sep } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { CORE_SCHEMA, load } from "js-yaml";
import pg from "pg";
import { readNeverLoad } from "../exam/folders.js";
import { readCard, WORKER_NAME } from "../model/cards.js";
import type { Settings } from "../settings.js";
import { isPlainKey } from "../storage-keys.js";
import type { Team } from "../teams.js";
import { remoteAccessKeys } from "./access-keys.js";
import {
  type Assets,
  type Cards,
  type Clock,
  type Crypto,
  type DbPool,
  type FileStore,
  firstBytes,
  type Platform,
  WrongLength,
} from "./types.js";

export const nodeClock: Clock = { now: () => new Date() };

/**
 * Worker cards from a folder (workers/ in the repository): <worker>.yaml, read each time it is
 * asked for, so an edited card counts at once. No file: no card. A file that cannot be read as
 * a card throws. A name that is not a plain worker name is never looked up as a file.
 */
export function folderCards(folder: string): Cards {
  return {
    async get(worker) {
      if (!WORKER_NAME.test(worker)) throw new Error(`"${worker}" is not a worker's name`);
      let text: string;
      try {
        text = await readFile(join(folder, `${worker}.yaml`), "utf8");
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw cause;
      }
      return readCard(worker, load(text, { schema: CORE_SCHEMA }));
    },
  };
}

export const nodeCrypto: Crypto = {
  randomToken: () => randomBytes(32).toString("base64url"),
  sha256Hex: async (text) => createHash("sha256").update(text, "utf8").digest("hex"),
  sha256Stream: async (body) => {
    const hash = createHash("sha256");
    const reader = body.getReader();
    for (;;) {
      const piece = await reader.read();
      if (piece.done) break;
      hash.update(piece.value);
    }
    return hash.digest("hex");
  },
};

/**
 * A "pg" pool. Errors on idle connections are logged, not thrown: the pool replaces them.
 * By default it puts no end to the wait for a free connection: the step of a model call that
 * was sent must wait until it can be written. The work that may give up says so itself
 * (work() in src/data/tx.ts, with a wait). The guest pool sets `connectionTimeoutMillis` (GUEST_POOL).
 */
export function nodePool(
  url: string,
  log: (line: string) => void,
  options: { max?: number; connectionTimeoutMillis?: number } = {},
): DbPool & pg.Pool {
  const pool = new pg.Pool({
    connectionString: url,
    max: options.max ?? 10,
    idleTimeoutMillis: 30_000,
    ...(options.connectionTimeoutMillis !== undefined
      ? { connectionTimeoutMillis: options.connectionTimeoutMillis }
      : {}),
  });
  pool.on("error", (cause) => log(`database connection lost: ${cause.message}`));
  return pool;
}

/**
 * The guest pool (hq_guest): small, and a request that waits more than 5 s for a free connection
 * gives up (the route answers the bare 500). So guests, who need no sign-in, hold at most 4
 * connections of the database and never queue without end; the signed-in HQ has its own pool.
 */
export const GUEST_POOL = { max: 4, connectionTimeoutMillis: 5_000 } as const;

export function guestPool(url: string, log: (line: string) => void): DbPool & pg.Pool {
  return nodePool(url, log, GUEST_POOL);
}

/** The hub's pool (hq_customer), apart from ours: whatever customers do, our own HQ keeps its connections. */
export function hubPool(url: string, log: (line: string) => void): DbPool & pg.Pool {
  return nodePool(url, log, { max: 6, connectionTimeoutMillis: 5_000 });
}

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

/**
 * Files from one folder. A path that is not plain (it climbs with "..", holds a backslash or a
 * zero byte, or cannot be read as an address) finds nothing, and so does a file outside the
 * folder (also through a link), or of a kind not listed above.
 */
export function folderAssets(folder: string): Assets {
  const root = resolve(folder);
  return {
    async get(path) {
      let plain: string;
      try {
        plain = decodeURIComponent(path);
      } catch {
        return null;
      }
      if (!plain.startsWith("/") || /\\|\0/.test(plain)) return null;
      if (plain.split("/").some((part) => part === ".." || part === ".")) return null;
      const full = resolve(root, `.${plain}`);
      if (!full.startsWith(root + sep)) return null;
      const type = TYPES[extname(full).toLowerCase()];
      if (!type) return null;
      try {
        // A link inside the folder may point outside it: the real place must be inside too.
        const real = await realpath(full);
        if (!real.startsWith((await realpath(root)) + sep)) return null;
        if (!(await stat(real)).isFile()) return null;
        return new Response(await readFile(real), { headers: { "content-type": type } });
      } catch {
        return null;
      }
    },
  };
}

/**
 * Kept files in a folder on this machine (STORAGE_DIR). A key that is not plain, or that leads
 * out of the folder (also through a link), is refused. A file is written next to its place and
 * renamed into it once it is whole, so a reader never sees half a file.
 */
async function isThere(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

const REPO = join(import.meta.dirname, "..", "..", "..", "..");

/** STORAGE_DIR, or .storage. A relative path is taken from the repository's root. */
export function storageDir(env: NodeJS.ProcessEnv): string {
  const given = env.STORAGE_DIR?.trim() || "./.storage";
  return isAbsolute(given) ? given : resolve(REPO, given);
}

/**
 * COPIES_DIR, or .copies: the copy store on this machine (plan 3, task U2.1), the stand-in for the bucket hq-copies.
 * A relative path is taken from the repository's root. Never the folder of kept files.
 */
export function copiesDir(env: NodeJS.ProcessEnv): string {
  const given = env.COPIES_DIR?.trim() || "./.copies";
  return isAbsolute(given) ? given : resolve(REPO, given);
}

const UPLOAD_ID = /^[0-9a-f]{32}$/;
const ETAG = /^[0-9a-f]{64}$/;

export function folderStore(folder: string): FileStore {
  const root = resolve(folder);

  /** The folder a key's file goes in (made, checked to be inside the store) and the file's name. */
  async function placeOf(key: string): Promise<{ dir: string; name: string }> {
    const full = resolve(root, key);
    if (!isPlainKey(key) || !full.startsWith(root + sep)) {
      throw new Error("This storage key is not a plain relative path.");
    }
    // Before any folder is made: the nearest folder that is there must be inside the store.
    // A link inside the store would otherwise get folders made where it points.
    await mkdir(root, { recursive: true });
    const realRoot = await realpath(root);
    let nearest = dirname(full);
    while (nearest !== root && !(await isThere(nearest))) nearest = dirname(nearest);
    const realNearest = await realpath(nearest);
    if (realNearest !== realRoot && !realNearest.startsWith(realRoot + sep)) {
      throw new Error("This storage key leads out of the store.");
    }
    await mkdir(dirname(full), { recursive: true });
    const realDir = await realpath(dirname(full));
    if (!realDir.startsWith(realRoot + sep)) {
      throw new Error("This storage key leads out of the store.");
    }
    return { dir: realDir, name: key.split("/").at(-1) ?? "" };
  }

  /** Writes a stream to `dir/name` through a temp name, whole or not at all. Returns its SHA-256 and size. */
  async function writeWhole(
    dir: string,
    name: string,
    body: ReadableStream<Uint8Array>,
    bytes: number,
  ): Promise<string> {
    const temp = join(dir, `.part-${randomBytes(6).toString("hex")}`);
    const hash = createHash("sha256");
    try {
      const counting = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          hash.update(chunk);
          done(null, chunk);
        },
      });
      await pipeline(
        Readable.fromWeb(body as NodeReadableStream<Uint8Array>),
        counting,
        createWriteStream(temp, { flags: "wx", flush: true }),
      );
      const written = (await stat(temp)).size;
      if (written !== bytes) {
        throw new WrongLength(
          `The file changed while it was kept: ${written} bytes, not ${bytes}.`,
        );
      }
      await rename(temp, join(dir, name));
      return hash.digest("hex");
    } catch (cause) {
      await rm(temp, { force: true });
      throw cause;
    }
  }

  const partsFolder = (uploadId: string) => {
    if (!UPLOAD_ID.test(uploadId)) throw new Error("This is not an upload id.");
    return join(root, ".parts", uploadId);
  };

  return {
    async put(key, body, bytes) {
      const { dir, name } = await placeOf(key);
      await writeWhole(dir, name, body, bytes);
    },
    // A laptop keeps no metadata, so the claim is not kept: the record service trusts the hash
    // it computes itself there.
    async startParts(key, _claimSha256) {
      if (!isPlainKey(key)) throw new Error("This storage key is not a plain relative path.");
      const uploadId = randomBytes(16).toString("hex");
      await mkdir(partsFolder(uploadId), { recursive: true });
      return { uploadId };
    },
    async putPart(key, uploadId, n, body, bytes) {
      if (!isPlainKey(key)) throw new Error("This storage key is not a plain relative path.");
      if (!Number.isSafeInteger(n) || n < 1) throw new Error("A part number is 1 or more.");
      const folder = partsFolder(uploadId);
      if (!(await isThere(folder))) throw new Error("No such upload.");
      const etag = await writeWhole(folder, String(n), body, bytes);
      return { etag };
    },
    async finishParts(key, uploadId, parts) {
      const folder = partsFolder(uploadId);
      const { dir, name } = await placeOf(key);
      const temp = join(dir, `.part-${randomBytes(6).toString("hex")}`);
      try {
        const out = createWriteStream(temp, { flags: "wx", flush: true });
        const ordered = [...parts].sort((x, y) => x.n - y.n);
        for (const p of ordered) {
          if (!ETAG.test(p.etag)) throw new Error(`Part ${p.n} has no valid etag.`);
        }
        async function* all() {
          for (const p of ordered) {
            const file = join(folder, String(p.n));
            const hash = createHash("sha256");
            for await (const chunk of createReadStream(file)) {
              hash.update(chunk as Buffer);
              yield chunk;
            }
            if (hash.digest("hex") !== p.etag) throw new Error(`Part ${p.n} is not what was kept.`);
          }
        }
        await pipeline(Readable.from(all()), out);
        await rename(temp, join(dir, name));
      } catch (cause) {
        await rm(temp, { force: true });
        throw cause;
      }
      await rm(folder, { recursive: true, force: true });
    },
    async abortParts(_key, uploadId) {
      await rm(partsFolder(uploadId), { recursive: true, force: true });
    },
    async size(key) {
      const full = resolve(root, key);
      if (!isPlainKey(key) || !full.startsWith(root + sep)) {
        throw new Error("This storage key is not a plain relative path.");
      }
      try {
        const info = await stat(full);
        return info.isFile() ? info.size : null;
      } catch {
        return null;
      }
    },
    async remove(key) {
      const full = resolve(root, key);
      if (!isPlainKey(key) || !full.startsWith(root + sep)) {
        throw new Error("This storage key is not a plain relative path.");
      }
      await rm(full, { force: true });
    },
    async read(key, maxBytes) {
      const full = resolve(root, key);
      if (!isPlainKey(key) || !full.startsWith(root + sep)) {
        throw new Error("This storage key is not a plain relative path.");
      }
      try {
        if (!(await stat(full)).isFile()) return null;
      } catch {
        return null;
      }
      const stream = Readable.toWeb(createReadStream(full, { end: maxBytes - 1 }));
      return firstBytes(stream as unknown as ReadableStream<Uint8Array>, maxBytes);
    },
    async open(key) {
      const full = resolve(root, key);
      if (!isPlainKey(key) || !full.startsWith(root + sep)) {
        throw new Error("This storage key is not a plain relative path.");
      }
      const info = await stat(full).catch(() => null);
      if (!info?.isFile()) return null;
      const body = Readable.toWeb(createReadStream(full));
      return { body: body as unknown as ReadableStream<Uint8Array>, bytes: info.size };
    },
  };
}

export function nodePlatform(options: {
  settings: Settings;
  databaseUrl: string;
  /** GUEST_DATABASE_URL, the hq_guest login. Left out: the share link's two calls answer 500 and say why. */
  guestDatabaseUrl?: string;
  /** HUB_DATABASE_URL, the hq_customer login. Left out: the customer's hub answers 500 and says why. */
  hubDatabaseUrl?: string;
  pageFolder: string;
  /** The folder store (STORAGE_DIR). */
  storageFolder: string;
  /** The copy store's folder (COPIES_DIR). Left out: no copy can be made. */
  copiesFolder?: string;
  /** config/teams.yaml, read by the caller (readTeams in ../teams-file.ts). */
  teams?: Team[];
  /** config/packages.yaml's month_time_zone, read by the caller (readMonthZone in ../model/month-zone.ts). */
  monthZone?: string;
  /** config/teams.yaml's stuck_minutes, read by the caller (readStuckMinutes in ../teams-file.ts). */
  stuckMinutes?: number;
  log?: (line: string) => void;
}): Platform & { db: pg.Pool; guestDb?: pg.Pool; hubDb?: pg.Pool } {
  const log = options.log ?? ((line: string) => console.log(line));
  return {
    settings: options.settings,
    db: nodePool(options.databaseUrl, log),
    ...(options.guestDatabaseUrl ? { guestDb: guestPool(options.guestDatabaseUrl, log) } : {}),
    ...(options.hubDatabaseUrl ? { hubDb: hubPool(options.hubDatabaseUrl, log) } : {}),
    clock: nodeClock,
    crypto: nodeCrypto,
    accessKeys: options.settings.access ? remoteAccessKeys(options.settings.access) : null,
    assets: folderAssets(options.pageFolder),
    files: folderStore(options.storageFolder),
    ...(options.copiesFolder ? { copies: folderStore(options.copiesFolder) } : {}),
    neverLoad: readNeverLoad(),
    log,
    ...(options.teams ? { teams: options.teams } : {}),
    ...(options.monthZone ? { monthZone: options.monthZone } : {}),
    ...(options.stuckMinutes ? { stuckMinutes: options.stuckMinutes } : {}),
  };
}
