// The platform on a Cloudflare Worker: the database through Hyperdrive, the built HQ page from
// the Worker's static assets, Web Crypto. The Node versions are in ./node.ts.
//
// No "node:*" import here: test/import-graph.test.ts follows src/worker.ts and checks it.
// "pg" runs on a Worker with the nodejs_compat flag (wrangler.jsonc). Hyperdrive asks for at
// least pg 8.16.3; the catalog in pnpm-workspace.yaml holds a newer one.

import pg from "pg";
import type { Settings } from "../settings.js";
import { remoteAccessKeys } from "./access-keys.js";
import type { Assets, Clock, Crypto, DbClient, DbPool, Platform } from "./types.js";

/** The parts of the Hyperdrive binding we use. */
export type HyperdriveBinding = { connectionString: string };

/** The parts of the static assets binding we use. */
export type AssetsBinding = { fetch(request: Request): Promise<Response> };

export const workerClock: Clock = { now: () => new Date() };

function base64url(bytes: Uint8Array): string {
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const webCrypto: Crypto = {
  randomToken: () => base64url(crypto.getRandomValues(new Uint8Array(32))),
  sha256Hex: async (text) => {
    const hash = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    );
    return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  },
};

/**
 * A "pool" through Hyperdrive. Hyperdrive keeps the real connections; a Worker makes a new
 * client for each piece of work and closes it after, as Cloudflare's own example does. A
 * connection may not be shared between two requests on a Worker, so nothing is kept here.
 * Each piece of work is one transaction (src/data/tx.ts), which is what Hyperdrive's pooling
 * keeps together: SET LOCAL and set_config(..., true) last exactly that long.
 */
export function hyperdrivePool(
  connectionString: string,
  log: (line: string) => void,
  makeClient: (connectionString: string) => pg.Client = (url) =>
    new pg.Client({ connectionString: url }),
): DbPool {
  return {
    async connect(): Promise<DbClient> {
      const client = makeClient(connectionString);
      // Closing a socket on a Worker also reports it closed. Only a loss before that is news.
      let released = false;
      client.on("error", (cause) => {
        if (!released) log(`database connection lost: ${cause.message}`);
      });
      try {
        await client.connect();
      } catch (cause) {
        released = true;
        void client.end().catch(() => {});
        throw cause;
      }
      return {
        query: <R>(sql: string, values?: unknown[]) =>
          client.query(sql, values) as unknown as Promise<{
            rows: R[];
            rowCount: number | null;
            command: string;
          }>,
        release: () => {
          if (released) return;
          released = true;
          void client.end().catch(() => {});
        },
      };
    },
  };
}

/**
 * The built HQ page from the Worker's static assets (wrangler.jsonc, "assets"). The binding
 * only ever serves files from that folder. Anything but a plain 200 (a 404, or a redirect) is
 * taken as no such file, so src/routes/page.ts decides what to answer, as it does on Node.
 */
export function bindingAssets(binding: AssetsBinding): Assets {
  return {
    async get(path) {
      if (!path.startsWith("/") || path.startsWith("//")) return null;
      const answer = await binding.fetch(new Request(`https://assets.local${path}`));
      if (answer.status !== 200) return null;
      return answer;
    },
  };
}

export function workerPlatform(options: {
  settings: Settings;
  hyperdrive: HyperdriveBinding;
  assets: AssetsBinding;
  log?: (line: string) => void;
  pool?: DbPool;
}): Platform {
  const log = options.log ?? ((line: string) => console.log(line));
  return {
    settings: options.settings,
    db: options.pool ?? hyperdrivePool(options.hyperdrive.connectionString, log),
    clock: workerClock,
    crypto: webCrypto,
    accessKeys: options.settings.access ? remoteAccessKeys(options.settings.access) : null,
    assets: bindingAssets(options.assets),
    log,
  };
}
