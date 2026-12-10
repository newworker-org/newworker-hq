// The keep door: the loop, while a task runs, posts to http://keep.hq-work.internal/ every few
// minutes (task G7C), and this keeps its container up for WORK_AWAKE_MINUTES more. The
// container reaches it only through the outbound intercept (keep.ts). Nothing else is here.

import { keepLoop, type LoopNamespace } from "./keep.js";

export async function keepDoor(request: Request, loop: LoopNamespace): Promise<Response> {
  if (new URL(request.url).pathname !== "/") return new Response(null, { status: 404 });
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }
  try {
    await keepLoop(loop);
  } catch {
    return new Response(null, { status: 502 });
  }
  return new Response(null, { status: 204 });
}
