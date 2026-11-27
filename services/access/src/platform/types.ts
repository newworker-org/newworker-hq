// What differs between a laptop (Node) and the later host (a Cloudflare Worker with Hyperdrive).
// The app is built from these interfaces only. Node versions are in ./node.ts. A Worker version
// comes with the deploy task (X1 on docs/board.md).
//
// Nothing in this file may import a Node module: src/app.ts imports it.

import type Anthropic from "@anthropic-ai/sdk";
import type { JWTVerifyGetKey } from "jose";
import type { Settings } from "../settings.js";

/** One connection taken from the pool. "pg" gives exactly this shape. */
export interface DbClient {
  query<R = Record<string, unknown>>(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: R[]; rowCount: number | null; command: string }>;
  /** Hand the connection back. "true" closes it instead, when it may be in a bad state. */
  release(destroy?: boolean): void;
}

/** The database pool. On a laptop a "pg" pool, on the host a "pg" pool through Hyperdrive. */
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

/** One request to the model provider, as the Messages API takes it, without streaming. */
export type ModelRequest = Anthropic.MessageCreateParamsNonStreaming;

/**
 * The model provider. Only the money wrapper (src/model/) holds one and calls it. The real one
 * is src/model/anthropic.ts, on the official SDK, which uses fetch only and so runs on a Worker
 * too. Tests hand in a fake. Nothing else in the service may call a provider.
 */
export interface ModelProvider {
  /** The input tokens of a request, counted by the provider. Costs nothing and writes no step. */
  countTokens(request: ModelRequest): Promise<number>;
  /** One call. A refusal or a fault of the provider is thrown. */
  create(request: ModelRequest): Promise<Anthropic.Message>;
}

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

export interface Platform {
  settings: Settings;
  /** The pool that signs in as hq_access (ACCESS_DATABASE_URL). Never the owner. */
  db: DbPool;
  clock: Clock;
  crypto: Crypto;
  /** Null when Cloudflare Access is not configured. */
  accessKeys: AccessKeys | null;
  assets: Assets;
  /** One line for the service's log. Never a token, a cookie or a password. */
  log: (line: string) => void;
}
