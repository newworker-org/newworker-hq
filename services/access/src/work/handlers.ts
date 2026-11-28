// The handlers the worker loop runs, by worker name (src/work/run.ts). A worker's task waits
// until its handler is here and its card is current in worker_card (pnpm workers:sync).
// The Matcher is here. The Reader and the Checker come with their own tasks.

import type { Data } from "../data/index.js";
import { readSharedLocalParts } from "./match-config.js";
import { matcherHandler } from "./matcher.js";
import type { Handler } from "./run.js";

export const HANDLERS: Record<string, Handler> = {};

/** The handlers that need the data module. "shared" is the list in config/shared-addresses.yaml. */
export function createHandlers(
  data: Data,
  shared: ReadonlySet<string> = readSharedLocalParts(),
): Record<string, Handler> {
  return { ...HANDLERS, matcher: matcherHandler(data, shared) };
}
