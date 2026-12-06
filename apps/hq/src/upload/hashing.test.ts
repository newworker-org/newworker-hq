// The hash worker that cannot load or dies must not stop the queue: the job is hashed on the page.

import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

class DeadWorker {
  static all: DeadWorker[] = [];
  listeners: Record<string, ((event: unknown) => void)[]> = {};
  terminated = false;
  constructor() {
    DeadWorker.all.push(this);
  }
  addEventListener(name: string, fn: (event: unknown) => void) {
    const list = this.listeners[name] ?? [];
    list.push(fn);
    this.listeners[name] = list;
  }
  postMessage() {
    // The module never loaded: an error event, and no answer.
    queueMicrotask(() => for_(this, "error"));
  }
  terminate() {
    this.terminated = true;
  }
}
function for_(w: DeadWorker, name: string) {
  for (const fn of w.listeners[name] ?? []) fn({});
}

describe("hashSource", () => {
  it("falls back to the page when the worker errors, and keeps doing so", async () => {
    vi.stubGlobal("Worker", DeadWorker);
    const { hashSource } = await import("./hashing.js");
    const file = new File(["abc"], "a.txt");
    const source = { kind: "blob", blob: file } as const;
    const want = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    expect(await hashSource(source)).toBe(want);
    expect(DeadWorker.all[0]?.terminated).toBe(true);
    // the next job does not wait on a dead worker either
    expect(await hashSource(source)).toBe(want);
    expect(DeadWorker.all).toHaveLength(1);
  });
});
