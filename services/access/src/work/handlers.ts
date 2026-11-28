// The handlers the worker loop runs, by worker name (src/work/run.ts). A worker's task waits
// until its handler is here and its card is current in worker_card (pnpm workers:sync).
// The engine's workers come with their own tasks: the Checker is here.

import { checker } from "./checker.js";
import type { Handler } from "./run.js";

export const HANDLERS: Record<string, Handler> = { checker };
