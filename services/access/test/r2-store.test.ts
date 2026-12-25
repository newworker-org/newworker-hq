// Kept files in R2 (r2Store, src/platform/worker.ts). First with an in-memory bucket in Node,
// then on the real local R2 that wrangler runs on this machine (workerd and miniflare), so
// FixedLengthStream and R2's own SHA-256 check are the real ones. No Cloudflare account, no
// network: the local Worker starts with persistence off.

import { createHash } from "node:crypto";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unstable_startWorker } from "wrangler";
import { type FixedLength, type R2BucketBinding, r2Store } from "../src/platform/worker.js";
import { rawKey, textKey } from "../src/storage-keys.js";
import { COPY_CHECK_WANT, type CopyCheck } from "./support/copy-check.js";

const BRAIN = "00000000-0000-4000-8000-00000000000a";
const RECORD = "00000000-0000-4000-8000-0000000000b1";
const TEXT = "Örnek içerik 🙂";
const BYTES = new TextEncoder().encode(TEXT).length;
const SHA = createHash("sha256").update(TEXT).digest("hex");

const stream = (text: string) => new Blob([text]).stream() as ReadableStream<Uint8Array>;

/** Lets exactly `bytes` through, as a Worker's FixedLengthStream does, or fails. */
const counted: FixedLength = (bytes) => {
  let seen = 0;
  return new TransformStream({
    transform(chunk, controller) {
      seen += chunk.length;
      if (seen > bytes) throw new Error("too many bytes");
      controller.enqueue(chunk);
    },
    flush() {
      if (seen !== bytes) throw new Error("too few bytes");
    },
  });
};

/** A bucket in memory that keeps an object only once its whole body has come, as R2 does. */
function memoryBucket() {
  const objects = new Map<string, string>();
  const calls: { key: string; sha256?: string }[] = [];
  const bucket: R2BucketBinding = {
    createMultipartUpload: () => Promise.reject(new Error("not here")),
    resumeMultipartUpload: () => {
      throw new Error("not here");
    },
    head: async () => null,
    delete: async (key) => {
      objects.delete(key);
    },
    async put(key, value, options) {
      calls.push({ key, ...(options?.sha256 ? { sha256: options.sha256 } : {}) });
      const text = await new Response(value).text();
      if (options?.sha256 && createHash("sha256").update(text).digest("hex") !== options.sha256) {
        throw new Error("The SHA-256 checksum you specified did not match");
      }
      objects.set(key, text);
      return {};
    },
  };
  return { bucket, objects, calls };
}

describe("r2Store, with a bucket in memory", () => {
  it("keeps a text under its key, with no checksum asked for", async () => {
    const m = memoryBucket();
    await r2Store(m.bucket, counted).put(textKey(BRAIN, RECORD, SHA), stream(TEXT), BYTES);
    expect(m.objects.get(textKey(BRAIN, RECORD, SHA))).toBe(TEXT);
    expect(m.calls).toEqual([{ key: textKey(BRAIN, RECORD, SHA) }]);
  });

  it("deletes the object under a key, and a key that is not there is no error", async () => {
    const m = memoryBucket();
    const key = textKey(BRAIN, RECORD, SHA);
    const store = r2Store(m.bucket, counted);
    await store.put(key, stream(TEXT), BYTES);
    await store.remove(key);
    await store.remove(key);
    expect(m.objects.has(key)).toBe(false);
  });

  it("asks R2 to check a raw copy against the SHA-256 in its key", async () => {
    const m = memoryBucket();
    await r2Store(m.bucket, counted).put(rawKey(BRAIN, SHA), stream(TEXT), BYTES);
    expect(m.calls).toEqual([{ key: rawKey(BRAIN, SHA), sha256: SHA }]);
    const wrong = rawKey(BRAIN, "ab".repeat(32));
    await expect(r2Store(m.bucket, counted).put(wrong, stream(TEXT), BYTES)).rejects.toThrow(
      /SHA-256/,
    );
    expect(m.objects.has(wrong)).toBe(false);
  });

  it.each(["", "/etc/passwd", "../x", "a/../../x", "a//b", "a b", "ö/x"])(
    "refuses a key that is not plain before R2 is asked: %j",
    async (key) => {
      const m = memoryBucket();
      await expect(r2Store(m.bucket, counted).put(key, stream(TEXT), BYTES)).rejects.toThrow(
        /plain/,
      );
      expect(m.calls).toEqual([]);
    },
  );

  it("keeps nothing when the body is not the length it was said to be", async () => {
    const m = memoryBucket();
    const key = textKey(BRAIN, RECORD, SHA);
    await expect(r2Store(m.bucket, counted).put(key, stream(TEXT), BYTES + 5)).rejects.toThrow();
    await expect(r2Store(m.bucket, counted).put(key, stream(TEXT), BYTES - 5)).rejects.toThrow();
    await expect(r2Store(m.bucket, counted).put(key, stream(TEXT), -1)).rejects.toThrow(/whole/);
    expect(m.objects.size).toBe(0);
  });

  it("outside a Worker there is no FixedLengthStream, and it says so", async () => {
    const m = memoryBucket();
    await expect(
      r2Store(m.bucket).put(textKey(BRAIN, RECORD, SHA), stream(TEXT), BYTES),
    ).rejects.toThrow(/not a Worker/);
    expect(m.calls).toEqual([]);
  });
});

