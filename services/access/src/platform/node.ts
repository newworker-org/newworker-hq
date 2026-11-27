// The platform on Node: a laptop, a test, or a container later.

import { createHash, randomBytes } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import pg from "pg";
import { readCard, WORKER_NAME } from "../model/cards.js";
import type { Settings } from "../settings.js";
import { remoteAccessKeys } from "./access-keys.js";
import type { Assets, Cards, Clock, Crypto, DbPool, Platform } from "./types.js";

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
};

/**
 * The longest a piece of work waits for a free connection from the pool. Past it, connect()
 * fails ("timeout exceeded when trying to connect") and the piece of work is not done. Without
 * it, a pool whose connections all hang would make every request wait for good.
 */
export const POOL_WAIT_MS = 10_000;

/** A "pg" pool. Errors on idle connections are logged, not thrown: the pool replaces them. */
export function nodePool(
  url: string,
  log: (line: string) => void,
  options: { max?: number; waitMs?: number } = {},
): DbPool & pg.Pool {
  const pool = new pg.Pool({
    connectionString: url,
    max: options.max ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: options.waitMs ?? POOL_WAIT_MS,
  });
  pool.on("error", (cause) => log(`database connection lost: ${cause.message}`));
  return pool;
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

export function nodePlatform(options: {
  settings: Settings;
  databaseUrl: string;
  pageFolder: string;
  log?: (line: string) => void;
}): Platform & { db: pg.Pool } {
  const log = options.log ?? ((line: string) => console.log(line));
  return {
    settings: options.settings,
    db: nodePool(options.databaseUrl, log),
    clock: nodeClock,
    crypto: nodeCrypto,
    accessKeys: options.settings.access ? remoteAccessKeys(options.settings.access) : null,
    assets: folderAssets(options.pageFolder),
    log,
  };
}
