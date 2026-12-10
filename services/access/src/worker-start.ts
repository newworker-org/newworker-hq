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

import { buildApp } from "./app.js";
import { createData } from "./data/index.js";
import type { DbPool } from "./platform/types.js";
import {
  type AssetsBinding,
  type HyperdriveBinding,
  type R2BucketBinding,
  workerPlatform,
} from "./platform/worker.js";
import { readSettings, SettingsError } from "./settings.js";
import type { Team } from "./teams.js";

export type WorkerEnv = {
  HYPERDRIVE?: HyperdriveBinding;
  HYPERDRIVE_GUEST?: HyperdriveBinding;
  ASSETS?: AssetsBinding;
  FILES?: R2BucketBinding;
  [name: string]: unknown;
};

type Handler = (request: Request) => Response | Promise<Response>;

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
): Promise<Handler> {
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
  const guest = env.HYPERDRIVE_GUEST;
  const guestHyperdrive = guest && typeof guest.connectionString === "string" ? guest : undefined;
  const platform = workerPlatform({
    settings,
    hyperdrive,
    assets,
    files,
    log,
    ...(pool ? { pool: pool(hyperdrive) } : {}),
    ...(guestHyperdrive ? { guestHyperdrive } : {}),
    ...(guestHyperdrive && guestPool ? { guestPool: guestPool(guestHyperdrive) } : {}),
    ...(teams ? { teams } : {}),
    ...(monthZone ? { monthZone } : {}),
    ...(stuckMinutes ? { stuckMinutes } : {}),
  });
  try {
    const login = await createData(platform.db).checkLogin();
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
  return (request) => app.fetch(request);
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
  } = {},
) {
  const log = options.log ?? ((line: string) => console.log(line));
  let starting: Promise<Handler> | null = null;
  let refused: string | null = null;

  return {
    async fetch(request: Request, env: WorkerEnv): Promise<Response> {
      if (refused !== null) return notRunning();
      starting ??= start(
        env,
        log,
        options.pool,
        options.teams,
        options.guestPool,
        options.monthZone,
        options.stuckMinutes,
      );
      let handler: Handler;
      try {
        handler = await starting;
      } catch (cause) {
        const why = cause instanceof Error ? cause.message : String(cause);
        if (cause instanceof NotStarted && cause.final) {
          if (refused === null) log(`The access service will not start. ${why}`);
          refused = why;
        } else {
          log(`The access service could not start yet, and will try again: ${why}`);
          starting = null;
        }
        return notRunning();
      }
      return handler(request);
    },
  };
}

function notRunning(): Response {
  return new Response(NOT_STARTED_TEXT, {
    status: 503,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
