// When the test copy's one container is up, and when it sleeps (docs/test-copy.md). The Worker's entry is host.ts.
//
// Awake costs money, so nothing keeps it up but a person who uses it or a job that runs:
//   - a visit starts it. A page that only asks for news (POLLS) does not, and does not count as use: else one forgotten
//     tab would keep it up for days
//   - while it is up, an alarm looks every 5 minutes. A job runs or waits: it stays. No job, and nobody used it for 15
//     minutes: it is asked to stop, and no alarm is set any more
//   - the customer's pages say themselves when they ask with nobody at them (UNATTENDED), and calendar programs ask by the
//     clock: neither wakes it, neither counts
//   - a job that hangs ends 6 hours after the last use. Work that comes due while it sleeps waits for the next visit
//
// Cloudflare never replaces a running container of this kind (scheduling policy "durable_object"). After a deploy the
// old one goes when a person opens a page and no job runs, so a deploy never cuts a job.
//
// Read on 2026-12-24: developers.cloudflare.com/containers/api/durable-object-container/ (start, inspect, signal,
// setInactivityTimeout) and .../containers/configuration/scheduling-policy/.

import type { SessionStore } from "./sessions.js";

/** The page and its API, and beside it the port that only this Worker can reach (HQ_BUSY_PORT, src/platform/busy.ts). */
const PAGE_PORT = 8787;
export const BUSY_PORT = 8788;

const MINUTE = 60_000;
const LOOK_EVERY = 5 * MINUTE;
const QUIET = 15 * MINUTE;
const LONGEST = 6 * 60 * MINUTE;
/** How long a stopped one may take: the loop gives its tasks back within 30 seconds. */
const LAST_WORDS = MINUTE;
const START_LIMIT = 40_000;
const SILENT_LOOKS = 3;

/** The size, measured on 24 Dec 2026: 1.7 GB at the peak, with four long pages open in the browser. */
const SIZE = "standard-1";

export type Port = { fetch(request: Request | string): Promise<Response> };
export type ContainerLike = {
  readonly running: boolean;
  readonly images: Record<string, string>;
  start(options: {
    image: string;
    instance: string;
    enableInternet: boolean;
    env: Record<string, string>;
    labels: Record<string, string>;
  }): void;
  inspect(): Promise<{ labels: Record<string, string> } | null>;
  signal(n: number): void;
  destroy(): Promise<void>;
  setInactivityTimeout(ms: number): Promise<void>;
  /** What the container asks at this address goes to a part of this Worker instead. Until it stops. */
  interceptOutboundHttp?(address: string, to: unknown): Promise<void>;
  getTcpPort(port: number): Port;
};
export type StateLike = {
  readonly container?: ContainerLike;
  /** The entrypoints of this Worker (entry.ts). */
  readonly exports?: { readonly MailOut?: unknown };
  readonly storage: SessionStore & {
    getAlarm(): Promise<number | null>;
    setAlarm(at: number): Promise<void>;
  };
};
type Env = Record<string, unknown>;
export type Tools = { now: () => number; wait: (ms: number) => Promise<void> };
export const TOOLS: Tools = {
  now: Date.now,
  wait: (ms) => new Promise((done) => setTimeout(done, ms)),
};

/** What the container is given, and nothing else of this Worker's environment. It does not start without NEEDED. */
const NEEDED = [
  ...["ACCESS_DATABASE_URL", "HQ_ENV"],
  // The word that no paid call may be made without a money limit in the database.
  "HQ_TOTAL_NEEDED",
];
const SETTINGS = [
  ...[...NEEDED, "ANTHROPIC_API_KEY", "PARALLEL_API_KEY", "HQ_WORK_SLOTS"],
  // The customer's hub: without it the copy starts, and only the hub stays closed.
  "HUB_DATABASE_URL",
  // Our own side: behind Cloudflare Access, or closed. The service does not start with neither (src/settings.ts).
  ...["CF_ACCESS_AUD", "CF_ACCESS_TEAM_DOMAIN", "HQ_OUR_SIDE"],
  // The app's address for the links in mails, and the way out for the mails.
  ...["HQ_ADDRESS", "MAIL_URL"],
  ...["HQ_SETUP_ROBOT", "HQ_ROBOT_PERSON_EMAIL"],
];

export function settingsFor(env: Env): Record<string, string> {
  const given = SETTINGS.map((name) => [name, env[name]] as const).filter(
    (s): s is readonly [string, string] => typeof s[1] === "string" && s[1].trim() !== "",
  );
  const out = Object.fromEntries(given);
  const signIn = "HQ_OUR_SIDE" in out ? [] : ["CF_ACCESS_AUD", "CF_ACCESS_TEAM_DOMAIN"];
  const missing = [...NEEDED, ...signIn].filter((name) => !(name in out));
  if (missing.length > 0) throw new Error(`Not started: ${missing.join(", ")} not set`);
  return out;
}

