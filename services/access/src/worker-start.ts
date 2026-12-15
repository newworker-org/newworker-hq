// How the access service starts on a Cloudflare Worker. The Worker's entry is src/worker.ts,
// which may export nothing but the handler. The Node entry is src/server.ts; both build the
// same app (src/app.ts) from a platform.
//
// A Worker has no moment of "start" before its first request. So the first request of each
// copy of the Worker does what src/server.ts does before it listens, and every request waits
// for it:
//   - the settings are read (src/settings.ts). A setting that is not safe, such as
//     DEV_SIGN_IN_EMAIL with HQ_ENV=production, means this copy never serves anything
//   - the HYPERDRIVE, ASSETS and FILES (R2) bindings must be there. HYPERDRIVE_GUEST (the
//     hq_guest login, for the share link's two calls) may be missing: then those two calls
//     answer 500 and the log says why once
//   - the database login must be hq_access (checkLogin), never the owner. A database that
//     does not answer is asked again on the next request
// Until it has started, every request gets 503 and a plain line. Why is written to the log,
// not to the page: the page is the same for everyone who reaches the address.

import type { ExecutionContext } from "hono";
import { buildApp } from "./app.js";
import { createData } from "./data/index.js";
import type { IdentityConfig } from "./identity/config.js";
import { mailFromSettings } from "./mail/index.js";
import type { DbPool } from "./platform/types.js";
import { bindingWake, type WakeBinding } from "./platform/wake.js";
import {
  type AssetsBinding,
  type HyperdriveBinding,
  type R2BucketBinding,
  workerPlatform,
} from "./platform/worker.js";
import type { HouseRules } from "./rules/house.js";
import { readSerperKey, type WebSearchConfig } from "./search/config-text.js";
import { readMailSettings, readSettings, SettingsError } from "./settings.js";
import type { Team } from "./teams.js";
import type { ResearchConfig } from "./work/research-config-text.js";
import type { RiskyAreas } from "./work/risky-areas-text.js";
import type { ThingsConfig } from "./work/things-config-text.js";

export type WorkerEnv = {
  HYPERDRIVE?: HyperdriveBinding;
  HYPERDRIVE_GUEST?: HyperdriveBinding;
  ASSETS?: AssetsBinding;
  FILES?: R2BucketBinding;
  /** The bucket of a Brain's copies (plan 3, task U2.1). Missing: no copy can be made, and the danger acts wait. */
  COPIES?: R2BucketBinding;
  /** The press wake's two service bindings: hq-work and hq-record (wrangler.jsonc, "services"). */
  WORK_WAKE?: WakeBinding;
  RECORD_WAKE?: WakeBinding;
  [name: string]: unknown;
};

/** "Bu mu?"'s two files, read from their bundled text by src/worker.ts. */
export type WorkerIdentity = { config: IdentityConfig; web: WebSearchConfig };

/** What Cloudflare passes as the third argument of fetch: work that may go on after the reply. */
export type ExecutionContextLike = ExecutionContext;

/** A started copy: its request handler, and the wake timer's one run. */
type Started = {
  handle: (request: Request, ctx?: ExecutionContextLike) => Response | Promise<Response>;
  timer: () => Promise<void>;
};

/** Why this copy does not serve. "final": asking again cannot help (a setting is wrong). */
class NotStarted extends Error {
  constructor(
    message: string,
    readonly final: boolean,
  ) {
    super(message);
  }
}

export const NOT_STARTED_TEXT =
  "The HQ is not running. The reason is in the Worker's log on Cloudflare.";

/** Only the plain text values of the environment are settings; bindings are objects. */
function textValues(env: WorkerEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (typeof value === "string") out[name] = value;
  }
  return out;
}

