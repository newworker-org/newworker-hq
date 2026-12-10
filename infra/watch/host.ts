// The Worker hq-watch (infra/watch/wrangler.jsonc): a Cron Trigger and one Durable Object that keeps what was sent.
// Why and how: watch.ts. A Worker's entry may export only its handlers and its Durable Object classes.

import { check, type Kept, readSettings, type Sender } from "./watch.js";

type StorageLike = {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
};
type Env = {
  HQ: { fetch(request: Request): Promise<Response> };
  EMAIL?: Sender;
  WATCH_LOG: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
  [name: string]: unknown;
};

/**
 * The one Durable Object ("main"): it runs each check and keeps what was sent. Checks come every 5 minutes and one ends
 * in seconds (the ask waits at most ASK_TIMEOUT_MS), so two never overlap. No blockConcurrencyWhile: its 30-second
 * limit could reset the object after a send and before it is kept.
 */
export class WatchLog {
  constructor(
    private readonly state: { storage: StorageLike },
    private readonly env: Env,
  ) {}

  async fetch(_request: Request): Promise<Response> {
    const kept = (await this.state.storage.get<Kept>("kept")) ?? {};
    const next = await check({
      now: Date.now(),
      hq: this.env.HQ,
      kept,
      settings: readSettings(this.env),
      email: this.env.EMAIL ?? null,
      log: (line) => console.log(line),
    });
    await this.state.storage.put("kept", next);
    return new Response("checked");
  }
}

export default {
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    const log = env.WATCH_LOG.get(env.WATCH_LOG.idFromName("main"));
    await log.fetch(new Request("https://hq-watch.internal/check"));
  },
};
