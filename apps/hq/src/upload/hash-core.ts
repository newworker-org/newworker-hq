// The hashing itself, used by the worker and, where a page has no Workers (a test), on the page.

import { Sha256, sha256OfBlob } from "./sha256.js";
import { type Source, streamOf } from "./source.js";

export async function hashHere(source: Source, progress?: (done: number) => void): Promise<string> {
  if (source.kind === "blob") return sha256OfBlob(source.blob, progress);
  // A deflated member is inflated as it is hashed, and checked against its CRC-32 and size at the end.
  const hash = new Sha256();
  let done = 0;
  const reader = streamOf(source).getReader();
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    hash.update(next.value);
    done += next.value.length;
    progress?.(done);
  }
  return hash.digest();
}
