// The handlers the worker loop runs, by worker name (src/work/run.ts). A worker's task waits
// until its handler is here and its card is current in worker_card (pnpm workers:sync).
// None yet: the engine's workers (Reader, Checker, Matcher) come with their own tasks.

import { reader } from "./reader.js";
import type { Handler } from "./run.js";

export const HANDLERS: Record<string, Handler> = { reader };
