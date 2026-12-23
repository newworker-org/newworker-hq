// How the Worker hq-record keeps the record service's container running. The Worker's entry is
// host.ts, which may export only its handler and its Durable Object class; the rest is here.
//
// Cloudflare starts a container only through a Durable Object, and stops it a while after
// that Durable Object last heard from anyone (developers.cloudflare.com/containers/api/
// durable-object-container/, read 2026-11-27). The runner inside takes its work from the
// database, so nobody ever calls it. Instead a Cron Trigger calls each of three Durable Objects every
// few minutes (the schedule is in wrangler.jsonc), and so does the access Worker (task G7E): after
// a person's change that makes a file task, and on its own 5-minute timer while the database holds
// a due or running file task. The Durable Object starts the container when
// it is not running, and sets how long it may stay up without a call (RECORD_AWAKE_MINUTES).
// As long as that is longer than the time between two calls, the runner never stops.
//
// This Worker has no address: no route and no workers.dev name. Its fetch handler is reached only
// through the access Worker's service binding, and carries nothing but "wake". The runner never
// talks to the access service, and is never told what to do: it reads the database (CLAUDE.md, rule 1).
// The runner's settings reach the container as its environment when it starts: the secrets
// from this Worker's own secrets, set by the deploy, the rest from wrangler.jsonc. Nothing
// is baked into the image.

/** What the runner is given, and nothing else of this Worker's environment. */
export const RUNNER_SETTINGS = [
  "RECORD_DATABASE_URL",
  "R2_ENDPOINT",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET",
  "HQ_ENV",
  "HQ_WORKERS_DIR",
  "HQ_READ_TIMEOUT_SECONDS",
  "HQ_READ_MEMORY_MB",
  "HQ_RECORD_LEASE_SECONDS",
  "HQ_RECORD_MAX_ATTEMPTS",
  "HQ_RECORD_POLL_SECONDS",
  "HQ_RECORD_WORKERS",
] as const;

/** Of these, the runner does not start without the first six (settings.py). */
const NEEDED = RUNNER_SETTINGS.slice(0, 6);

/** The longest Cloudflare allows: 6 hours. */
const MOST_AWAKE_MINUTES = 360;

/** The parts of the container API this Worker uses (ctx.container). */
export type ContainerLike = {
  readonly running: boolean;
  start(options: { env: Record<string, string>; enableInternet: boolean }): void;
  setInactivityTimeout(durationMs: number): Promise<void>;
  signal(signo: number): void;
};

export type StateLike = { readonly container?: ContainerLike };

export type HostEnv = {
  RECORD_RUNNER: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(url: string): Promise<Response> };
  };
  [name: string]: unknown;
};

/** The runner's environment, from this Worker's. Stops when a needed one is missing. */
export function runnerEnv(env: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of RUNNER_SETTINGS) {
    const value = env[name];
    if (typeof value === "string" && value.trim() !== "") out[name] = value;
  }
  const missing = NEEDED.filter((name) => !(name in out));
  if (missing.length > 0) {
    throw new Error(
      `The file reader was not started: ${missing.join(", ")} not set on the Worker hq-record ` +
        "(the deploy sets them, docs/deploy.md).",
    );
  }
  return out;
}

/** RECORD_AWAKE_MINUTES as milliseconds. */
export function awakeMs(env: Record<string, unknown>): number {
  const raw = env.RECORD_AWAKE_MINUTES;
  const minutes = typeof raw === "string" ? Number(raw) : Number.NaN;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MOST_AWAKE_MINUTES) {
    throw new Error(
      `RECORD_AWAKE_MINUTES must be a whole number of minutes from 1 to ${MOST_AWAKE_MINUTES}.`,
    );
  }
  return minutes * 60_000;
}

/** HQ_PAUSED "on": no container is started, and a running one is stopped (docs/deploy.md, "The pause"). */
export function isPaused(env: Record<string, unknown>): boolean {
  return env.HQ_PAUSED === "on";
}

/** Starts the runner when it is not running, and keeps it up for the next while. Paused: stops it instead. */
export async function keepRunning(
  state: StateLike,
  env: Record<string, unknown>,
  workers?: string,
): Promise<"started" | "running" | "paused"> {
  const container = state.container;
  if (!container) throw new Error("This Durable Object has no container (wrangler.jsonc).");
  if (isPaused(env)) {
    // SIGTERM: the runner ends by itself. Each later call asks again while it still runs.
    if (container.running) container.signal(15);
    return "paused";
  }
  const awake = awakeMs(env);
  let did: "started" | "running" = "running";
  if (!container.running) {
    // The runner needs the Internet: the database (Neon) and R2 are reached by address.
    const own = workers ? { ...env, HQ_RECORD_WORKERS: workers } : env;
    container.start({ env: runnerEnv(own), enableInternet: true });
    did = "started";
  }
  // Set on every call: a new copy of this Durable Object (after a deploy) starts without it.
  await container.setInactivityTimeout(awake);
  return did;
}

/**
 * The three Durable Objects, one for each container, and whose tasks each runner takes
 * (HQ_RECORD_WORKERS). One takes both kinds. The fetcher keeps its pace for each site in one
 * process, so only that one fetches; the others read files only (docs/deploy.md).
 */
export const RUNNERS = [
  { name: "runner", workers: "parser,fetcher" },
  { name: "runner-2", workers: "parser" },
  { name: "runner-3", workers: "parser" },
] as const;

/** The first runner's name. */
export const RUNNER_NAME = RUNNERS[0].name;

/** Asks each of the three Durable Objects, whatever the others answer; then raises the first failure. */
export async function keepAll(env: HostEnv): Promise<void> {
  const answers = await Promise.allSettled(
    RUNNERS.map(async ({ name, workers }) => {
      const runner = env.RECORD_RUNNER.get(env.RECORD_RUNNER.idFromName(name));
      const answer = await runner.fetch(`https://record-runner/keep?workers=${workers}`);
      if (!answer.ok)
        throw new Error(`The file reader ${name} could not be kept running (${answer.status}).`);
    }),
  );
  const failed = answers.find((a): a is PromiseRejectedResult => a.status === "rejected");
  if (failed) throw failed.reason;
}
