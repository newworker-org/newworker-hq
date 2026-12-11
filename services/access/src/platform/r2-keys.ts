// The loop's files in R2 with its own access key (thread J, 10 Dec 2026): the key fallback of the file door.
//
// On production the loop's first research round failed: its HTTP to the file gate (http://files.hq-work.internal,
// src/platform/gate.ts) did not connect ("fetch failed"). The plan said: if the file door fails once, switch to the
// key fallback, no second try. So when the container is given R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID and
// R2_SECRET_ACCESS_KEY, the loop keeps its files with R2's S3-compatible API itself, signed with AWS Signature
// Version 4, as the record service does (services/record/src/record_service/r2.py, which this mirrors; no S3
// package is added). The key may only read and write objects in the one bucket (docs/deploy.md, step 9).
//
// It does the calls of the loop's store and nothing else: PUT (whole, with Content-MD5, so a changed body is
// refused), HEAD, DELETE, and DELETE ?uploadId= (throws away an upload in parts that the access Worker opened). The
// loop never opens an upload, so the three part calls throw. Keys are plain (storage-keys.ts), so they go into the
// path as they are. Errors carry a status only, never a key, a body or the endpoint.

import { createHash, createHmac } from "node:crypto";
import { isPlainKey } from "../storage-keys.js";
import { type FileStore, firstBytes } from "./types.js";

const ALGORITHM = "AWS4-HMAC-SHA256";
/** R2's own region name. Its S3 page says "auto". */
const REGION = "auto";
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
/** The longest one call may take, start to end. */
const CALL_MS = 60_000;

export type KeySettings = {
  /** https://<account id>.eu.r2.cloudflarestorage.com */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

/** The four settings from the environment, or null when none is set. Throws when only some are, or one is malformed. */
export function keySettings(env: NodeJS.ProcessEnv): KeySettings | null {
  const names = ["R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"] as const;
  const got = names.map((n) => env[n]?.trim() ?? "");
  // R2_BUCKET alone (wrangler.jsonc sets it as a var) is not a key: with no endpoint and no key, no key store.
  if (got[0] === "" && got[2] === "" && got[3] === "") return null;
  const missing = names.filter((_, i) => got[i] === "");
  if (missing.length > 0)
    throw new Error(`R2 for the loop's files: ${missing.join(", ")} not set.`);
  const [endpoint, bucket, accessKeyId, secretAccessKey] = got as [string, string, string, string];
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error("R2_ENDPOINT is not an address.");
  }
  if (
    url.protocol !== "https:" ||
    !/\.r2\.cloudflarestorage\.com$/.test(url.hostname) ||
    url.pathname !== "/"
  ) {
    throw new Error("R2_ENDPOINT must be https://<account id>[.eu].r2.cloudflarestorage.com");
  }
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket))
    throw new Error("R2_BUCKET is not a bucket name.");
  if (!/^[0-9a-f]{32}$/.test(accessKeyId))
    throw new Error("R2_ACCESS_KEY_ID must be 32 small hex letters.");
  if (!/^[0-9a-f]{64}$/.test(secretAccessKey))
    throw new Error("R2_SECRET_ACCESS_KEY must be 64 small hex letters.");
  return { endpoint: url.origin, bucket, accessKeyId, secretAccessKey };
}

const hmac = (key: Buffer | string, text: string) =>
  createHmac("sha256", key).update(text, "utf8").digest();
const sha256Hex = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

/** RFC 3986 encoding, as Signature Version 4 wants it for a query value. */
const uriEncode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/**
 * The headers that sign one request with AWS Signature Version 4: `headers` plus host, x-amz-date,
 * x-amz-content-sha256 and authorization. `path` is already canonical (plain keys need no escaping); `query` is
 * name to value, encoded here.
 */
