// At most one "share_open" line per link per window, kept in the memory of this instance only
// (a Worker has no memory shared with another one: Cloudflare's own rate rule bounds the rest).
// Pure: the clock is passed in, so a test can move it.

export const OPEN_WINDOW_MS = 60_000;
export const OPEN_MAX_LINKS = 10_000;

export interface OpenLimiter {
  /** True when this link may write its line now, and notes it. False inside the window. */
  allow(key: string): boolean;
  /** How many links are remembered. */
  readonly size: number;
}

export function createOpenLimiter(
  now: () => number,
  windowMs = OPEN_WINDOW_MS,
  max = OPEN_MAX_LINKS,
): OpenLimiter {
  // A Map keeps the order in which keys were put in: the first key is the oldest write.
  const last = new Map<string, number>();
  return {
    allow(key) {
      const at = now();
      const before = last.get(key);
      if (before !== undefined && at - before < windowMs) return false;
      last.delete(key); // so a key written again moves to the end
      last.set(key, at);
      while (last.size > max) {
        const oldest = last.keys().next();
        if (oldest.done) break;
        last.delete(oldest.value);
      }
      return true;
    },
    get size() {
      return last.size;
    },
  };
}
