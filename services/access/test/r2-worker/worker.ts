// The Worker test/r2-store.test.ts starts locally. POST /put?key=…&bytes=… keeps the request's
// body through r2Store, then says what R2 holds under the key. Only for that test.

import { type R2BucketBinding, r2Store, webCrypto } from "../../src/platform/worker.js";
import { copyStoreCheck } from "../support/copy-check.js";

type Env = {
  /** The copies' bucket (plan 3, task U2.1): POST /copies runs the same check as the folder stand-in. */
  COPIES: R2BucketBinding;
  FILES: Omit<R2BucketBinding, "head"> & {
    get(key: string): Promise<{ text(): Promise<string> } | null>;
    head(key: string): Promise<{ size: number; customMetadata?: Record<string, string> } | null>;
    list(options: { prefix: string }): Promise<{ objects: { key: string }[] }>;
  };
};

/** POST /open?key=…&bytes=… : keeps the body (GET: nothing), then reads it back as a stream: its size, and the hash as it passes. */
async function openAgain(request: Request, url: URL, env: Env): Promise<Response> {
  const store = r2Store(env.FILES as unknown as R2BucketBinding);
  const key = url.searchParams.get("key") ?? "";
  if (request.body) await store.put(key, request.body, Number(url.searchParams.get("bytes")));
  const got = await store.open?.(key);
  if (!got) return Response.json(null);
  return Response.json({ bytes: got.bytes, sha256: await webCrypto.sha256Stream(got.body) });
}

/** POST /parts?key=…&claim=…&plan=… : plan is "n:bytes,n:bytes,…" in the order to send them; a
 *  "!" after the bytes sends a body one byte shorter than said. Part n is filled with byte n. */
async function parts(url: URL, env: Env): Promise<Response> {
  const key = url.searchParams.get("key") ?? "";
  const claim = url.searchParams.get("claim") ?? "";
  const plan = (url.searchParams.get("plan") ?? "")
    .split(",")
    .filter(Boolean)
    .map((p) => {
      const [n, rest] = p.split(":");
      return { n: Number(n), bytes: Number(rest?.replace("!", "")), short: rest?.endsWith("!") };
    });
  const store = r2Store(env.FILES);
  const out: Record<string, unknown> = {};
  const { uploadId } = await store.startParts(key, claim);
  const etags: { n: number; etag: string }[] = [];
  const failed: string[] = [];
  const names: string[] = [];
  for (const p of plan) {
    const sent = p.short ? p.bytes - 1 : p.bytes;
    try {
      const { etag } = await store.putPart(
        key,
        uploadId,
        p.n,
        new Blob([new Uint8Array(sent).fill(p.n)]).stream() as ReadableStream<Uint8Array>,
        p.bytes,
      );
      etags.push({ n: p.n, etag });
    } catch (cause) {
      failed.push(cause instanceof Error ? cause.message : String(cause));
      names.push(cause instanceof Error ? cause.name : "");
    }
  }
  out.failed = failed;
  out.names = names;
  if (url.searchParams.get("abort")) {
    await store.abortParts(key, uploadId);
    await store.abortParts(key, uploadId); // twice is fine
  } else {
    await store.finishParts(key, uploadId, etags);
    if (url.searchParams.get("abortAfter")) {
      // Aborting an upload that is complete, or gone: R2's own words for it must be let through.
      try {
        await store.abortParts(key, uploadId);
        out.abortAfter = "ok";
      } catch (cause) {
        out.abortAfter = cause instanceof Error ? cause.message : String(cause);
      }
    }
  }
  const head = await env.FILES.head(key);
  out.size = await store.size(key);
  out.meta = head?.customMetadata ?? null;
  const got = head
    ? await (
        env.FILES as unknown as { get(k: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> }> }
      ).get(key)
    : null;
  if (got) {
    const bytes = new Uint8Array(await got.arrayBuffer());
    const runs: number[][] = [];
    for (const b of bytes) {
      const last = runs.at(-1);
      if (last && last[0] === b) last[1] = (last[1] ?? 0) + 1;
      else runs.push([b, 1]);
    }
    out.runs = runs;
  }
  return Response.json(out);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/parts") return parts(url, env);
    if (url.pathname === "/open") return openAgain(request, url, env);
    if (url.pathname === "/copies") return Response.json(await copyStoreCheck(r2Store(env.COPIES)));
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
