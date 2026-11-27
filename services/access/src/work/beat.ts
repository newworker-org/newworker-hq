// "Is it alive" (docs/contracts/events.md, "Alive"): while a worker works on a task it rewrites
// its worker_beat row every 5 seconds, with its state and current target. No beat for 60
// seconds means stuck. This helper writes the beat at once, then on every tick, and takes the
// row away when the work stops.
//
// A beat that cannot be written is logged and tried again on the next tick: a lost beat must
// not break the work itself. setInterval runs on Node and inside a Worker's request alike.

import type { Data } from "../data/index.js";

/** The contract's 5 seconds. */
export const BEAT_EVERY_MS = 5_000;

type State = "working" | "waiting" | "idle";

export type Beat = {
  /** A new state or target, written at once. */
  set(next: { state?: State; target?: string | null }): Promise<void>;
  /** Stops the beat and takes the row away. */
  stop(): Promise<void>;
};

export async function startBeat(options: {
  data: Pick<Data, "writeBeat" | "endBeat">;
  worker: string;
  taskId: string;
  target: string | null;
  log: (line: string) => void;
  everyMs?: number;
}): Promise<Beat> {
  const { data, worker, taskId, log } = options;
  let state: State = "working";
  let target = options.target;
  let stopped = false;

  // Writes go one after the other, so a tick still on its way cannot write the row again after
  // stop() took it away.
  let last: Promise<void> = Promise.resolve();
  const write = () => {
    last = last.then(async () => {
      if (stopped) return;
      try {
        await data.writeBeat({ worker, taskId, state, target });
      } catch (cause) {
        log(`the beat of ${worker} for task ${taskId} was not written: ${String(cause)}`);
      }
    });
    return last;
  };

  await write();
  const timer = setInterval(() => void write(), options.everyMs ?? BEAT_EVERY_MS);

  return {
    async set(next) {
      if (next.state !== undefined) state = next.state;
      if (next.target !== undefined) target = next.target;
      await write();
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      await last;
      await data.endBeat(worker, taskId);
    },
  };
}
