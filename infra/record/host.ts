// The Worker hq-record (infra/record/wrangler.jsonc): a Cron Trigger, the press wake (fetch, reached
// only through the access Worker's service binding, task G7E) and the Durable Objects that own
// the record service's containers. Why and how: keep.ts. A Worker's entry may export only its
// handlers and its Durable Object classes, so nothing else is exported here.

import { type HostEnv, keepAll, keepRunning, type StateLike } from "./keep.js";

/** A Durable Object, which owns one container. There are three (keep.ts RUNNERS). */
export class RecordRunner {
  constructor(
    private readonly state: StateLike,
    private readonly env: HostEnv,
  ) {}

  async fetch(request: Request): Promise<Response> {
    const workers = new URL(request.url).searchParams.get("workers") ?? undefined;
    // Two calls at once start one runner: nothing is awaited between the check of `running` and start(), which sets
    // `running` at once (Cloudflare's container API page).
    const did = await keepRunning(this.state, this.env, workers);
    console.log(`record runner: ${did}`);
    return new Response(did);
  }
}

export default {
  /**
   * The press wake (task G7E): a POST to / keeps the three runners up, as the timer does. This Worker has no address,
   * so only a Worker that binds it reaches this: the access Worker, after a person's change that makes a file task.
   * It carries nothing: the runners read their work from the database. 204, or 502 when a runner could not be kept.
   */
  async fetch(request: Request, env: HostEnv): Promise<Response> {
    if (new URL(request.url).pathname !== "/") return new Response(null, { status: 404 });
    if (request.method !== "POST") {
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    }
    try {
      await keepAll(env);
    } catch {
      return new Response(null, { status: 502 });
    }
    return new Response(null, { status: 204 });
  },

  async scheduled(_controller: unknown, env: HostEnv): Promise<void> {
    await keepAll(env);
  },
};
