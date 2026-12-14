// The press wake (src/platform/wake.ts, task G7E): whom a change wakes, the step of the app that wakes after the
// answer, and a binding that is missing or does not answer. Without Cloudflare: the bindings are made here.

import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import {
  bindingWake,
  type Wake,
  type WakeBinding,
  wakeFor,
  wakeStep,
} from "../src/platform/wake.js";

function fakeBinding(answer: number | Error = 204) {
  const calls: { url: string; method: string | undefined }[] = [];
  const binding: WakeBinding = {
    fetch: async (url, init) => {
      calls.push({ url, method: init?.method });
      if (answer instanceof Error) throw answer;
      return new Response(null, { status: answer });
    },
  };
  return { binding, calls };
}

function countingWake() {
  const woke = { loop: 0, reader: 0 };
  const wake: Wake = {
    loop: async () => {
      woke.loop++;
    },
    reader: async () => {
      woke.reader++;
    },
  };
  return { wake, woke };
}

describe("whom a change wakes", () => {
  it("a research round, an upload's finish, a file, a drop and Tekrar dene wake the loop and the file reader", () => {
    for (const path of [
      "/api/brains/ornek-sirket/research",
      "/api/brains/ornek-sirket/uploads/0b7c/finish",
      "/api/brains/ornek-sirket/files",
      "/api/brains/ornek-sirket/batches",
      "/api/jobs/0b7c/retry",
    ]) {
      expect(wakeFor("POST", path, 201), path).toEqual({ loop: true, reader: true });
    }
  });

  it("an Ask, a change, a mark or a report wakes the loop only", () => {
    for (const path of [
      "/api/brains/ornek-sirket/ask",
      "/api/brains/ornek-sirket/changes/0b7c/approve",
      "/api/brains/ornek-sirket/marks",
      "/api/brains/ornek-sirket/reports",
    ]) {
      expect(wakeFor("POST", path, 200), path).toEqual({ loop: true, reader: false });
    }
    expect(wakeFor("PATCH", "/api/brains/ornek-sirket/sections/s1", 200).loop).toBe(true);
    expect(wakeFor("PUT", "/api/brains/ornek-sirket/package", 200).loop).toBe(true);
  });

  it("a prospect's question through a share link wakes the loop: it queued the Answerer's task (F8)", () => {
    expect(wakeFor("POST", "/api/p/token/ask", 202)).toEqual({ loop: true, reader: false });
    expect(wakeFor("POST", "/api/p/token/ask/extra", 202)).toEqual({ loop: false, reader: false });
  });

  it("no work means no wake: a read, a refusal, a failure, a guest call, signing out, an upload's single part", () => {
    const none = { loop: false, reader: false };
    expect(wakeFor("GET", "/api/brains/ornek-sirket/research", 200)).toEqual(none);
    expect(wakeFor("HEAD", "/api/brains", 200)).toEqual(none);
    expect(wakeFor("POST", "/api/brains/ornek-sirket/research", 409)).toEqual(none);
    expect(wakeFor("POST", "/api/brains/ornek-sirket/research", 500)).toEqual(none);
    expect(wakeFor("POST", "/api/p/token/seen", 200)).toEqual(none);
    expect(wakeFor("POST", "/api/p/token/unlock", 200)).toEqual(none);
    expect(wakeFor("POST", "/api/p/token/ask", 429)).toEqual(none);
    expect(wakeFor("POST", "/api/sign-out", 200)).toEqual(none);
    expect(wakeFor("PUT", "/api/brains/ornek-sirket/uploads/0b7c/parts/3", 200)).toEqual(none);
    expect(wakeFor("POST", "/somewhere", 200)).toEqual(none);
  });
});

