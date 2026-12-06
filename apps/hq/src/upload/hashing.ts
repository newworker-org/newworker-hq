// Hashes a file without holding it: in a Web Worker when the page has them, on the page when it has
// not, or when the worker cannot load or dies. One job at a time (the queue asks for them in order).

import { type Hashed, hashAndCount } from "./hash-core.js";
import type { Source } from "./source.js";

type Reply = { id: number; sha256?: string; pages?: number | null; done?: number; error?: string };
type Open = {
  source: Source;
  pdf: boolean;
  progress: ((done: number) => void) | undefined;
  done: (hashed: Hashed) => void;
  fail: (cause: Error) => void;
};

let worker: Worker | null = null;
let broken = false;
let next = 0;
const open = new Map<number, Open>();

/** The worker is gone (it did not load, or it died): its open jobs are hashed here instead. */
function lost() {
  broken = true;
  worker?.terminate();
  worker = null;
  const jobs = [...open.values()];
  open.clear();
  for (const job of jobs) hashAndCount(job.source, job.pdf, job.progress).then(job.done, job.fail);
}

function theWorker(): Worker | null {
  if (broken || typeof Worker === "undefined") return null;
  if (worker === null) {
    try {
      worker = new Worker(new URL("./hash.worker.ts", import.meta.url), { type: "module" });
    } catch {
      broken = true;
      return null;
    }
    worker.addEventListener("message", (event: MessageEvent<Reply>) => {
      const job = open.get(event.data.id);
      if (!job) return;
      if (event.data.error !== undefined) {
        open.delete(event.data.id);
        job.fail(new Error(event.data.error));
      } else if (event.data.sha256 !== undefined) {
        open.delete(event.data.id);
        job.done({ sha256: event.data.sha256, pages: event.data.pages ?? null });
      } else if (event.data.done !== undefined) job.progress?.(event.data.done);
    });
    worker.addEventListener("error", lost);
    worker.addEventListener("messageerror", lost);
  }
  return worker;
}

/** The hash of a file, and for a PDF (`pdf`) its page count read in the same pass. */
export function hashAndPages(
  source: Source,
  pdf: boolean,
  progress?: (done: number) => void,
): Promise<Hashed> {
  const w = theWorker();
  if (w === null) return hashAndCount(source, pdf, progress);
  const id = ++next;
  return new Promise<Hashed>((done, fail) => {
    open.set(id, { source, pdf, progress, done, fail });
    try {
      w.postMessage({ id, source, pdf });
    } catch {
      lost();
    }
  });
}

export async function hashSource(
  source: Source,
  progress?: (done: number) => void,
): Promise<string> {
  return (await hashAndPages(source, false, progress)).sha256;
}
