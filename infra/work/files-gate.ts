// The file gate: the worker loop's kept files, in R2 through the Worker hq-work's own binding
// FILES. The container reaches it at http://files.hq-work.internal, which Cloudflare's outbound
// intercept sends here (keep.ts); it has no other address. The loop's store on Node (task G7C,
// services/access/src/platform/gate.ts) is its only caller.
//
// It does four things and nothing else, the calls of services/access/src/platform/worker.ts
// r2Store that the loop needs:
//   PUT    /<key>                with Content-Length: keeps the body whole, or nothing
//   HEAD   /<key>                204 with X-Size, or 404
//   DELETE /<key>                deletes it (one that is not there is fine)
//   DELETE /<key>?upload=<id>    throws away an upload in parts (one that is gone is fine)
// A key that is not plain is 400 before the bucket is asked. Any other method is 405, any other
// form of request 400. No body and no key is ever logged: the answers carry a status only.

import { isPlainKey } from "../../services/access/src/storage-keys.js";

/** The parts of the R2 binding the gate uses. */
export type GateBucket = {
  put(
    key: string,
    value: ReadableStream<Uint8Array>,
    options?: { sha256?: string },
  ): Promise<unknown>;
  head(key: string): Promise<{ size: number } | null>;
  delete(key: string): Promise<void>;
  resumeMultipartUpload(key: string, uploadId: string): { abort(): Promise<void> };
};

/** A stream that lets exactly `bytes` bytes through: the Worker's own FixedLengthStream. */
export type FixedLength = (bytes: number) => TransformStream<Uint8Array, Uint8Array>;

const workerFixedLength: FixedLength = (bytes) => {
  const Fixed = (
    globalThis as {
      FixedLengthStream?: new (bytes: number) => TransformStream<Uint8Array, Uint8Array>;
    }
  ).FixedLengthStream;
  if (!Fixed) throw new Error("FixedLengthStream is missing: this is not a Worker.");
  return new Fixed(bytes);
};

/** A raw copy's key ends in its SHA-256 (storage-keys.ts), so R2 checks the body against it. */
const RAW_KEY = /^brains\/[0-9a-f-]{36}\/raw\/([0-9a-f]{64})$/;

/** An R2 upload id is opaque; this only keeps out what no id holds. */
const UPLOAD_ID = /^[A-Za-z0-9._~+/=-]{1,1024}$/;

/** A Content-Length: a whole number of bytes, written as digits only. */
const LENGTH = /^\d{1,15}$/;

/** The path of an address, without its leading "/", its query or its fragment. */
const PATH = /^https?:\/\/[^/?#]*\/([^?#]*)/;

const answer = (status: number, headers?: Record<string, string>) =>
  new Response(null, headers ? { status, headers } : { status });

const ALLOW = { Allow: "PUT, HEAD, DELETE" };

export async function filesGate(
  request: Request,
  bucket: GateBucket,
  fixedLength: FixedLength = workerFixedLength,
): Promise<Response> {
  // request.url is already parsed: a "..", "." or "%2e%2e" segment is folded before this line,
  // so those cannot be seen here. What is left must still be a plain key. The loop's own store
  // (services/access/src/platform/gate.ts) refuses a key that is not plain before it sends.
  const key = PATH.exec(request.url)?.[1] ?? "";
  const url = new URL(request.url);
  if (!isPlainKey(key)) return answer(400);
  const method = request.method;
  if (method !== "PUT" && method !== "HEAD" && method !== "DELETE") return answer(405, ALLOW);

  const asked = [...url.searchParams.keys()];
  const upload = url.searchParams.get("upload");
  if (method === "DELETE" && upload !== null) {
    if (asked.length !== 1 || !UPLOAD_ID.test(upload)) return answer(400);
    try {
      await bucket.resumeMultipartUpload(key, upload).abort();
    } catch (cause) {
      // An upload that is already gone (completed, aborted, or older than R2 keeps it) is fine.
      if (!/no such upload|NoSuchUpload|does not exist/i.test(String(cause))) return answer(502);
    }
    return answer(204);
  }
  if (asked.length > 0) return answer(400);

  try {
    if (method === "HEAD") {
      const found = await bucket.head(key);
      return found ? answer(204, { "X-Size": String(found.size) }) : answer(404);
    }
    if (method === "DELETE") {
      await bucket.delete(key);
      return answer(204);
    }
  } catch {
    return answer(502);
  }

  // PUT.
  const length = request.headers.get("Content-Length");
  if (length === null) return answer(411);
  if (!LENGTH.test(length)) return answer(400);
  const bytes = Number(length);
  let seen = 0;
  let ended = false;
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      seen += chunk.byteLength;
      controller.enqueue(chunk);
    },
    flush() {
      ended = true;
    },
  });
  const body = request.body ?? new Blob([]).stream();
  const sha256 = RAW_KEY.exec(key)?.[1];
  try {
    await bucket.put(
      key,
      body.pipeThrough(counter).pipeThrough(fixedLength(bytes)),
      sha256 ? { sha256 } : {},
    );
  } catch {
    // A body of another length keeps nothing; the count tells it from any other failure.
    if (seen > bytes || (ended && seen !== bytes)) return answer(400);
    return answer(502);
  }
  return answer(204);
}
