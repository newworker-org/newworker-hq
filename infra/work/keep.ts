// How the Worker hq-work keeps the worker loop's container running. The Worker's entry is
// host.ts, which exports only its handler, its Durable Object class and its two doors; the rest
// is here and in files-gate.ts and keep-door.ts.
//
// Cloudflare starts a container only through a Durable Object, and stops it a while after that
// Durable Object last heard from anyone (developers.cloudflare.com/containers/api/
// durable-object-container/, read 2026-12-08). The loop inside takes its work from the
// database, so nobody calls it. Instead three things call the one Durable Object "main": the
// Cron Trigger (wrangler.jsonc: all hours while testing), the access Worker (task G7E: after a
// person's change that makes work, and its own 5-minute timer when the database holds due or
// running work), and the loop itself while a task runs (the keep door). Each call starts the
// container when it is not running, and keeps it up for WORK_AWAKE_MINUTES more. With no call
// for that long, the container stops: the loop sleeps until the next call.
//
// The container reaches this Worker through two addresses that never leave Cloudflare: HTTP to
// files.hq-work.internal goes to the file gate (R2 through this Worker's own binding), and HTTP
// to keep.hq-work.internal to the keep door. Both are set with interceptOutboundHttp right
// after the start, and last until the container stops.
//
// The loop's settings reach the container as its environment when it starts: the secrets from
// this Worker's own secrets, set by the deploy, the rest from wrangler.jsonc. Nothing is baked
// into the image, and nothing else of this Worker's environment is passed.

/** What the loop is given, and nothing else of this Worker's environment. */
export const LOOP_SETTINGS = [
  "ACCESS_DATABASE_URL",
  "ANTHROPIC_API_KEY",
  "HQ_SERPER_KEY",
  "HQ_WORK_SLOTS",
  // Thread J (10 Dec 2026): the key fallback. The file gate did not connect on production, so the loop keeps its
  // files in R2 with its own key when these four are set (services/access/src/platform/r2-keys.ts).
  "R2_ENDPOINT",
  "R2_BUCKET",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
] as const;

/** Of these, the loop does not start without the first. Without a model key it starts, and says why. */
const NEEDED = LOOP_SETTINGS.slice(0, 1);

/** The two doors, as the container reaches them. Only http:// and .internal (G7C refuses others). */
export const FILES_HOST = "files.hq-work.internal";
export const KEEP_HOST = "keep.hq-work.internal";

/** The one Durable Object that owns the container. */
export const LOOP_NAME = "main";

/** The longest Cloudflare allows: 6 hours. */
const MOST_AWAKE_MINUTES = 360;

/** A Worker entrypoint the container's HTTP is sent to (ctx.exports.X(...)). */
export type FetcherLike = { fetch(request: Request): Promise<Response> };

/** The parts of the container API this Worker uses (ctx.container). */
export type ContainerLike = {
  readonly running: boolean;
  start(options: { env: Record<string, string>; enableInternet: boolean }): void;
  setInactivityTimeout(durationMs: number): Promise<void>;
  interceptOutboundHttp(addr: string, binding: FetcherLike): Promise<void>;
  signal(signo: number): void;
};

export type StateLike = { readonly container?: ContainerLike };

/** Where the container's two doors lead: made only when the container is started. */
export type Gates = () => { files: FetcherLike; keep: FetcherLike };

export type LoopNamespace = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(url: string): Promise<Response> };
};

/** The loop's environment, from this Worker's. Stops when a needed one is missing. */
export function loopEnv(env: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of LOOP_SETTINGS) {
    const value = env[name];
    if (typeof value === "string" && value.trim() !== "") out[name] = value;
  }
  const missing = NEEDED.filter((name) => !(name in out));
  if (missing.length > 0) {
    throw new Error(
      `The worker loop was not started: ${missing.join(", ")} not set on the Worker hq-work ` +
        "(the deploy sets it, docs/deploy.md).",
    );
  }
  return out;
}

/** WORK_AWAKE_MINUTES as milliseconds. */
export function awakeMs(env: Record<string, unknown>): number {
  const raw = env.WORK_AWAKE_MINUTES;
  const minutes = typeof raw === "string" ? Number(raw) : Number.NaN;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MOST_AWAKE_MINUTES) {
    throw new Error(
      `WORK_AWAKE_MINUTES must be a whole number of minutes from 1 to ${MOST_AWAKE_MINUTES}.`,
    );
  }
  return minutes * 60_000;
}

/** Starts the loop when it is not running, and keeps it up for the next while. */
export async function keepRunning(
  state: StateLike,
  env: Record<string, unknown>,
  gates: Gates,
): Promise<"started" | "running"> {
  const container = state.container;
  if (!container) throw new Error("This Durable Object has no container (wrangler.jsonc).");
  const awake = awakeMs(env);
  let did: "started" | "running" = "running";
  if (!container.running) {
    // The loop needs the Internet: the database (Neon), the model and web search are reached
    // by address. Its files and its keep call go to the two intercepted addresses instead.
    // Thread J: with its own R2 key the loop keeps its files in R2 itself (r2-keys.ts), so the file gate is neither
    // named nor set up: its intercept did not connect on production (10 Dec 2026).
    const settings = loopEnv(env);
    const ownKey = "R2_ACCESS_KEY_ID" in settings;
    container.start({
      env: {
        ...settings,
        ...(ownKey ? {} : { HQ_FILES_URL: `http://${FILES_HOST}` }),
        HQ_WORK_KEEP_URL: `http://${KEEP_HOST}`,
      },
      enableInternet: true,
    });
    const doors = gates();
    try {
      if (!ownKey) await container.interceptOutboundHttp(FILES_HOST, doors.files);
      await container.interceptOutboundHttp(KEEP_HOST, doors.keep);
    } catch (cause) {
      // Without its two doors the loop cannot keep a file, and a later call would only see it
      // running. So it is stopped (SIGTERM: the loop gives its tasks back within 30 s, never
      // destroy()), and the next call starts it again with both doors.
      container.signal(15);
      throw cause;
    }
    did = "started";
  }
  // Set on every call: a new copy of this Durable Object (after a deploy) starts without it.
  await container.setInactivityTimeout(awake);
  return did;
}

/**
 * Runs the calls given to it one after the other, never two at once. A Durable Object takes a second request while
 * the first waits (for the container's doors), so a press and the timer at the same moment could both see the
 * container stopped and start it twice. Through this the second waits, and then sees it running.
 */
export function oneAtATime(): <T>(run: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(run: () => Promise<T>): Promise<T> => {
    const next = last.then(run);
    last = next.catch(() => undefined);
    return next;
  };
}

/** Asks the one Durable Object to keep the loop up. Throws on an answer that is not 2xx. */
export async function keepLoop(loop: LoopNamespace): Promise<void> {
  const answer = await loop.get(loop.idFromName(LOOP_NAME)).fetch("https://work-loop/keep");
  if (!answer.ok) throw new Error(`The worker loop could not be kept running (${answer.status}).`);
}
