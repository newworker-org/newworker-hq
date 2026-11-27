// The Worker hq-record (infra/record/wrangler.jsonc): a Cron Trigger and the one Durable Object
// that owns the record service's container. Why and how: keep.ts. A Worker's entry may export
// only its handlers and its Durable Object classes, so nothing else is exported here.

import { type HostEnv, keepRunning, RUNNER_NAME, type StateLike } from "./keep.js";

/** The one Durable Object, which owns the one container. */
export class RecordRunner {
  constructor(
    private readonly state: StateLike,
    private readonly env: HostEnv,
  ) {}

  async fetch(): Promise<Response> {
    const did = await keepRunning(this.state, this.env);
    console.log(`record runner: ${did}`);
    return new Response(did);
  }
}

export default {
  async scheduled(_controller: unknown, env: HostEnv): Promise<void> {
    const runner = env.RECORD_RUNNER.get(env.RECORD_RUNNER.idFromName(RUNNER_NAME));
    const answer = await runner.fetch("https://record-runner/keep");
    if (!answer.ok)
      throw new Error(`The file reader could not be kept running (${answer.status}).`);
  },
};
