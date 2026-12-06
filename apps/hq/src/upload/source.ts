// What a queued file's bytes are: a blob (a file, or a stored member of a ZIP), or a deflated member of a
// ZIP. Plain data, so it can be sent to the hashing worker.

import { type Deflated, inflate } from "./zip.js";

export type Source = { kind: "blob"; blob: Blob } | ({ kind: "deflate" } & Deflated);

export const sizeOf = (source: Source): number =>
  source.kind === "blob" ? source.blob.size : source.size;

/** The member's bytes in order, each at most once through memory. */
export function streamOf(source: Source): ReadableStream<Uint8Array> {
  if (source.kind === "deflate") return inflate(source);
  const blob = source.blob;
  let at = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (at >= blob.size) return controller.close();
      controller.enqueue(new Uint8Array(await blob.slice(at, at + 8 * 1024 * 1024).arrayBuffer()));
      at += 8 * 1024 * 1024;
    },
  });
}

/** A deflated member is read once more for each pass over it: where the reader is, and what is left over. */
type Reading = {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  at: number;
  carry: Uint8Array;
  chain: Promise<unknown>;
};
const readings = new WeakMap<object, Reading>();

async function inflated(
  source: Source & { kind: "deflate" },
  from: number,
  to: number,
): Promise<Blob> {
  let r = readings.get(source);
  // Asked for something before the reader's place (a part sent again after a failure): start over.
  if (r && from < r.at) {
    await r.reader.cancel().catch(() => {});
    r = undefined;
  }
  if (!r) {
    r = {
      reader: inflate(source).getReader(),
      at: 0,
      carry: new Uint8Array(0),
      chain: Promise.resolve(),
    };
    readings.set(source, r);
  }
  const state = r;
  // Asks come in order but may overlap: one at a time, so the stream is read in one piece.
  const run = state.chain.then(async () => {
    const out: Uint8Array[] = [];
    let have = 0;
    while (state.at < to) {
      if (state.carry.length === 0) {
        const next = await state.reader.read();
        if (next.done) break;
        state.carry = next.value;
      }
      const chunk = state.carry;
      const skip = Math.max(0, from - state.at);
      const take = Math.min(chunk.length, to - state.at);
      if (skip < take) {
        out.push(chunk.subarray(skip, take));
        have += take - skip;
      }
      state.at += take;
      state.carry = chunk.subarray(take);
    }
    if (have !== to - from) throw new Error("A member is shorter than its ZIP says.");
    return new Blob(out as BlobPart[]);
  });
  state.chain = run.catch(() => {});
  return run;
}

/** The bytes from `from` up to `to`. For a deflated member they are read in order, so ask in order. */
export async function sliceOf(source: Source, from: number, to: number): Promise<Blob> {
  return source.kind === "blob" ? source.blob.slice(from, to) : inflated(source, from, to);
}
