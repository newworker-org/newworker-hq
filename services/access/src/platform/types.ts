// What differs between a laptop (Node) and the later host (a Cloudflare Worker with Hyperdrive).
// The app is built from these interfaces only. Node versions are in ./node.ts, Worker versions
// in ./worker.ts.
//
// Nothing in this file may import a Node module: src/app.ts imports it.

import type { JWTVerifyGetKey } from "jose";
import type { RunsHere } from "../customer/run-page.js";
import type { IdentityConfig } from "../identity/config.js";
import type { Mail } from "../mail/types.js";
import type { HouseRules } from "../rules/house.js";
import type { WebSearchConfig } from "../search/config-text.js";
import type { Settings } from "../settings.js";
import type { Team } from "../teams.js";
import type { ResearchConfig } from "../work/research-config-text.js";
import type { ThingsConfig } from "../work/things-config-text.js";
import type { Wake } from "./wake.js";

/** One connection taken from the pool. "pg" gives exactly this shape. */
export interface DbClient {
  query<R = Record<string, unknown>>(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: R[]; rowCount: number | null; command: string }>;
  /** Hand the connection back. "true" closes it instead, when it may be in a bad state. */
  release(destroy?: boolean): void;
}

/** The database pool. On a laptop a "pg" pool, on a Worker one "pg" client per piece of work through Hyperdrive. */
export interface DbPool {
  connect(): Promise<DbClient>;
}

export interface Clock {
  now(): Date;
}

export interface Crypto {
  /** A new random token for a cookie: 32 random bytes, in base64url. */
  randomToken(): string;
  /** The SHA-256 of a text, as 64 small hex letters. */
  sha256Hex(text: string): Promise<string>;
  /** The SHA-256 of a stream, read once piece by piece (never held whole), as 64 small hex letters. */
  sha256Stream(body: ReadableStream<Uint8Array>): Promise<string>;
}

/**
 * The built HQ page (apps/hq/dist). "path" is the address's path, for example "/assets/app.js".
 * Answers null when there is no such file. Never reads outside the folder of the built page.
 */
export interface Assets {
  get(path: string): Promise<Response | null>;
}

/**
 * Where the public keys of Cloudflare Access come from. In production: the team's own address,
 * kept for a while. In tests: a key pair made in the test. Never the network in tests.
 */
export type AccessKeys = JWTVerifyGetKey;

/**
 * Where kept files go: a folder on a laptop (STORAGE_DIR, folderStore in ./node.ts), the R2
 * bucket on the Worker (the FILES binding, r2Store in ./worker.ts). Keys follow
 * src/storage-keys.ts, and both refuse a key that is not plain before anything is written.
 * "pnpm file:keep" keeps files today; the upload route will use Platform.files.
 */
/** A part whose body was shorter or longer than it was announced: nothing was kept. */
export class WrongLength extends Error {
  constructor(message = "The body is not as long as it was said to be.") {
    super(message);
    this.name = "WrongLength";
  }
}

export interface FileStore {
  /**
   * Keeps `body`, which is `bytes` long, under `key`: whole or not at all. A body of another
   * length is refused and nothing is kept.
   */
  put(key: string, body: ReadableStream<Uint8Array>, bytes: number): Promise<void>;

