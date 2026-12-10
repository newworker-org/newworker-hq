// "Still busy" (task G7C). In production the loop runs in a container that sleeps 15 minutes after the last call to
// its Worker hq-work. While at least one task runs, the loop posts to the keep door (HQ_WORK_KEEP_URL, set by hq-work)
// at once and then every 5 minutes, so the container is not stopped under a running task. Idle, it posts nothing and
// the container sleeps. A failed post is said at most once an hour and never stops the loop.

/** How often the loop says "still busy" while a task runs. */
export const KEEP_EVERY_MS = 5 * 60_000;
/** A failed post is said at most this often. */
export const KEEP_SAY_EVERY_MS = 60 * 60_000;

export type KeepCall = {
  /** Told the number of tasks running each time it changes (src/work/pool.ts, PoolOptions.busy). */
  busy: (n: number) => void;
  /** Ends the posts. */
  stop: () => void;
};

export function keepWhileBusy(
  url: string,
  say: (line: string) => void,
  options: { fetch?: typeof fetch; now?: () => number; everyMs?: number } = {},
): KeepCall {
  const fetchFn = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => Date.now());
  const everyMs = options.everyMs ?? KEEP_EVERY_MS;
  let timer: ReturnType<typeof setInterval> | undefined;
  let saidAt = Number.NEGATIVE_INFINITY;

  const post = () => {
    fetchFn(url, { method: "POST" }).then(
      async (res) => {
        await res.body?.cancel();
        if (res.status < 200 || res.status > 299) failed(`it answered ${res.status}`);
      },
      () => failed("it could not be reached"),
    );
  };
  const failed = (why: string) => {
    if (now() - saidAt < KEEP_SAY_EVERY_MS) return;
    saidAt = now();
    say(`The keep door did not take "still busy" (${why}). The loop goes on.`);
  };

  return {
    busy(n) {
      if (n > 0 && timer === undefined) {
        post();
        timer = setInterval(post, everyMs);
      } else if (n === 0 && timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
  };
}
