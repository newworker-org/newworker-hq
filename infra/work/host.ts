// The Worker hq-work (infra/work/wrangler.jsonc): a Cron Trigger, the press wake (fetch, reached only
// through the access Worker's service binding, task G7E), the one Durable Object that owns the
// worker loop's container, and the container's two doors. Why and how: keep.ts. A
// Worker's entry may export only its handlers, its Durable Object classes and its entrypoints,
// so nothing else is exported here.

import { WorkerEntrypoint } from "cloudflare:workers";
import { filesGate, type GateBucket } from "./files-gate.js";
import {
  type FetcherLike,
  keepLoop,
  keepRunning,
  type LoopNamespace,
  type StateLike,
} from "./keep.js";
import { keepDoor } from "./keep-door.js";

type HostEnv = { WORK_LOOP: LoopNamespace; FILES: GateBucket; [name: string]: unknown };

/** The entrypoints of this Worker, as the Durable Object sees them (ctx.exports). */
type Exports = {
  FilesGate(options: { props: Record<string, never> }): FetcherLike;
  KeepDoor(options: { props: Record<string, never> }): FetcherLike;
};

/** The one Durable Object ("main"), which owns the container. */
export class WorkLoop {
  constructor(
    private readonly state: StateLike & { readonly exports?: Exports },
    private readonly env: HostEnv,
  ) {}

  async fetch(_request: Request): Promise<Response> {
    // Two calls at once (a press and the timer) start one loop: keepRunning awaits nothing between the check of
    // `running` and start(), and start() sets `running` at once (Cloudflare's container API page).
    const did = await keepRunning(this.state, this.env, () => {
      const exports = this.state.exports;
      if (!exports) throw new Error("This Durable Object has no ctx.exports (compatibility date).");
      return { files: exports.FilesGate({ props: {} }), keep: exports.KeepDoor({ props: {} }) };
    });
    console.log(`work loop: ${did}`);
    return new Response(did);
  }
}

/** The file gate, reached by the container at http://files.hq-work.internal only. */
export class FilesGate extends WorkerEntrypoint<HostEnv> {
  override fetch(request: Request): Promise<Response> {
    return filesGate(request, this.env.FILES);
  }
}

/** The keep door, reached by the container at http://keep.hq-work.internal only. */
export class KeepDoor extends WorkerEntrypoint<HostEnv> {
  override fetch(request: Request): Promise<Response> {
    return keepDoor(request, this.env.WORK_LOOP);
  }
}

export default {
  /**
   * The press wake (task G7E): a POST to / keeps the loop up, as the keep door does. This Worker has no address, so
   * only a Worker that binds it reaches this: the access Worker, after a person's change that makes work. It carries
   * nothing: the loop reads its work from the database.
   */
  fetch(request: Request, env: HostEnv): Promise<Response> {
    return keepDoor(request, env.WORK_LOOP);
  },

  async scheduled(_controller: unknown, env: HostEnv): Promise<void> {
    await keepLoop(env.WORK_LOOP);
  },
};