/** What an open page asks for again and again by itself (refetchInterval in apps/hq/src). */
const POLLS = [
  /^\/api\/jobs(\/[^/]+)?$/,
  /^\/api\/queues$/,
  /^\/api\/brains\/[^/]+\/teams(\/.*)?$/,
  /^\/api\/teams\/[^/]+\/jobs$/,
];
/** The page of a run, when it asks for itself again (src/customer/run-page.ts). */
const RUN_AGAIN = /^\/cases\/runs\/[0-9a-f-]+$/;
/** The customer's pages set it on what they ask while nobody has touched them (apps/hq/src/api/attended.ts). */
export const UNATTENDED = "x-hq-unattended";
/** Whether a person did something: opened a page, read something new, changed something. */
export function counts(request: Request): boolean {
  if (!["GET", "HEAD"].includes(request.method)) return true;
  const { pathname, searchParams } = new URL(request.url);
  if (pathname.startsWith("/api/c/"))
    return !request.headers.has(UNATTENDED) && !pathname.startsWith("/api/c/calendar/");
  if (RUN_AGAIN.test(pathname)) return !searchParams.has("again");
  return !POLLS.some((p) => p.test(pathname));
}

/** The containers whose page server has answered since they were started, and the work of starting one. */
const ready = new WeakSet<StateLike>();
const starting = new WeakMap<StateLike, Promise<void>>();

function containerOf(state: StateLike): ContainerLike {
  if (!state.container) throw new Error("This Durable Object has no container (wrangler.jsonc).");
  return state.container;
}
const deployOf = (env: Env) => String(env.DEPLOY ?? "");

/** Whether a job runs or waits. Null when the container does not say. */
async function busy(container: ContainerLike): Promise<boolean | null> {
  try {
    const res = await container.getTcpPort(BUSY_PORT).fetch("http://container/");
    const { busy: is } = (await res.json()) as { busy?: unknown };
    return typeof is === "boolean" ? is : null;
  } catch {
    return null;
  }
}

/** Has the newest version up, for a person who does something. */
async function bringUp(state: StateLike, env: Env): Promise<void> {
  const container = containerOf(state);
  if (container.running) {
    const ending = await state.storage.get("ending");
    const old = (await container.inspect())?.labels.deploy;
    const outdated =
      old !== undefined && old !== deployOf(env) && (await busy(container)) === false;
    if (ending || outdated) await container.destroy();
  }
  if (container.running) return;
  ready.delete(state);
  await state.storage.delete("ending");
  await state.storage.delete("silent");
  const mailUrl = typeof env.MAIL_URL === "string" ? new URL(env.MAIL_URL) : null;
  if (mailUrl) {
    if (!state.exports?.MailOut || !container.interceptOutboundHttp)
      throw new Error("MAIL_URL is set and nothing takes the mails (entry.ts).");
    await container.interceptOutboundHttp(mailUrl.host, state.exports.MailOut);
  }
  container.start({
    image: container.images.hq ?? "",
    instance: SIZE,
    enableInternet: true,
    env: settingsFor(env),
    labels: { deploy: deployOf(env) },
  });
}

/** Waits until the page server answers. */
async function untilReady(state: StateLike, port: Port, tools: Tools): Promise<boolean> {
  const until = tools.now() + START_LIMIT;
  while (!ready.has(state)) {
    try {
      await port.fetch("http://container/api/health");
      ready.add(state);
    } catch {
      if (tools.now() >= until) return false;
      await tools.wait(300);
    }
  }
  return true;
}

/** What asks by itself doesn't wake it. A page that did is told how a person does. */
function asleep(request: Request): Response {
  const { pathname } = new URL(request.url);
  if (!RUN_AGAIN.test(pathname)) return Response.json({ error: "asleep" }, { status: 503 });
  return new Response(
    `<!doctype html><title>Uyuyor</title><p>Deneme kopyası uyuyor. <a href="${pathname}">Uyandır ve sayfayı aç</a></p>`,
    { status: 503, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

export async function visit(
  state: StateLike,
  env: Env,
  request: Request,
  tools: Tools = TOOLS,
): Promise<Response> {
  const container = containerOf(state);
  if (counts(request)) {
    await state.storage.put("used", tools.now());
    // Two visits at once start one container.
    let up = starting.get(state);
    if (!up) {
      up = bringUp(state, env).finally(() => starting.delete(state));
      starting.set(state, up);
    }
    await up;
  }
  if (!container.running) return asleep(request);
  await container.setInactivityTimeout(QUIET);
  if ((await state.storage.getAlarm()) === null)
    await state.storage.setAlarm(tools.now() + LOOK_EVERY);

  const port = container.getTcpPort(PAGE_PORT);
  if (!(await untilReady(state, port, tools)))
    return new Response("The test copy is still starting. Open the page again in a minute.", {
      status: 503,
    });
  // The same host, so the service still sees the address the page came from.
  const inside = new URL(request.url);
  inside.protocol = "http:";
  return port.fetch(new Request(inside, new Request(request, { redirect: "manual" })));
}

/** The alarm: whether it stays up. */
export async function look(state: StateLike, tools: Tools = TOOLS): Promise<void> {
  const container = containerOf(state);
  const { storage } = state;
  if (!container.running) return;
  if (await storage.get("ending")) {
    await container.destroy();
    return;
  }
  const works = await busy(container);
  const silent = works === null ? ((await storage.get<number>("silent")) ?? 0) + 1 : 0;
  await storage.put("silent", silent);
  if (silent >= SILENT_LOOKS) {
    await container.destroy();
    return;
  }
  const unused = tools.now() - ((await storage.get<number>("used")) ?? 0);
  if (unused < (works === false ? QUIET : LONGEST)) {
    await container.setInactivityTimeout(QUIET);
    await storage.setAlarm(tools.now() + LOOK_EVERY);
    return;
  }
  // SIGTERM: the loop takes no new task and gives the running ones back.
  await storage.put("ending", true);
  container.signal(15);
  await storage.setAlarm(tools.now() + LAST_WORDS);
}
