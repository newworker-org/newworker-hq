// Hashes a file without holding it: in a Web Worker when the page has them, on the page when it has
// not, or when the worker cannot load or dies. One job at a time (the queue asks for them in order).

import { hashHere } from "./hash-core.js";
import type { Source } from "./source.js";

type Reply = { id: number; sha256?: string; done?: number; error?: string };
type Open = {
  source: Source;
  progress: ((done: number) => void) | undefined;
  done: (sha256: string) => void;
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
  for (const job of jobs) hashHere(job.source, job.progress).then(job.done, job.fail);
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
        job.done(event.data.sha256);
      } else if (event.data.done !== undefined) job.progress?.(event.data.done);
    });
    worker.addEventListener("error", lost);
    worker.addEventListener("messageerror", lost);
  }
  return worker;
}

export function hashSource(source: Source, progress?: (done: number) => void): Promise<string> {
  const w = theWorker();
  if (w === null) return hashHere(source, progress);
  const id = ++next;
  return new Promise<string>((done, fail) => {
    open.set(id, { source, progress, done, fail });
    try {
      w.postMessage({ id, source });
    } catch {
      lost();
    }
  });
}