  /**
   * A file in parts (docs/contracts/intake.md, "Upload in parts"). `startParts` opens one under
   * `key` and keeps `claimSha256` (the browser's hash, lower-case hex) with the object where the
   * record service can read it (R2 custom metadata "sha256"; a laptop keeps none). Nothing is
   * visible under `key` until `finishParts`.
   */
  startParts(key: string, claimSha256: string): Promise<{ uploadId: string }>;
  /** One part, `bytes` long, streamed: never held whole. A body of another length keeps nothing. */
  putPart(
    key: string,
    uploadId: string,
    n: number,
    body: ReadableStream<Uint8Array>,
    bytes: number,
  ): Promise<{ etag: string }>;
  /** Joins the parts, in the order given, into the object under `key`. */
  finishParts(key: string, uploadId: string, parts: { n: number; etag: string }[]): Promise<void>;
  /** Throws the parts away. Asking again, or for an upload that is gone, is not an error. */
  abortParts(key: string, uploadId: string): Promise<void>;
  /** The size of the object under `key`, or null when there is none. */
  size(key: string): Promise<number | null>;
  /** Deletes the object under `key`. One that is not there is not an error. */
  remove(key: string): Promise<void>;
  /**
   * Task R1.1: the first `maxBytes` bytes of the object under `key` (all of it when shorter), or null when there is
   * none. Left out by a store that cannot read back (the file gate): then nothing kept is read.
   */
  read?(key: string, maxBytes: number): Promise<Uint8Array | null>;
  /**
   * The object under `key` as a stream with its size, never held whole, or null when there is none. Who asks reads the
   * body to its end or cancels it. Left out by the loop's stores, which hand no file to a browser.
   */
  open?(key: string): Promise<{ body: ReadableStream<Uint8Array>; bytes: number } | null>;
}

