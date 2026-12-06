// The hashing itself, used by the worker and, where a page has no Workers (a test), on the page.

import { PdfCounter } from "./pages.js";
import { Sha256, sha256OfBlob } from "./sha256.js";
import { type Source, streamOf } from "./source.js";

export type Hashed = { sha256: string; pages: number | null };

/** The hash, and for a PDF (`pdf`) the page count seen in the same pass. */
export async function hashAndCount(
  source: Source,
  pdf: boolean,
  progress?: (done: number) => void,
): Promise<Hashed> {
  const counter = pdf ? new PdfCounter() : null;
  const sha256 = await hashPass(source, progress, counter ? (p) => counter.feed(p) : undefined);
  return { sha256, pages: counter?.result() ?? null };
}

export async function hashHere(source: Source, progress?: (done: number) => void): Promise<string> {
  return hashPass(source, progress);
}

async function hashPass(
  source: Source,
  progress?: (done: number) => void,
  each?: (piece: Uint8Array) => void,
): Promise<string> {
  if (source.kind === "blob") return sha256OfBlob(source.blob, progress, each);
  // A deflated member is inflated as it is hashed, and checked against its CRC-32 and size at the end.
  const hash = new Sha256();
  let done = 0;
  const reader = streamOf(source).getReader();
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    each?.(next.value);
    hash.update(next.value);
    done += next.value.length;
    progress?.(done);
  }
  return hash.digest();
}