describe("the wake through the two service bindings", () => {
  it("posts with no body to the bound Worker", async () => {
    const work = fakeBinding();
    const record = fakeBinding();
    const lines: string[] = [];
    const wake = bindingWake({ loop: work.binding, reader: record.binding }, (l) => lines.push(l));
    await wake.loop();
    await wake.reader();
    expect(work.calls).toEqual([{ url: "https://hq-work/", method: "POST" }]);
    expect(record.calls).toEqual([{ url: "https://hq-record/", method: "POST" }]);
    expect(lines).toEqual([]);
  });

  it("a missing binding is said once in the log, and never throws", async () => {
    const lines: string[] = [];
    const wake = bindingWake({}, (l) => lines.push(l));
    await wake.loop();
    await wake.loop();
    await wake.reader();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("no binding for the worker loop");
    expect(lines[1]).toContain("no binding for the file reader");
  });

  it("a Worker that is not there (an old deploy) or answers 502 is logged by name only, and never throws", async () => {
    const lines: string[] = [];
    const secret = new Error("postgres://hq_access:ornek@host/db");
    const gone = bindingWake({ loop: fakeBinding(secret).binding }, (l) => lines.push(l));
    await expect(gone.loop()).resolves.toBeUndefined();
    const bad = bindingWake({ loop: fakeBinding(502).binding }, (l) => lines.push(l));
    await bad.loop();
    expect(lines).toEqual([
      "wake: the worker loop was not reached (Error); its work waits for the timer.",
      "wake: the worker loop answered 502; its work waits for the timer.",
    ]);
  });
});

describe("the step of the app that wakes after a change", () => {
  function app(wake?: Wake, status = 201) {
    const a = new Hono();
    a.use("/api/*", wakeStep(wake ? { wake } : {}));
    a.post("/api/brains/:slug/research", (c) => c.json({ ok: status < 300 }, status as 201));
    a.post("/api/brains/:slug/ask", (c) => c.json({ ok: true }, 201));
    a.get("/api/brains/:slug/research", (c) => c.json({ ok: true }));
    a.post("/api/brains/:slug/boom", () => {
      throw new Error("boom");
    });
    a.onError((_e, c) => c.json({ error: "server_error" }, 500));
    return a;
  }

  it("a research round wakes the loop and the reader; an Ask the loop", async () => {
    const { wake, woke } = countingWake();
    const a = app(wake);
    expect((await a.request("/api/brains/ornek/research", { method: "POST" })).status).toBe(201);
    expect(woke).toEqual({ loop: 1, reader: 1 });
    await a.request("/api/brains/ornek/ask", { method: "POST" });
    expect(woke).toEqual({ loop: 2, reader: 1 });
  });

  it("a read, a refusal or a failure wakes nobody", async () => {
    const { wake, woke } = countingWake();
    await app(wake).request("/api/brains/ornek/research");
    await app(wake, 409).request("/api/brains/ornek/research", { method: "POST" });
    expect((await app(wake).request("/api/brains/ornek/boom", { method: "POST" })).status).toBe(
      500,
    );
    expect(woke).toEqual({ loop: 0, reader: 0 });
  });

  it("a wake that does not answer leaves the person's answer as it was", async () => {
    const lines: string[] = [];
    const wake = bindingWake({ loop: fakeBinding(new Error("down")).binding }, (l) =>
      lines.push(l),
    );
    const answer = await app(wake).request("/api/brains/ornek/research", { method: "POST" });
    expect(answer.status).toBe(201);
    expect(await answer.json()).toEqual({ ok: true });
    expect(lines.some((l) => l.includes("not reached"))).toBe(true);
  });

  it("on the Worker the wake goes on after the reply (waitUntil)", async () => {
    let release = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    const waited: Promise<unknown>[] = [];
    const wake: Wake = { loop: () => held, reader: async () => {} };
    const answer = await app(wake).request(
      "/api/brains/ornek/ask",
      { method: "POST" },
      {},
      {
        waitUntil: (p: Promise<unknown>) => waited.push(p),
        passThroughOnException: () => {},
        props: {},
      },
    );
    expect(answer.status).toBe(201);
    expect(waited).toHaveLength(1);
    release();
    await waited[0];
  });

  it("without a wake (Node, tests) it does nothing", async () => {
    expect((await app().request("/api/brains/ornek/research", { method: "POST" })).status).toBe(
      201,
    );
  });
});
