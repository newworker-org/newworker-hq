// The hashing itself, used by the worker and, where a page has no Workers (a test), on the page.

import { sha256OfBlob } from "./sha256.js";
import type { Source } from "./source.js";

export async function hashHere(source: Source, progress?: (done: number) => void): Promise<string> {
  return sha256OfBlob(source.blob, progress);
}
