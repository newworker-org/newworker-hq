// The Worker hq-record (infra/record/wrangler.jsonc): a Cron Trigger and the one Durable Object
// that owns the record service's container. Why and how: keep.ts. A Worker's entry may export
// only its handlers and its Durable Object classes, so nothing else is exported here.

import { type HostEnv, keepRunning, RUNNERS, type StateLike } from "./keep.js";

/** A Durable Object, which owns one container. There are three (keep.ts RUNNERS). */
export class RecordRunner {
  constructor(
    private readonly state: StateLike,
    private readonly env: HostEnv,
  ) {}

  async fetch(request: Request): Promise<Response> {
    const workers = new URL(request.url).searchParams.get("workers") ?? undefined;
    const did = await keepRunning(this.state, this.env, workers);
    console.log(`record runner: ${did}`);
    return new Response(did);
  }
}

export default {
  async scheduled(_controller: unknown, env: HostEnv): Promise<void> {
    // Each one is asked, whatever the others answer; then the first failure is raised.
    const answers = await Promise.allSettled(
      RUNNERS.map(async ({ name, workers }) => {
        const runner = env.RECORD_RUNNER.get(env.RECORD_RUNNER.idFromName(name));
        const answer = await runner.fetch(`https://record-runner/keep?workers=${workers}`);
        if (!answer.ok)
          throw new Error(`The file reader ${name} could not be kept running (${answer.status}).`);
      }),
    );
    const failed = answers.find((a): a is PromiseRejectedResult => a.status === "rejected");
    if (failed) throw failed.reason;
  },
};