async function start(
  env: WorkerEnv,
  log: (line: string) => void,
  pool?: (hyperdrive: HyperdriveBinding) => DbPool,
  teams?: Team[],
  guestPool?: (hyperdrive: HyperdriveBinding) => DbPool,
  monthZone?: string,
  stuckMinutes?: number,
  identity?: WorkerIdentity,
  research?: ResearchConfig,
  houseRules?: HouseRules,
  things?: ThingsConfig,
  riskyAreas?: RiskyAreas,
): Promise<Started> {
  let settings: ReturnType<typeof readSettings>;
  try {
    settings = readSettings(textValues(env));
  } catch (cause) {
    if (cause instanceof SettingsError) throw new NotStarted(cause.message, true);
    throw cause;
  }
  const hyperdrive = env.HYPERDRIVE;
  if (!hyperdrive || typeof hyperdrive.connectionString !== "string") {
    throw new NotStarted("The HYPERDRIVE binding is missing. See wrangler.jsonc.", true);
  }
  const assets = env.ASSETS;
  if (!assets || typeof assets.fetch !== "function") {
    throw new NotStarted("The ASSETS binding is missing. See wrangler.jsonc.", true);
  }
  const files = env.FILES;
  if (!files || typeof files.put !== "function") {
    throw new NotStarted("The FILES binding (the R2 bucket) is missing. See wrangler.jsonc.", true);
  }
  // The copies' bucket (plan 3, U2.1). Missing: GET copies says store false, and no copy or danger act starts.
  const copies = env.COPIES && typeof env.COPIES.put === "function" ? env.COPIES : undefined;
  const wake = bindingWake({ loop: env.WORK_WAKE, reader: env.RECORD_WAKE }, log);
  const guest = env.HYPERDRIVE_GUEST;
  const guestHyperdrive = guest && typeof guest.connectionString === "string" ? guest : undefined;
  const platform = workerPlatform({
    settings,
    hyperdrive,
    assets,
    files,
    ...(copies ? { copies } : {}),
    log,
    ...(pool ? { pool: pool(hyperdrive) } : {}),
    ...(guestHyperdrive ? { guestHyperdrive } : {}),
    ...(guestHyperdrive && guestPool ? { guestPool: guestPool(guestHyperdrive) } : {}),
    ...(teams ? { teams } : {}),
    ...(monthZone ? { monthZone } : {}),
    ...(stuckMinutes ? { stuckMinutes } : {}),
    ...(research ? { research } : {}),
    wake,
  });
  if (identity) {
    // "Bu mu?" searches only when the Worker has HQ_SERPER_KEY (a secret); without it, it reads the site given.
    const serperKey = readSerperKey(textValues(env));
    platform.identity = {
      config: identity.config,
      search: serperKey === null ? null : { web: identity.web, serperKey },
    };
  }
  // The mail sender (task C2.1): MAIL_API_KEY and MAIL_FROM are Worker secrets; without them mail is held.
  platform.mail = mailFromSettings(readMailSettings(textValues(env)), log);
  if (houseRules) platform.houseRules = houseRules;
  if (things) platform.things = things;
  if (riskyAreas) platform.riskyAreas = riskyAreas;
  const data = createData(platform.db);
  try {
    const login = await data.checkLogin();
    log(`database login: ${login}`);
    if (!guestHyperdrive) {
      log(
        "no HYPERDRIVE_GUEST binding: the share link's two calls answer 500. See wrangler.jsonc.",
      );
    }
  } catch (cause) {
    throw new NotStarted(cause instanceof Error ? cause.message : String(cause), false);
  }
  const sign = settings.access
    ? `sign-in by Cloudflare Access, team ${settings.access.teamDomain}`
    : "no sign-in is configured: every call but /api/health answers 401";
  log(`access service on a Worker (${settings.env}); ${sign}`);
  const app = buildApp(platform);
  return {
    // The execution context goes to the app, so the press wake runs after the reply (waitUntil) and never holds it.
    handle: (request, ctx) => app.fetch(request, undefined, ctx),
    timer: async () => {
      let due: Awaited<ReturnType<typeof data.dueWork>>;
      try {
        due = await data.dueWork();
      } catch (cause) {
        log(
          `wake timer: the database did not answer: ${cause instanceof Error ? cause.name : "error"}`,
        );
        return;
      }
      if (due.loop) log("wake timer: the worker loop has work");
      if (due.reader) log("wake timer: the file reader has work");
      await Promise.all([
        due.loop ? wake.loop() : undefined,
        due.reader ? wake.reader() : undefined,
      ]);
    },
  };
}

/**
 * The Worker. "pool" and "log" are for tests: a test hands in its own database and reads the
 * log. Cloudflare uses the one in src/worker.ts.
 */
export function accessWorker(
  options: {
    log?: (line: string) => void;
    pool?: (hyperdrive: HyperdriveBinding) => DbPool;
    /** The guest's database, for tests, as "pool" is: made from HYPERDRIVE_GUEST when it is there. */
    guestPool?: (hyperdrive: HyperdriveBinding) => DbPool;
    /** config/teams.yaml, read by src/worker.ts (the Worker reads no files). */
    teams?: Team[];
    /** config/packages.yaml's month_time_zone, read by src/worker.ts as text. */
    monthZone?: string;
    /** config/teams.yaml's stuck_minutes, read by src/worker.ts as text. */
    stuckMinutes?: number;
    /** config/identity.yaml and config/web-search.yaml, read by src/worker.ts as text ("Bu mu?"). */
    identity?: WorkerIdentity;
    /** config/research.yaml, read by src/worker.ts as text (the plan line, R3.2). */
    research?: ResearchConfig;
    /** Kurallar's house values, read by src/worker.ts as text. */
    houseRules?: HouseRules;
    /** config/things.yaml, read by src/worker.ts as text (which things get a ball, T8-4). */
    things?: ThingsConfig;
    /** risky_areas of config/sorter.yaml, read by src/worker.ts as text (the Map's attention, B-S5). */
    riskyAreas?: RiskyAreas;
  } = {},
) {
  const log = options.log ?? ((line: string) => console.log(line));
  let starting: Promise<Started> | null = null;
  let refused: string | null = null;

  /** This copy, started once; null when it does not serve (yet). */
  async function started(env: WorkerEnv): Promise<Started | null> {
    if (refused !== null) return null;
    starting ??= start(
      env,
      log,
      options.pool,
      options.teams,
      options.guestPool,
      options.monthZone,
      options.stuckMinutes,
      options.identity,
      options.research,
      options.houseRules,
      options.things,
      options.riskyAreas,
    );
    try {
      return await starting;
    } catch (cause) {
      const why = cause instanceof Error ? cause.message : String(cause);
      if (cause instanceof NotStarted && cause.final) {
        if (refused === null) log(`The access service will not start. ${why}`);
        refused = why;
      } else {
        log(`The access service could not start yet, and will try again: ${why}`);
        starting = null;
      }
      return null;
    }
  }

  return {
    async fetch(request: Request, env: WorkerEnv, ctx?: ExecutionContextLike): Promise<Response> {
      const copy = await started(env);
      return copy ? copy.handle(request, ctx) : notRunning();
    },

    /**
     * The wake timer (wrangler.jsonc, "triggers"; task G7E): wakes the loop or the file reader when the database holds
     * work for it that is due or running. A press may have been missed, or the work was made by the other side (a
     * file read makes the loop's next task) or by time (a task's wake_at). Never fails: what went wrong is logged.
     */
    async scheduled(_controller: unknown, env: WorkerEnv): Promise<void> {
      const copy = await started(env);
      if (copy) await copy.timer();
    },
  };
}

function notRunning(): Response {
  return new Response(NOT_STARTED_TEXT, {
    status: 503,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
