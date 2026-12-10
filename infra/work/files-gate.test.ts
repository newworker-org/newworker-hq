import { describe, expect, it } from "vitest";
import { type FixedLength, filesGate, type GateBucket } from "./files-gate.js";

const BRAIN = "00000000-0000-4000-8000-000000000001";
const KEY = `brains/${BRAIN}/search/ornek-sonuclar.txt`;
const SHA = "a".repeat(64);
const RAW = `brains/${BRAIN}/raw/${SHA}`;
const BASE = "http://files.hq-work.internal";

/** As the Worker's FixedLengthStream: fails when the body is longer or shorter than said. */
const fixed: FixedLength = (bytes) => {
  let seen = 0;
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      seen += chunk.byteLength;
      if (seen > bytes) throw new Error("too long");
      controller.enqueue(chunk);
    },
    flush() {
      if (seen !== bytes) throw new Error("too short");
    },
  });
};

/** A bucket in memory that keeps an object only once its whole body has arrived, as R2 does. */
function fakeBucket() {
  const kept = new Map<string, { bytes: Uint8Array; sha256?: string }>();
  const aborted: [string, string][] = [];
  let asked = 0;
  const bucket: GateBucket = {
    async put(key, value, options) {
      asked++;
      const chunks: Uint8Array[] = [];
      for await (const c of value as unknown as AsyncIterable<Uint8Array>) chunks.push(c);
      kept.set(key, {
        bytes: Buffer.concat(chunks),
        ...(options?.sha256 ? { sha256: options.sha256 } : {}),
      });
    },
    async head(key) {
      asked++;
      const found = kept.get(key);
      return found ? { size: found.bytes.byteLength } : null;
    },
    async delete(key) {
      asked++;
      kept.delete(key);
    },
    resumeMultipartUpload(key, uploadId) {
      asked++;
      return {
        async abort() {
          if (uploadId === "gone")
            throw new Error("NoSuchUpload: The specified multipart upload does not exist.");
          if (uploadId === "broken") throw new Error("internal error");
          aborted.push([key, uploadId]);
        },
      };
    },
  };
  return { bucket, kept, aborted, asked: () => asked };
}

const put = (key: string, body: string, length = String(Buffer.byteLength(body))) =>
  new Request(`${BASE}/${key}`, {
    method: "PUT",
    body,
    headers: { "Content-Length": length },
    duplex: "half",
  } as RequestInit);

describe("the file gate", () => {
  it("keeps a file, tells its size, and deletes it", async () => {
    const { bucket, kept } = fakeBucket();
    expect((await filesGate(put(KEY, "Örnek sonuç"), bucket, fixed)).status).toBe(204);
    expect(Buffer.from(kept.get(KEY)?.bytes ?? []).toString()).toBe("Örnek sonuç");
    expect(kept.get(KEY)?.sha256).toBeUndefined();

    const head = await filesGate(new Request(`${BASE}/${KEY}`, { method: "HEAD" }), bucket, fixed);
    expect(head.status).toBe(204);
    expect(head.headers.get("X-Size")).toBe(String(Buffer.byteLength("Örnek sonuç")));

    const gone = await filesGate(
      new Request(`${BASE}/${KEY}`, { method: "DELETE" }),
      bucket,
      fixed,
    );
    expect(gone.status).toBe(204);
    expect(kept.has(KEY)).toBe(false);
    const after = await filesGate(new Request(`${BASE}/${KEY}`, { method: "HEAD" }), bucket, fixed);
    expect(after.status).toBe(404);
  });

  it("asks R2 to check a raw copy against its SHA-256", async () => {
    const { bucket, kept } = fakeBucket();
    expect((await filesGate(put(RAW, "x"), bucket, fixed)).status).toBe(204);
    expect(kept.get(RAW)?.sha256).toBe(SHA);
  });

  it("keeps an empty file", async () => {
    const { bucket, kept } = fakeBucket();
    const request = new Request(`${BASE}/${KEY}`, {
      method: "PUT",
      headers: { "Content-Length": "0" },
    });
    expect((await filesGate(request, bucket, fixed)).status).toBe(204);
    expect(kept.get(KEY)?.bytes.byteLength).toBe(0);
  });

  it("keeps nothing when the body is longer or shorter than its length", async () => {
    for (const length of ["3", "30"]) {
      const { bucket, kept } = fakeBucket();
      const answer = await filesGate(put(KEY, "Örnek sonuç", length), bucket, fixed);
      expect(answer.status).toBe(400);
      expect(kept.size).toBe(0);
    }
  });

  it("refuses a put without a length, or with one that is not a number", async () => {
    const { bucket, asked } = fakeBucket();
    const none = new Request(`${BASE}/${KEY}`, { method: "PUT" });
    expect((await filesGate(none, bucket, fixed)).status).toBe(411);
    for (const length of ["-1", "1.5", "ornek"]) {
      const request = new Request(`${BASE}/${KEY}`, {
        method: "PUT",
        headers: { "Content-Length": length },
      });
      expect((await filesGate(request, bucket, fixed)).status).toBe(400);
    }
    expect(asked()).toBe(0);
  });

  it("throws away an upload in parts, and a gone one is fine", async () => {
    const { bucket, aborted } = fakeBucket();
    const abort = (id: string) =>
      filesGate(new Request(`${BASE}/${KEY}?upload=${id}`, { method: "DELETE" }), bucket, fixed);
    expect((await abort("ornek-upload-1")).status).toBe(204);
    expect(aborted).toEqual([[KEY, "ornek-upload-1"]]);
    expect((await abort("gone")).status).toBe(204);
    expect((await abort("broken")).status).toBe(502);
  });

  it("answers 400 to a key that is not plain, before the bucket is asked", async () => {
    const { bucket, asked } = fakeBucket();
    for (const path of ["brains//x", "", "brains/a%20b", "brains/x/"]) {
      const request = new Request(`${BASE}/${path}`, { method: "HEAD" });
      expect((await filesGate(request, bucket, fixed)).status, path).toBe(400);
    }
    expect(asked()).toBe(0);
  });

  it("sees a dot segment already folded by the URL parser, so the key it checks is the folded one", () => {
    // Real requests never carry "..": this pins that fact, so nobody trusts the gate to see one.
    expect(new Request(`${BASE}/brains/%2e%2e/x`).url).toBe(`${BASE}/x`);
    expect(new Request(`${BASE}/brains/a/../../x`).url).toBe(`${BASE}/x`);
  });

  it("does nothing but put, head, delete and abort", async () => {
    const { bucket, asked } = fakeBucket();
    for (const method of ["GET", "POST", "PATCH", "OPTIONS"]) {
      const answer = await filesGate(new Request(`${BASE}/${KEY}`, { method }), bucket, fixed);
      expect(answer.status, method).toBe(405);
    }
    const extra = await filesGate(
      new Request(`${BASE}/${KEY}?list=1`, { method: "HEAD" }),
      bucket,
      fixed,
    );
    expect(extra.status).toBe(400);
    const twice = await filesGate(
      new Request(`${BASE}/${KEY}?upload=a&x=1`, { method: "DELETE" }),
      bucket,
      fixed,
    );
    expect(twice.status).toBe(400);
    expect(asked()).toBe(0);
  });
});
