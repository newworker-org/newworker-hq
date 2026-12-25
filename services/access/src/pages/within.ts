// Reads a stranger's text for so long and no longer. While such work runs nothing else does, so a timer can't cut it: a
// regular expression or a parser that meets the right text would hold up every run of every customer. Node stops work
// inside "vm" from the outside. It is a clock and no wall: the code that runs here is our own. Node only.

import { Script } from "node:vm";

export class TooLong extends Error {}

const call = new Script("work()");
/** What the work gives, or TooLong after so many milliseconds. The work must not wait for anything. */
export function within<T>(ms: number, work: () => T): T {
  try {
    return call.runInNewContext({ work }, { timeout: ms }) as T;
  } catch (cause) {
    const isLate = (cause as { code?: unknown } | null)?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT";
    throw isLate ? new TooLong() : cause;
  }
}
