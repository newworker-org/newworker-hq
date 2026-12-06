// Hashes a file without holding it: in a Web Worker when the page has them, on the page when it has
// not. One job at a time (the queue asks for them in order).

import { hashHere } from "./hash-core.js";
import type { Source } from "./source.js";

let worker: Worker | null = null;
let next = 0;

function theWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  worker ??= new Worker(new URL("./hash.worker.ts", import.meta.url), { type: "module" });
  return worker;
}

export function hashSource(source: Source, progress?: (done: number) => void): Promise<string> {
  const w = theWorker();
  if (w === null) return hashHere(source, progress);
  const id = ++next;
  return new Promise<string>((done, fail) => {
    const listen = (
      event: MessageEvent<{ id: number; sha256?: string; done?: number; error?: string }>,
    ) => {
      if (event.data.id !== id) return;
      if (event.data.error !== undefined) {
        w.removeEventListener("message", listen);
        fail(new Error(event.data.error));
      } else if (event.data.sha256 !== undefined) {
        w.removeEventListener("message", listen);
        done(event.data.sha256);
      } else if (event.data.done !== undefined) progress?.(event.data.done);
    };
    w.addEventListener("message", listen);
    w.postMessage({ id, source });
  });
}
