// The platform on a Cloudflare Worker: the database through Hyperdrive, the built HQ page from
// the Worker's static assets, kept files in R2, Web Crypto. The Node versions are in ./node.ts.
//
// No "node:*" import here: test/import-graph.test.ts follows src/worker.ts and checks it.
// "pg" runs on a Worker with the nodejs_compat flag (wrangler.jsonc). Hyperdrive asks for at
// least pg 8.16.3; the catalog in pnpm-workspace.yaml holds a newer one.

import pg from "pg";
import { NEVER_LOAD_LIST } from "../never-load-list.js";
import type { Settings } from "../settings.js";
import { isPlainKey } from "../storage-keys.js";
import type { Team } from "../teams.js";
import type { ResearchConfig } from "../work/research-config-text.js";
import { remoteAccessKeys } from "./access-keys.js";
import {
  type AskRunner,
  type Assets,
  type Clock,
  type Crypto,
  type DbClient,
  type DbPool,
  type FileStore,
  firstBytes,
  type Platform,
  WrongLength,
} from "./types.js";
import type { Wake } from "./wake.js";

/** The parts of the Hyperdrive binding we use. */
export type HyperdriveBinding = { connectionString: string };

/** The parts of the static assets binding we use. */
export type AssetsBinding = { fetch(request: Request): Promise<Response> };

/**
 * The parts of the R2 binding we use (wrangler.jsonc, "r2_buckets"). R2 keeps an object only
 * once its whole body has arrived, and writes are strongly consistent. With "sha256" it
 * checks the body against that hash and keeps nothing when they differ.
 */
export type R2BucketBinding = {
  put(
    key: string,
    value: ReadableStream<Uint8Array>,
    options?: { sha256?: string },
  ): Promise<unknown>;
  createMultipartUpload(
    key: string,
    options?: { customMetadata?: Record<string, string> },
  ): Promise<{ uploadId: string }>;
  resumeMultipartUpload(key: string, uploadId: string): R2MultipartBinding;
  head(key: string): Promise<{ size: number } | null>;
  delete(key: string): Promise<void>;
  /** Task R1.1: reads a kept page back (a range of it). */
  get?(
    key: string,
    options?: { range?: { offset: number; length: number } },
  ): Promise<{
    body: ReadableStream<Uint8Array>;
    /** Of the whole object, also when a range was asked for. */
    size: number;
    text(): Promise<string>;
  } | null>;
};

/** One open multipart upload of the R2 binding. */
export type R2MultipartBinding = {
  uploadPart(
    partNumber: number,
    value: ReadableStream<Uint8Array>,
  ): Promise<{ partNumber: number; etag: string }>;
  complete(parts: { partNumber: number; etag: string }[]): Promise<unknown>;
  abort(): Promise<void>;
};

/** A stream that lets exactly `bytes` bytes through: the Worker's own FixedLengthStream. */
export type FixedLength = (bytes: number) => TransformStream<Uint8Array, Uint8Array>;

const workerFixedLength: FixedLength = (bytes) => {
  const Fixed = (
    globalThis as {
      FixedLengthStream?: new (bytes: number) => TransformStream<Uint8Array, Uint8Array>;
    }
  ).FixedLengthStream;
  if (!Fixed) throw new Error("FixedLengthStream is missing: this is not a Worker.");
  return new Fixed(bytes);
};

function plain(key: string): void {
  if (!isPlainKey(key)) throw new Error("This storage key is not a plain relative path.");
}

const RAW_KEY = /^brains\/[0-9a-f-]{36}\/raw\/([0-9a-f]{64})$/;

/**
 * Kept files in the R2 bucket. A key that is not plain is refused before R2 is asked. R2 needs
 * a stream's length up front, so the body goes through a FixedLengthStream of `bytes`: a body
 * that is shorter or longer makes the write fail, and nothing is kept. A raw copy's key ends in
 * the file's SHA-256 (src/storage-keys.ts), so R2 is also asked to check the body against it.
 */