export function sign(input: {
  method: string;
  host: string;
  path: string;
  query?: Record<string, string>;
  headers: Record<string, string>;
  payloadSha256: string;
  when: Date;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  service?: string;
}): Record<string, string> {
  const service = input.service ?? "s3";
  const amzDate = input.when
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const day = amzDate.slice(0, 8);
  const signed: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers))
    signed[k.toLowerCase()] = v.trim().split(/\s+/).join(" ");
  signed.host = input.host;
  signed["x-amz-date"] = amzDate;
  signed["x-amz-content-sha256"] = input.payloadSha256;
  const names = Object.keys(signed).sort();
  const query = Object.entries(input.query ?? {})
    .map(([k, v]) => [uriEncode(k), uriEncode(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const canonical = [
    input.method,
    input.path,
    query,
    names.map((n) => `${n}:${signed[n]}\n`).join(""),
    names.join(";"),
    input.payloadSha256,
  ].join("\n");
  const scope = `${day}/${input.region}/${service}/aws4_request`;
  const toSign = [ALGORITHM, amzDate, scope, sha256Hex(canonical)].join("\n");
  let key = hmac(`AWS4${input.secretAccessKey}`, day);
  for (const part of [input.region, service, "aws4_request"]) key = hmac(key, part);
  const signature = createHmac("sha256", key).update(toSign, "utf8").digest("hex");
  return {
    ...input.headers,
    host: input.host,
    "x-amz-date": amzDate,
    "x-amz-content-sha256": input.payloadSha256,
    authorization: `${ALGORITHM} Credential=${input.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`,
  };
}

function plain(key: string): void {
  if (!isPlainKey(key)) throw new Error("This storage key is not a plain relative path.");
}

function notHere(): never {
  throw new Error("Uploads in parts are not on the loop's store: the loop never opens one.");
}

/** The whole body, refused when it is not exactly `bytes` long. */
async function whole(body: ReadableStream<Uint8Array>, bytes: number): Promise<Uint8Array> {
  const out = new Uint8Array(bytes);
  let at = 0;
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.byteLength > bytes) {
      await reader.cancel();
      throw new Error("The body of a kept file is longer than its length.");
    }
    out.set(value, at);
    at += value.byteLength;
  }
  if (at !== bytes) throw new Error("The body of a kept file is shorter than its length.");
  return out;
}

export function keyStore(
  settings: KeySettings,
  fetchFn: typeof fetch = globalThis.fetch,
  now: () => Date = () => new Date(),
): FileStore {
  const host = new URL(settings.endpoint).host;

  /** One signed call. Any answer outside `ok` throws with its status only. */
  async function call(
    method: string,
    key: string,
    ok: number[],
    options: {
      query?: Record<string, string>;
      body?: Uint8Array;
      headers?: Record<string, string>;
    } = {},
  ): Promise<Response> {
    const path = `/${settings.bucket}/${key}`;
    const payload = options.body ? sha256Hex(options.body) : EMPTY_SHA256;
    const headers = sign({
      method,
      host,
      path,
      ...(options.query ? { query: options.query } : {}),
      headers: options.headers ?? {},
      payloadSha256: payload,
      when: now(),
      region: REGION,
      accessKeyId: settings.accessKeyId,
      secretAccessKey: settings.secretAccessKey,
    });
    const qs = options.query
      ? `?${Object.entries(options.query)
          .map(([k, v]) => `${uriEncode(k)}=${uriEncode(v)}`)
          .join("&")}`
      : "";
    delete headers.host; // fetch sets it from the address
    const res = await fetchFn(`${settings.endpoint}${path}${qs}`, {
      method,
      headers,
      ...(options.body ? { body: options.body } : {}),
      signal: AbortSignal.timeout(CALL_MS),
    });
    if (!ok.includes(res.status)) {
      await res.body?.cancel();
      throw new Error(`R2 answered ${res.status}.`);
    }
    return res;
  }

  return {
    async put(key, body, bytes) {
      plain(key);
      if (!Number.isSafeInteger(bytes) || bytes < 0) {
        throw new Error("The length of a kept file must be a whole number of bytes.");
      }
      const data = await whole(body, bytes);
      const md5 = createHash("md5").update(data).digest("base64");
      const res = await call("PUT", key, [200], {
        body: data,
        headers: { "content-length": String(bytes), "content-md5": md5 },
      });
      await res.body?.cancel();
    },
    startParts: async () => notHere(),
    putPart: async () => notHere(),
    finishParts: async () => notHere(),
    async abortParts(key, uploadId) {
      plain(key);
      if (!/^[A-Za-z0-9._~+/=-]{1,1024}$/.test(uploadId))
        throw new Error("This is not an upload id.");
      // 404: an upload that is gone already is fine.
      const res = await call("DELETE", key, [204, 200, 404], { query: { uploadId } });
      await res.body?.cancel();
    },
    async size(key) {
      plain(key);
      const res = await call("HEAD", key, [200, 404]);
      await res.body?.cancel();
      if (res.status === 404) return null;
      const n = Number(res.headers.get("content-length"));
      if (!Number.isSafeInteger(n) || n < 0) throw new Error("R2 gave no length for a kept file.");
      return n;
    },
    async remove(key) {
      plain(key);
      const res = await call("DELETE", key, [204, 200, 404]);
      await res.body?.cancel();
    },
    async read(key, maxBytes) {
      plain(key);
      const res = await call("GET", key, [200, 206, 404], {
        headers: { range: `bytes=0-${maxBytes - 1}` },
      });
      if (res.status === 404) {
        await res.body?.cancel();
        return null;
      }
      return res.body === null ? new Uint8Array(0) : firstBytes(res.body, maxBytes);
    },
  };
}
