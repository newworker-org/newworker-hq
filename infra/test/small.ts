// The small version of the test copy (docs/test-copy.md): the app without a container, for an account without Workers
// Paid. The same service answers, inside the one Durable Object, because Cloudflare gives an object 30 seconds of work for
// a request on every plan and a plain free Worker only 10 milliseconds.
//
// The door in front (door.ts) and the gate for sessions (sessions.ts) are the same. What is missing: the worker loop and
// the runs of the teams, which need a container and keys, and a store for files. Mails go to one mailbox (mail-out.ts).

import pg from "pg";
import { buildApp } from "../../services/access/src/app.js";
import type { RunOffer } from "../../services/access/src/customer/run-order.js";
import { createData } from "../../services/access/src/data/index.js";
import { workerMail } from "../../services/access/src/mail/worker.js";
import type { DbPool, Platform } from "../../services/access/src/platform/types.js";
import {
  type AssetsBinding,
  type R2BucketBinding,
  workerPlatform,
} from "../../services/access/src/platform/worker.js";
import { readSettings } from "../../services/access/src/settings.js";
import { type MailEnv, mailOut } from "./mail-out.js";
import { type SessionStore, withSession } from "./sessions.js";

type SmallEnv = MailEnv & { ASSETS?: AssetsBinding; [name: string]: unknown };
type Answer = (request: Request) => Response | Promise<Response>;

const log = (line: string) => console.log(line);
function need(env: SmallEnv, name: string): string {
  const value = env[name];
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${name} not set`);
  return value;
}

/** An object may keep its connections between requests, unlike a plain Worker. It may hold six at once, mails included. */
function pool(url: string, max: number): DbPool {
  const made = new pg.Pool({
    ...{ connectionString: url, max },
    ...{ idleTimeoutMillis: 10_000, connectionTimeoutMillis: 15_000 },
  });
  made.on("error", (cause) => log(`database connection lost: ${cause.message}`));
  return made;
}

/** Nothing is kept here: every file is "not there", and none is taken. */
const noFile = () => Promise.reject(new Error("The small version keeps no files."));
const NO_FILES: R2BucketBinding = {
  get: async () => null,
  head: async () => null,
  delete: async () => undefined,
  ...{ put: noFile, createMultipartUpload: noFile },
  resumeMultipartUpload: () => ({ uploadPart: noFile, complete: noFile, abort: noFile }),
};

/** The service of src/server.ts, as far as the customer's pages need it. */
export function smallPlatform(env: SmallEnv): Platform {
  if (!env.ASSETS) throw new Error("The ASSETS binding is missing (wrangler.small.jsonc).");
  const text = Object.entries(env).filter((e): e is [string, string] => typeof e[1] === "string");
  // No key ever comes here, so nothing can spend: the pages say that no run can start.
  const offer = JSON.parse(need(env, "RUN_OFFER")) as RunOffer;
  const platform = workerPlatform({
    settings: readSettings(Object.fromEntries(text)),
    hyperdrive: { connectionString: need(env, "ACCESS_DATABASE_URL") },
    pool: pool(need(env, "ACCESS_DATABASE_URL"), 2),
    ...{ assets: env.ASSETS, files: NO_FILES, log },
  });
  platform.hubDb = pool(need(env, "HUB_DATABASE_URL"), 3);
  platform.asks = null;
  platform.caseRuns = { ...offer, missing: "The small version has no keys." };
  platform.mail = workerMail("http://mail/", (url, init) => mailOut(new Request(url, init), env));
  return platform;
}

/** Starts once. When the database does not answer, the next request tries again. */
let service: Promise<Answer> | null = null;
async function start(env: SmallEnv): Promise<Answer> {
  const platform = smallPlatform(env);
  log(`database login: ${await createData(platform.db).checkLogin()}`);
  const app = buildApp(platform);
  return (request) => app.fetch(request);
}
async function answer(env: SmallEnv, request: Request): Promise<Response> {
  service ??= start(env);
  let ready: Answer;
  try {
    ready = await service;
  } catch (cause) {
    service = null;
    log(`not started: ${cause instanceof Error ? cause.message : "no reason"}`);
    return new Response("The test copy is still starting. Open the page again in a minute.", {
      status: 503,
    });
  }
  return ready(request);
}

/** The one Durable Object ("main"). */
export class SmallCopy {
  constructor(
    private readonly state: { readonly storage: SessionStore },
    private readonly env: SmallEnv,
  ) {}
  fetch(request: Request): Promise<Response> {
    return withSession(this.state.storage, request, Date.now, () => answer(this.env, request));
  }
}
export { default } from "./host.js";
