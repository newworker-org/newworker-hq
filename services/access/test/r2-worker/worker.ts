// The Worker test/r2-store.test.ts starts locally. POST /put?key=…&bytes=… keeps the request's
// body through r2Store, then says what R2 holds under the key. Only for that test.

import { type R2BucketBinding, r2Store } from "../../src/platform/worker.js";

type Env = {
  FILES: R2BucketBinding & {
    get(key: string): Promise<{ text(): Promise<string> } | null>;
  };
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const key = url.searchParams.get("key") ?? "";
    const bytes = Number(url.searchParams.get("bytes"));
    let put = "ok";
    try {
      if (!request.body) throw new Error("no body");
      await r2Store(env.FILES).put(key, request.body, bytes);
    } catch (cause) {
      put = cause instanceof Error ? cause.message : String(cause);
    }
    let kept: string | null = null;
    try {
      kept = (await (await env.FILES.get(key))?.text()) ?? null;
    } catch {
      kept = null; // a key R2 itself refuses: nothing is there either
    }
    return Response.json({ put, kept });
  },
};
