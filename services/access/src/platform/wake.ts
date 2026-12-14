// The press wake (task G7E). The worker loop and the file reader sleep when they have nothing to do. A person's change
// that makes work wakes them at once, at any hour, and a 5-minute timer of this Worker wakes them when the database
// holds work that is due or running (a missed press, a follow-up one service made for the other, a task whose time
// has come).
//
// A wake is a POST with no body to the Worker hq-work or hq-record, through a service binding (wrangler.jsonc,
// "services"). It carries nothing: no task, no Brain, no text. The loop and the reader still read their work from the
// database, so the two services still meet only there (CLAUDE.md, rule 1). The Workers start the container when it is
// not running and keep it up for their AWAKE_MINUTES more (infra/work/keep.ts, infra/record/keep.ts).
//
// A wake never fails a person's request. A binding that is missing (a laptop, a deploy that has not bound it yet) or
// that does not answer is written to the log, and the timer catches the work within 5 minutes.

import type { MiddlewareHandler } from "hono";

/** What the Worker's service binding offers: a fetch to the bound Worker. */
export type WakeBinding = { fetch(input: string, init?: RequestInit): Promise<Response> };

/** Wakes the loop or the file reader. Never throws: a failure is written to the log. */
export interface Wake {
  loop(): Promise<void>;
  reader(): Promise<void>;
}

/**
 * The calls that make a task for the file reader (a parser or a fetcher task), besides the loop's. The rest of the
 * changes wake the loop only. A file task the loop makes later (a research round's pages) waits for the reader's own
 * next wake: the timer, within 5 minutes.
 */
const READER_PATHS = [
  /^\/api\/brains\/[^/]+\/uploads\/[^/]+\/finish$/,
  /^\/api\/brains\/[^/]+\/files$/,
  /^\/api\/brains\/[^/]+\/research$/,
  /^\/api\/brains\/[^/]+\/batches$/,
  /^\/api\/jobs\/[^/]+\/retry$/,
];

/**
 * The one guest call that makes work (task F5.7, F8): a prospect's question through a share link queues the
 * Answerer's task, so its 202 wakes the loop as a question of ours does. The rest of the guest door makes none.
 */
const GUEST_WORK_PATHS = [/^\/api\/p\/[^/]+\/ask$/];

/** Calls that change something but make no work: the guest door, the customer's door, signing out, an invitation, an upload's single parts. */
const NO_WORK_PATHS = [
  /^\/api\/p\//,
  // C2.2: the customer's door, and a founder's invitation: no work for the loop.
  /^\/api\/c\//,
  /^\/api\/brains\/[^/]+\/invitations$/,
  /^\/api\/sign-out$/,
  /^\/api\/brains\/[^/]+\/uploads\/[^/]+\/parts\/[^/]+$/,
];

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Whom a finished request wakes. Any change the HQ took (a 2xx answer to a POST, PUT, PATCH or DELETE under /api/)
 * wakes the loop: most changes make a task for it, and a wake that finds nothing costs a few minutes of a small
 * container. A refused or failed change wakes nobody.
 */
export function wakeFor(
  method: string,
  path: string,
  status: number,
): { loop: boolean; reader: boolean } {
  const none = { loop: false, reader: false };
  if (READS.has(method.toUpperCase())) return none;
  if (status < 200 || status >= 300) return none;
  if (!path.startsWith("/api/")) return none;
  if (GUEST_WORK_PATHS.some((p) => p.test(path))) return { loop: true, reader: false };
  if (NO_WORK_PATHS.some((p) => p.test(path))) return none;
  return { loop: true, reader: READER_PATHS.some((p) => p.test(path)) };
}

/** The address of the bound Worker's wake. The host is not looked up: a service binding goes to its Worker. */
const WAKE_URL = { loop: "https://hq-work/", reader: "https://hq-record/" } as const;

/**
 * The wake through the two service bindings. A binding that is missing is said once in the log and then skipped; a
 * wake that throws or answers other than 2xx is written to the log each time.
 */
export function bindingWake(
  bindings: { loop?: WakeBinding | undefined; reader?: WakeBinding | undefined },
  log: (line: string) => void,
): Wake {
  const said = new Set<string>();
  const one = (part: "loop" | "reader", label: string) => async () => {
    const binding = bindings[part];
    if (!binding || typeof binding.fetch !== "function") {
      if (!said.has(part)) {
        said.add(part);
        log(
          `wake: no binding for ${label}; its work waits for its timer (wrangler.jsonc, "services").`,
        );
      }
      return;
    }
    try {
      const answer = await binding.fetch(WAKE_URL[part], { method: "POST" });
      if (!answer.ok)
        log(`wake: ${label} answered ${answer.status}; its work waits for the timer.`);
    } catch (cause) {
      const why = cause instanceof Error ? cause.name : "error";
      log(`wake: ${label} was not reached (${why}); its work waits for the timer.`);
    }
  };
  return { loop: one("loop", "the worker loop"), reader: one("reader", "the file reader") };
}

/** Wakes whom a finished request should wake. Never throws. */
export async function wakeAfter(
  wake: Wake,
  who: { loop: boolean; reader: boolean },
): Promise<void> {
  await Promise.all([who.loop ? wake.loop() : undefined, who.reader ? wake.reader() : undefined]);
}

/**
 * The step of the app (src/app.ts) that wakes after a change. It runs after the answer is made, and never in its way:
 * on the Worker the wake goes on after the reply (waitUntil). Without a wake (Node, tests) it does nothing.
 */
export function wakeStep(platform: { wake?: Wake }): MiddlewareHandler {
  return async (c, next) => {
    await next();
    const wake = platform.wake;
    if (!wake) return;
    const who = wakeFor(c.req.method, new URL(c.req.url).pathname, c.res.status);
    if (!who.loop && !who.reader) return;
    const done = wakeAfter(wake, who);
    let later = false;
    try {
      c.executionCtx.waitUntil(done);
      later = true;
    } catch {
      // No execution context (a test): wait for it here. It never throws.
    }
    if (!later) await done;
  };
}
