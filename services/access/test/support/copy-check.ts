// One check of a copy store, run on the folder stand-in (test/copies-store.test.ts) and on the real local R2 inside a
// Worker (test/r2-worker/worker.ts, from test/r2-store.test.ts): the same packed files go in under a copy's key, come
// back byte for byte, unpack to the same lines, and a removed file is gone. Örnek data only.

import { copyKey, packLines, sha256Hex, unpackLines } from "../../src/data/copies.js";
import type { FileStore } from "../../src/platform/types.js";

export const CHECK_BRAIN = "00000000-0000-4000-8000-00000000000a";
export const CHECK_COPY = "00000000-0000-4000-8000-0000000000c9";
export const CHECK_LINES = Array.from({ length: 2500 }, (_, i) =>
  JSON.stringify({ id: i, short: `Örnek bilgi ${i} 🙂` }),
);

export type CopyCheck = {
  key: string;
  rows: number;
  same: boolean;
  lines: number;
  sha: boolean;
  gone: boolean;
};

export async function copyStoreCheck(store: FileStore): Promise<CopyCheck> {
  if (!store.read) throw new Error("This store cannot read back.");
  let given = 0;
  const packed = await packLines(async () => {
    if (given >= CHECK_LINES.length) return null;
    const batch = CHECK_LINES.slice(given, given + 1000);
    given += batch.length;
    return batch;
  });
  const key = `${copyKey(CHECK_BRAIN, CHECK_COPY)}/claim.jsonl.gz`;
  await store.put(
    key,
    new Blob([packed.body as Uint8Array<ArrayBuffer>]).stream() as ReadableStream<Uint8Array>,
    packed.body.byteLength,
  );
  const back = (await store.read(key, packed.body.byteLength + 10)) ?? new Uint8Array();
  const same =
    back.byteLength === packed.body.byteLength && back.every((b, i) => b === packed.body[i]);
  const lines = await unpackLines(back);
  const sha = (await sha256Hex(back)) === (await sha256Hex(packed.body));
  await store.remove(key);
  const gone = (await store.size(key)) === null;
  return {
    key,
    rows: packed.rows,
    same,
    lines: lines.filter((l, i) => l === CHECK_LINES[i]).length,
    sha,
    gone,
  };
}

/** What every store must answer. */
export const COPY_CHECK_WANT = (key: string): CopyCheck => ({
  key,
  rows: CHECK_LINES.length,
  same: true,
  lines: CHECK_LINES.length,
  sha: true,
  gone: true,
});
