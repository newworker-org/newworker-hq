// The loop's files in production (task G7C): a FileStore that talks to the file gate of the Worker hq-work
// (infra/work/files-gate.ts, task G7B). The loop runs in a container; its HTTP to http://files.hq-work.internal is
// taken by Cloudflare to the gate, which keeps the bytes in R2 (hq-files) with the Worker's own binding. So the loop's
// kept result lists stand under the same keys the HQ page and the record service read, and an upload the access
// Worker opened is aborted with the binding that opened it. No R2 key exists for this.
//
// The gate answers four calls: PUT /<key> (with Content-Length), HEAD /<key> (204 with X-Size, or 404),
// DELETE /<key>, DELETE /<key>?upload=<id>. The loop never opens an upload, so the three part calls throw here.
// The store sends nothing to an address that is not http://….internal: such a base throws when the store is made.

import { isPlainKey } from "../storage-keys.js";
import type { FileStore } from "./types.js";

/** Throws unless `base` is an http:// address on a host ending in ".internal", with no path, query or login. */
function gateOrigin(base: string): string {
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new Error("The file gate's address is not an address.");
  }
  if (
    url.protocol !== "http:" ||
    !url.hostname.endsWith(".internal") ||
    url.username !== "" ||
    url.password !== "" ||
    (url.pathname !== "/" && url.pathname !== "") ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw new Error(
      "The file gate's address must be http://<name>.internal, with nothing after the host.",
    );
  }
  return url.origin;
}

function plain(key: string): void {
  if (!isPlainKey(key)) throw new Error("This storage key is not a plain relative path.");
}

function notHere(): never {
  throw new Error("Uploads in parts are not on the loop's store: the loop never opens one.");
}

export function gateStore(base: string, fetchFn: typeof fetch = globalThis.fetch): FileStore {
  const origin = gateOrigin(base);
  const at = (key: string) => `${origin}/${key}`;

  /** Any answer but 2xx throws, with its status only (never a key or a body). */
  async function call(url: string, init: RequestInit, also404 = false): Promise<Response | null> {
    const res = await fetchFn(url, init);
    if (also404 && res.status === 404) {
      await res.body?.cancel();
      return null;
    }
    if (res.status < 200 || res.status > 299) {
      await res.body?.cancel();
      throw new Error(`The file gate answered ${res.status}.`);
    }
    return res;
  }

  return {
    async put(key, body, bytes) {
      plain(key);
      if (!Number.isSafeInteger(bytes) || bytes < 0) {
        throw new Error("The length of a kept file must be a whole number of bytes.");
      }
      const res = await call(at(key), {
        method: "PUT",
        body,
        headers: { "Content-Length": String(bytes) },
        duplex: "half",
      } as RequestInit);
      await res?.body?.cancel();
    },
    startParts: async () => notHere(),
    putPart: async () => notHere(),
    finishParts: async () => notHere(),
    async abortParts(key, uploadId) {
      plain(key);
      const res = await call(`${at(key)}?upload=${encodeURIComponent(uploadId)}`, {
        method: "DELETE",
      });
      await res?.body?.cancel();
    },
    async size(key) {
      plain(key);
      const res = await call(at(key), { method: "HEAD" }, true);
      if (res === null) return null;
      await res.body?.cancel();
      const raw = res.headers.get("X-Size") ?? "";
      if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
        throw new Error("The file gate gave no size.");
      }
      return Number(raw);
    },
    async remove(key) {
      plain(key);
      const res = await call(at(key), { method: "DELETE" });
      await res?.body?.cancel();
    },
  };
}
