// Runs in a module Web Worker: hashes what the page sends, 8 MiB at a time, so the page keeps drawing.

import { hashAndCount } from "./hash-core.js";
import type { Source } from "./source.js";

type Job = { id: number; source: Source; pdf?: boolean };

self.onmessage = async (event: MessageEvent<Job>) => {
  const { id, source, pdf } = event.data;
  try {
    const { sha256, pages } = await hashAndCount(source, pdf === true, (done) =>
      self.postMessage({ id, done }),
    );
    self.postMessage({ id, sha256, pages });
  } catch (cause) {
    self.postMessage({ id, error: cause instanceof Error ? cause.message : String(cause) });
  }
};