describe("r2Store, on the local R2 that wrangler runs", () => {
  let worker: Awaited<ReturnType<typeof unstable_startWorker>>;

  beforeAll(async () => {
    worker = await unstable_startWorker({
      config: join(import.meta.dirname, "r2-worker", "wrangler.jsonc"),
      dev: { server: { port: 0 }, inspector: false, logLevel: "none", persist: false },
    });
    await worker.ready;
  }, 90_000);

  afterAll(async () => {
    await worker?.dispose();
  });

  const MIB5 = 5 * 1024 * 1024;
  async function parts(key: string, plan: string, extra: Record<string, string> = {}) {
    const query = new URLSearchParams({ key, claim: SHA, plan, ...extra });
    const answer = await worker.fetch(`http://local/parts?${query}`, { method: "POST" });
    return (await answer.json()) as {
      failed: string[];
      names: string[];
      abortAfter?: string;
      size: number | null;
      meta: Record<string, string> | null;
      runs?: number[][];
    };
  }

  it("joins two parts sent out of order, and keeps the claim with the object", async () => {
    const key = `brains/${BRAIN}/up/00000000-0000-4000-8000-0000000000c1`;
    const got = await parts(key, `3:7,1:${MIB5},2:${MIB5}`);
    expect(got.failed).toEqual([]);
    expect(got.size).toBe(2 * MIB5 + 7);
    expect(got.meta).toEqual({ sha256: SHA });
    // finish joins in part order, whatever order they came in
    expect(got.runs).toEqual([
      [1, MIB5],
      [2, MIB5],
      [3, 7],
    ]);
  }, 60_000);

  it("keeps nothing of a part whose body is not the length said", async () => {
    const key = `brains/${BRAIN}/up/00000000-0000-4000-8000-0000000000c2`;
    const got = await parts(key, `1:${MIB5}!`, { abort: "1" });
    expect(got.failed).toHaveLength(1);
    // the route tells this from any other store failure by its type, never by words
    expect(got.names).toEqual(["WrongLength"]);
    expect(got.size).toBeNull();
  }, 60_000);

  it("lets an abort of an upload that is already complete pass", async () => {
    const key = `brains/${BRAIN}/up/00000000-0000-4000-8000-0000000000c4`;
    const got = await parts(key, `1:${MIB5}`, { abortAfter: "1" });
    expect(got.failed).toEqual([]);
    expect(got.abortAfter).toBe("ok");
    expect(got.size).toBe(MIB5);
  }, 60_000);

  it("leaves nothing after an abort, also when it is asked twice", async () => {
    const key = `brains/${BRAIN}/up/00000000-0000-4000-8000-0000000000c3`;
    const got = await parts(key, `1:${MIB5}`, { abort: "1" });
    expect(got.failed).toEqual([]);
    expect(got.size).toBeNull();
    expect(got.meta).toBeNull();
  }, 60_000);

  async function put(key: string, body: string, bytes: number) {
    const query = new URLSearchParams({ key, bytes: String(bytes) });
    const answer = await worker.fetch(`http://local/put?${query}`, { method: "POST", body });
    return (await answer.json()) as { put: string; kept: string | null };
  }

  it("keeps a text whole", async () => {
    expect(await put(textKey(BRAIN, RECORD, SHA), TEXT, BYTES)).toEqual({ put: "ok", kept: TEXT });
  });

  it("opens a kept file as a stream, with its size. One that is not there is null", async () => {
    const ask = async (key: string, body?: string) => {
      const query = new URLSearchParams({ key, bytes: String(BYTES) });
      const answer = await worker.fetch(`http://local/open?${query}`, {
        ...(body === undefined ? {} : { method: "POST", body }),
      });
      return answer.json();
    };
    expect(await ask("ornek/hub/dosya", TEXT)).toEqual({ bytes: BYTES, sha256: SHA });
    expect(await ask("ornek/hub/yok")).toBeNull();
  });

  it("keeps a raw copy whose body is the file its key names", async () => {
    expect(await put(rawKey(BRAIN, SHA), TEXT, BYTES)).toEqual({ put: "ok", kept: TEXT });
  });

  it("keeps nothing when the body is not the file its key names (R2's own check)", async () => {
    const got = await put(rawKey(BRAIN, "cd".repeat(32)), TEXT, BYTES);
    expect(got.put).toMatch(/SHA-256/);
    expect(got.kept).toBeNull();
  });

  it("keeps nothing when the body is shorter or longer than it was said to be", async () => {
    const key = textKey(BRAIN, RECORD, "ef".repeat(32));
    for (const bytes of [BYTES + 10, BYTES - 3]) {
      const got = await put(key, TEXT, bytes);
      expect(got.put).toMatch(/FixedLengthStream/);
      expect(got.kept).toBeNull();
    }
  });

  // Plan 3, task U2.1: the copies' bucket passes the same check as the folder stand-in (test/copies-store.test.ts).
  it("keeps a copy's packed files whole, gives them back and removes them, as the folder stand-in does", async () => {
    const got = (await (
      await worker.fetch("http://local/copies", { method: "POST" })
    ).json()) as CopyCheck;
    expect(got).toEqual(COPY_CHECK_WANT(got.key));
  }, 60_000);

  it("refuses a key that is not plain", async () => {
    expect(await put("a/../b", TEXT, BYTES)).toEqual({
      put: "This storage key is not a plain relative path.",
      kept: null,
    });
  });
});