export function r2Store(
  bucket: R2BucketBinding,
  fixedLength: FixedLength = workerFixedLength,
): FileStore {
  return {
    async put(key, body, bytes) {
      if (!isPlainKey(key)) throw new Error("This storage key is not a plain relative path.");
      if (!Number.isSafeInteger(bytes) || bytes < 0) {
        throw new Error("The length of a kept file must be a whole number of bytes.");
      }
      const sha256 = RAW_KEY.exec(key)?.[1];
      await bucket.put(key, body.pipeThrough(fixedLength(bytes)), sha256 ? { sha256 } : {});
    },
    async startParts(key, claimSha256) {
      plain(key);
      const upload = await bucket.createMultipartUpload(key, {
        customMetadata: { sha256: claimSha256 },
      });
      return { uploadId: upload.uploadId };
    },
    async putPart(key, uploadId, n, body, bytes) {
      plain(key);
      if (!Number.isSafeInteger(bytes) || bytes < 0) {
        throw new Error("The length of a kept file must be a whole number of bytes.");
      }
      // The count is ours, so a wrong length is told from any other store failure by what the
      // body did (ended, or went past), never by the words of an error.
      let seen = 0;
      let ended = false;
      const counter = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          seen += chunk.byteLength;
          controller.enqueue(chunk);
        },
        flush() {
          ended = true;
        },
      });
      try {
        const part = await bucket
          .resumeMultipartUpload(key, uploadId)
          .uploadPart(n, body.pipeThrough(counter).pipeThrough(fixedLength(bytes)));
        return { etag: part.etag };
      } catch (cause) {
        if (seen > bytes || (ended && seen !== bytes)) throw new WrongLength();
        throw cause;
      }
    },
    async finishParts(key, uploadId, parts) {
      plain(key);
      await bucket
        .resumeMultipartUpload(key, uploadId)
        .complete(
          [...parts].sort((x, y) => x.n - y.n).map((p) => ({ partNumber: p.n, etag: p.etag })),
        );
    },
    async abortParts(key, uploadId) {
      plain(key);
      try {
        await bucket.resumeMultipartUpload(key, uploadId).abort();
      } catch (cause) {
        // An upload that is already gone (completed, aborted, or older than R2 keeps it) is fine.
        if (!/no such upload|NoSuchUpload|does not exist/i.test(String(cause))) throw cause;
      }
    },
    async size(key) {
      plain(key);
      return (await bucket.head(key))?.size ?? null;
    },
    async remove(key) {
      plain(key);
      await bucket.delete(key);
    },
    async read(key, maxBytes) {
      plain(key);
      if (!bucket.get) throw new Error("This bucket binding cannot read a kept file back.");
      const got = await bucket.get(key, { range: { offset: 0, length: maxBytes } });
      return got === null ? null : firstBytes(got.body, maxBytes);
    },
    async open(key) {
      plain(key);
      if (!bucket.get) throw new Error("This bucket binding cannot read a kept file back.");
      const got = await bucket.get(key);
      return got === null ? null : { body: got.body, bytes: got.size };
    },
  };
}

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
  // DigestStream is the Worker's own: it hashes as the pieces pass and holds none of them.
  sha256Stream: async (body) => {
    const Digest = (
      globalThis.crypto as unknown as {
        DigestStream?: new (
          algorithm: string,
        ) => WritableStream<Uint8Array> & {
          digest: Promise<ArrayBuffer>;
        };
      }
    ).DigestStream;
    if (!Digest) {
      // Not on a Worker (tests on Node): the one place a whole copy is made.
      const whole = await new Response(body).arrayBuffer();
      return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", whole)));
    }
    const digest = new Digest("SHA-256");
    await body.pipeTo(digest);
    return hex(new Uint8Array(await digest.digest));
  },
};

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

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
  /**
   * HYPERDRIVE_GUEST: the Hyperdrive config that signs in as hq_guest, caching off
   * (wrangler.jsonc). Only a request through a share link uses it. Left out: no guestDb.
   */
  guestHyperdrive?: HyperdriveBinding;
  /** HYPERDRIVE_HUB: signs in as hq_customer, caching off. Only the customer's hub uses it. Left out: no hubDb. */
  hubHyperdrive?: HyperdriveBinding;
  assets: AssetsBinding;
  files: R2BucketBinding;
  /** COPIES: the bucket of a Brain's copies (plan 3, task U2.1). Left out: no copy store. */
  copies?: R2BucketBinding;
  log?: (line: string) => void;
  pool?: DbPool;
  guestPool?: DbPool;
  teams?: Team[];
  monthZone?: string;
  stuckMinutes?: number;
  /** The press wake through the Worker's service bindings (src/platform/wake.ts). */
  wake?: Wake;
  /** config/research.yaml, read by src/worker.ts as text: Araştır's plan line and its rounds (R3.2). */
  research?: ResearchConfig;
}): Platform {
  const log = options.log ?? ((line: string) => console.log(line));
  const guestDb =
    options.guestPool ??
    (options.guestHyperdrive
      ? hyperdrivePool(options.guestHyperdrive.connectionString, log)
      : undefined);
  return {
    settings: options.settings,
    db: options.pool ?? hyperdrivePool(options.hyperdrive.connectionString, log),
    ...(guestDb ? { guestDb } : {}),
    ...(options.hubHyperdrive
      ? { hubDb: hyperdrivePool(options.hubHyperdrive.connectionString, log) }
      : {}),
    clock: workerClock,
    crypto: webCrypto,
    accessKeys: options.settings.access ? remoteAccessKeys(options.settings.access) : null,
    assets: bindingAssets(options.assets),
    files: r2Store(options.files),
    ...(options.copies ? { copies: r2Store(options.copies) } : {}),
    neverLoad: NEVER_LOAD_LIST,
    log,
    ...(options.teams ? { teams: options.teams } : {}),
    ...(options.monthZone ? { monthZone: options.monthZone } : {}),
    ...(options.stuckMinutes ? { stuckMinutes: options.stuckMinutes } : {}),
    ...(options.wake ? { wake: options.wake } : {}),
    ...(options.research ? { research: options.research } : {}),
    asks: loopAsks,
  };
}

/**
 * Who runs an Ask's Answerer when the access service is the Worker: the worker loop's container (pnpm work:run, whose
 * handlers hold the Answerer, src/work/handlers.ts). The Worker holds no model key and runs no model call. POST ask
 * queues the task; the press wake after its 202 (src/platform/wake.ts) wakes the loop, and the 5-minute timer catches
 * a missed wake. So start has nothing to do. Without a runner here every question answered 503 model_down (task F8,
 * esad 14 Dec 2026). A tap's next turn (config/ask.yaml, tap_next_turn) is not run from the Worker: the switch is off.
 */
export const loopAsks: AskRunner = { start: async () => undefined };
