// How many requests one process has at the provider at once (thread M, ingest speed).
//
// The provider counts the requests of a whole organization that are on their way at the same moment, and refuses
// the next one with a 429 ("Number of concurrent requests ... has exceeded your organization's limit"). First paid
// run, 10 Dec 2026: 32 Reader tasks started together, 7 were refused at once, each waited a minute, and the loop went
// back to one task at a time. So the loop may hold many tasks, and this gate decides how many of their calls are at
// the provider: a call waits here for a free place, in the order it came. Nothing is sent twice and nothing is
// retried: a refused call is still thrown to whoever asked (provider.ts).
//
// When the provider still says "too many at once" (another process shares the key), the gate takes a quarter off its
// own number, and gives one place back for each quiet minute, up to the number it was given. Refusals that come
// together count once: only a call that was sent after the last cut can cut again, so seven refusals of one burst
// take one quarter off, not seven.

import type { ModelProvider, ModelRequest } from "../platform/types.js";

/** HQ_MODEL_AT_ONCE: the most requests at the provider at once from one loop process. */
export const AT_ONCE = { fallback: 16, min: 1, max: 64 } as const;
/** After this long with no "too many at once", one place comes back. */
export const QUIET_MS = 60_000;

export function readAtOnce(env: NodeJS.ProcessEnv): { atOnce: number } | { why: string } {
  const raw = env.HQ_MODEL_AT_ONCE?.trim() ?? "";
  if (raw === "") return { atOnce: AT_ONCE.fallback };
  const n = Number(raw);
  if (!Number.isInteger(n) || n < AT_ONCE.min || n > AT_ONCE.max) {
    return {
      why: `HQ_MODEL_AT_ONCE must be a whole number from ${AT_ONCE.min} to ${AT_ONCE.max}; it is "${raw.slice(0, 20)}".`,
    };
  }
  return { atOnce: n };
}

/** True for the provider's refusal of one request too many at the same moment. */
export function tooManyAtOnce(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return /concurrent requests/i.test(text);
}

export type Gate = ModelProvider & {
  /** For the log and the tests: the places now, the calls at the provider, the calls waiting. */
  state(): { places: number; going: number; waiting: number };
};

export function atOnce(
  provider: ModelProvider,
  most: number,
  now: () => number = Date.now,
  say: (line: string) => void = () => {},
): Gate {
  if (!Number.isInteger(most) || most < 1) throw new Error("the gate needs at least one place");
  let places = most;
  let going = 0;
  let lastRefusal = Number.NEGATIVE_INFINITY;
  let lastGiven = Number.NEGATIVE_INFINITY;
  /** How many times the places were cut. A call remembers the count it was sent under. */
  let cuts = 0;
  const waiting: (() => void)[] = [];

  const giveBack = () => {
    const quietSince = Math.max(lastRefusal, lastGiven);
    if (places < most && now() - quietSince >= QUIET_MS) {
      places += 1;
      lastGiven = now();
    }
  };
  const next = () => {
    while (going < places && waiting.length > 0) {
      going += 1;
      waiting.shift()?.();
    }
  };
  const enter = (): Promise<void> => {
    giveBack();
    if (going < places && waiting.length === 0) {
      going += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => waiting.push(resolve));
  };
  const leave = (sentUnder: number, error?: unknown) => {
    going -= 1;
    if (error !== undefined && tooManyAtOnce(error)) lastRefusal = now();
    if (error !== undefined && tooManyAtOnce(error) && sentUnder === cuts) {
      const fewer = Math.max(1, Math.floor(places * 0.75));
      if (fewer < places)
        say(
          `The provider says too many requests at once: ${fewer} at once from now, not ${places}.`,
        );
      places = fewer;
      cuts += 1;
    }
    next();
  };
  const through = async <T>(call: () => Promise<T>): Promise<T> => {
    await enter();
    const sentUnder = cuts;
    try {
      const result = await call();
      leave(sentUnder);
      return result;
    } catch (error) {
      leave(sentUnder, error);
      throw error;
    }
  };
  return {
    countTokens: (request: ModelRequest) => through(() => provider.countTokens(request)),
    create: (request: ModelRequest, signal?: AbortSignal) =>
      through(() => provider.create(request, signal)),
    // The batch door is not counted here: a batch is one request that holds many calls, and the provider limits it
    // apart from the normal calls.
    ...(provider.batches === undefined ? {} : { batches: provider.batches }),
    state: () => ({ places, going, waiting: waiting.length }),
  };
}