/** The first `maxBytes` bytes of a body; the rest is never read. */
export async function firstBytes(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error("Read at least one byte.");
  const out = new Uint8Array(maxBytes);
  let at = 0;
  const reader = body.getReader();
  try {
    while (at < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = Math.min(value.byteLength, maxBytes - at);
      out.set(value.subarray(0, take), at);
      at += take;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return out.slice(0, at);
}

/**
 * The model provider: only the money wrapper (src/model/) holds one and calls it. The shapes
 * are in src/model/provider.ts, so the provider's SDK is named nowhere outside src/model/.
 */
export type { ModelProvider, ModelRequest } from "../model/provider.js";

/** The parts of a worker's card (docs/contracts/worker.md) that the money wrapper reads. */
export type WorkerCard = {
  worker: string;
  /** Version 1 is the file in workers/. */
  version: number;
  /** The worker's own cap per run, in dollars, as plain decimal text. Null: no cap of its own. */
  budgetUsd: string | null;
  /** Keep the request and the reply in run_step.message. */
  keepMessages: boolean;
};

/** Where cards come from. On Node: the folder workers/. Null when a worker has no card. */
export interface Cards {
  get(worker: string): Promise<WorkerCard | null>;
}

/**
 * Runs the Answerer's task of one Ask, after POST ask has queued it (src/work/ask-runner.ts on Node). It answers
 * at once and runs on its own; the promise ends when the task has ended, for tests.
 */
export interface AskRunner {
  start(taskId: string): Promise<unknown>;
  /**
   * After a tap on a question back (task A3): adds the next turn if the switch tap_next_turn is on, and runs its
   * task. Only there when the switch is on: the route calls it when it exists, and does nothing more when not.
   */
  tapped?(brainId: string, answerId: string): Promise<unknown>;
}

export interface Platform {
  settings: Settings;
  /** The pool that signs in as hq_access (ACCESS_DATABASE_URL). Never the owner. */
  db: DbPool;
  /**
   * The pool that signs in as hq_guest (GUEST_DATABASE_URL): the only pool a request through a share link
   * uses (src/data/guest.ts). Missing: the two guest calls answer 500 server_error and log "no guest pool".
   */
  guestDb?: DbPool;
  /**
   * The pool that signs in as hq_customer (HUB_DATABASE_URL): the only pool a customer's request in the hub uses
   * (src/data/hub/tx.ts). Missing: every call of the hub answers 500 server_error and logs "no hub pool".
   */
  hubDb?: DbPool;
  clock: Clock;
  crypto: Crypto;
  /** Null when Cloudflare Access is not configured. */
  accessKeys: AccessKeys | null;
  assets: Assets;
  /** Kept files: the folder on Node, R2 on the Worker. */
  files: FileStore;
  /**
   * A Brain's copies (plan 3, task U2.1): the bucket hq-copies on the Worker (the COPIES binding, EU, locked 35 days),
   * the folder COPIES_DIR on Node. Never the store of kept files. Missing: no copy can be made, and no act that needs
   * one starts.
   */
  copies?: FileStore;
  /**
   * The folders the load never takes (config/exam-folders.yaml), as their names. The upload call
   * refuses a dropped path that holds one. Node reads the file; the Worker has the generated copy in
   * src/never-load-list.ts, which a test pins to the file.
   */
  neverLoad: readonly (readonly string[])[];
  /**
   * The mail sender (src/mail/, task C2.1): the real one when MAIL_API_KEY and MAIL_FROM are set, else one that
   * holds every mail and logs only "mail held: ...". Plain text; never the content of a Brain. Missing only in a test.
   */
  mail?: Mail;
  /** One line for the service's log. Never a token, a cookie or a password. */
  log: (line: string) => void;
  /**
   * Who runs an Ask's Answerer. Missing or null: no model key is set here (or, on the Worker, no runner is built
   * yet: the machine for it is task 2.4a), so POST ask answers 503 model_down and queues nothing.
   */
  asks?: AskRunner | null;
  /**
   * The teams of config/teams.yaml. Read from disk on Node; bundled into the Worker as text (src/worker.ts).
   * Missing only in a test that gives none, and then the two team calls answer 503 teams_not_loaded.
   */
  teams?: Team[];
  /**
   * Where a Brain's month turns: config/packages.yaml, month_time_zone (ruling P42). Read from disk on Node;
   * bundled into the Worker as text (src/worker.ts). Left out (a test): UTC.
   */
  monthZone?: string;
  /**
   * After how many minutes with no move an open job is stuck (config/teams.yaml, stuck_minutes). Read from disk on
   * Node; bundled into the Worker as text. Missing only in a test that gives none, and then POST /api/jobs/:id/retry
   * answers 503 teams_not_loaded.
   */
  stuckMinutes?: number;
  /**
   * The press wake (src/platform/wake.ts, task G7E): after a change that makes work, the Worker wakes the worker loop
   * and the file reader through its service bindings. Missing on Node and in tests: there the loop runs on its own.
   */
  wake?: Wake;
  /**
   * What an order for a run of a customer's team may ask for here (config/case-run.yaml), and what the program that works
   * on runs still misses. Left out where no such program is: then no run can be ordered from a screen.
   */
  caseRuns?: RunsHere;
  /** config/research.yaml (the plan line, R3.2). Missing: GET /api/research/plan answers 503 research_down. */
  research?: ResearchConfig;
  /**
   * Kurallar's house values (config/rules.yaml, budgets.yaml, packages.yaml, danger.yaml; src/rules/house.ts). Read
   * from disk on Node; bundled into the Worker as text. Missing: the two rules calls answer 503 rules_not_loaded.
   */
  houseRules?: HouseRules;
  /**
   * config/things.yaml: the signs that make a thing a subgroup, per Brain (page 8 part 3, T8-4). Read from disk on
   * Node; bundled into the Worker as text. Missing (a test that gives none): the Map shows every thing.
   */
  things?: ThingsConfig;
  /**
   * "Bu mu?" (task R3.1): config/identity.yaml, and the one search's engine when a serper key is set here
   * (config/web-search.yaml, HQ_SERPER_KEY). Missing: POST /api/identity answers 503 identity_down. With no key it reads
   * the site given and makes no search, so a name alone finds nothing.
   */
  identity?: {
    config: IdentityConfig;
    search: { web: WebSearchConfig; serperKey: string; totalNeeded?: boolean } | null;
    /** The fetch the site reads use: on Node one that refuses private addresses; in tests one with no network. */
    fetch?: typeof fetch;
  };
}
