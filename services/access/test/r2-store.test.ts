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

  async function put(key: string, body: string, bytes: number) {
    const query = new URLSearchParams({ key, bytes: String(bytes) });
    const answer = await worker.fetch(`http://local/put?${query}`, { method: "POST", body });
    return (await answer.json()) as { put: string; kept: string | null };
  }

  it("keeps a text whole", async () => {
    expect(await put(textKey(BRAIN, RECORD, SHA), TEXT, BYTES)).toEqual({ put: "ok", kept: TEXT });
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

  it("refuses a key that is not plain", async () => {
    expect(await put("a/../b", TEXT, BYTES)).toEqual({
      put: "This storage key is not a plain relative path.",
      kept: null,
    });
  });
});
