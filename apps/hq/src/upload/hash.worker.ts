// Runs in a module Web Worker: hashes what the page sends, 8 MiB at a time, so the page keeps drawing.

import { hashHere } from "./hash-core.js";
import type { Source } from "./source.js";

type Job = { id: number; source: Source };

self.onmessage = async (event: MessageEvent<Job>) => {
  const { id, source } = event.data;
  try {
    const sha256 = await hashHere(source, (done) => self.postMessage({ id, done }));
    self.postMessage({ id, sha256 });
  } catch (cause) {
    self.postMessage({ id, error: cause instanceof Error ? cause.message : String(cause) });
  }
};
