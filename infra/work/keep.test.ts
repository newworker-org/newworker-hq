import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// host.ts takes WorkerEntrypoint from the Workers runtime, which wrangler supplies.
vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));

import host, { WorkLoop } from "./host.js";
import {
  awakeMs,
  type ContainerLike,
  type FetcherLike,
  keepRunning,
  LOOP_SETTINGS,
  type LoopNamespace,
  loopEnv,
} from "./keep.js";
import { keepDoor } from "./keep-door.js";

const SECRETS = {
  ACCESS_DATABASE_URL: "postgresql://hq_access:ornek@ornek.example.com/neondb",
  ANTHROPIC_API_KEY: "sk-ant-ornek",
  HQ_SERPER_KEY: "ornek-serper",
};
const VARS = { HQ_WORK_SLOTS: "3", WORK_AWAKE_MINUTES: "15" };
const ENV = { ...SECRETS, ...VARS };

const FILES: FetcherLike = { fetch: async () => new Response(null, { status: 204 }) };
const KEEP: FetcherLike = { fetch: async () => new Response(null, { status: 204 }) };
const gates = () => ({ files: FILES, keep: KEEP });

function fakeContainer(running: boolean) {
  const calls = {
    start: [] as Record<string, string>[],
    internet: [] as boolean[],
    timeout: [] as number[],
    intercepts: [] as [string, FetcherLike][],
    signals: [] as number[],
  };
  const container: ContainerLike = {
    running,
    start(options) {
      calls.start.push(options.env);
      calls.internet.push(options.enableInternet);
    },
    async setInactivityTimeout(ms) {
      calls.timeout.push(ms);
    },
    async interceptOutboundHttp(addr, binding) {
      calls.intercepts.push([addr, binding]);
    },
    signal(signo) {
      calls.signals.push(signo);
    },
  };
  return { container, calls };
}

function fakeLoop(status = 200) {
  const asked: { name: string; url: string }[] = [];
  const loop: LoopNamespace = {
    idFromName: (name) => ({ name }),
    get: (id) => ({
      fetch: async (url) => {
        asked.push({ name: (id as { name: string }).name, url });
        return new Response("running", { status });
      },
    }),
  };
  return { loop, asked };
}

describe("the loop's environment", () => {
  it("is only the loop's own settings, never the rest of the Worker's", () => {
    const env = loopEnv({
      ...ENV,
      DATABASE_URL: "postgresql://owner:ornek@ornek.example.com/neondb",
      CLOUDFLARE_API_TOKEN: "ornek",
      FILES: {},
      WORK_LOOP: {},
    });
    expect(Object.keys(env).sort()).toEqual(
      ["ACCESS_DATABASE_URL", "ANTHROPIC_API_KEY", "HQ_SERPER_KEY", "HQ_WORK_SLOTS"].sort(),
    );
    expect(env).not.toHaveProperty("DATABASE_URL");
    for (const name of Object.keys(env)) expect(LOOP_SETTINGS).toContain(name);
  });

  it("stops, and names it, when ACCESS_DATABASE_URL is not set", () => {
    const { ACCESS_DATABASE_URL: _gone, ...rest } = ENV;
    expect(() => loopEnv(rest)).toThrow("ACCESS_DATABASE_URL not set on the Worker hq-work");
    expect(() => loopEnv({ ...ENV, ACCESS_DATABASE_URL: " " })).toThrow("ACCESS_DATABASE_URL");
  });

  it("starts without a model key or a serper key: the loop says why itself", () => {
    const env = loopEnv({ ACCESS_DATABASE_URL: SECRETS.ACCESS_DATABASE_URL, HQ_SERPER_KEY: "" });
    expect(Object.keys(env)).toEqual(["ACCESS_DATABASE_URL"]);
  });
});

describe("how long the loop stays up", () => {
  it("reads WORK_AWAKE_MINUTES", () => {
    expect(awakeMs(ENV)).toBe(15 * 60_000);
    expect(awakeMs({ WORK_AWAKE_MINUTES: "360" })).toBe(360 * 60_000);
  });

  it("refuses minutes outside 1 to 360, or none", () => {
    for (const raw of ["0", "361", "1.5", "", "fifteen", undefined]) {
      expect(() => awakeMs({ WORK_AWAKE_MINUTES: raw })).toThrow("from 1 to 360");
    }
  });
});

describe("keeping the loop running", () => {
  it("starts a stopped container with its settings, the two doors and the Internet", async () => {
    const { container, calls } = fakeContainer(false);
    expect(await keepRunning({ container }, { ...ENV, DATABASE_URL: "x" }, gates)).toBe("started");
    expect(calls.start).toEqual([
      {
        ...SECRETS,
        HQ_WORK_SLOTS: "3",
        HQ_FILES_URL: "http://files.hq-work.internal",
        HQ_WORK_KEEP_URL: "http://keep.hq-work.internal",
      },
    ]);
    expect(calls.internet).toEqual([true]);
    expect(calls.intercepts).toEqual([
      ["files.hq-work.internal", FILES],
      ["keep.hq-work.internal", KEEP],
    ]);
    expect(calls.timeout).toEqual([15 * 60_000]);
  });

  it("with the loop's own R2 key, names no file gate and sets up only the keep door (thread J)", async () => {
    const { container, calls } = fakeContainer(false);
    const keys = {
      R2_ENDPOINT: "https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com",
      R2_BUCKET: "hq-files",
      R2_ACCESS_KEY_ID: "a".repeat(32),
      R2_SECRET_ACCESS_KEY: "b".repeat(64),
    };
    expect(await keepRunning({ container }, { ...ENV, ...keys }, gates)).toBe("started");
    expect(calls.start[0]).toMatchObject(keys);
    expect(calls.start[0]).not.toHaveProperty("HQ_FILES_URL");
    expect(calls.intercepts).toEqual([["keep.hq-work.internal", KEEP]]);
  });

  it("does not start a running container again, nor set its doors again, but keeps it up", async () => {
    const { container, calls } = fakeContainer(true);
    const made = vi.fn(gates);
    expect(await keepRunning({ container }, ENV, made)).toBe("running");
    expect(await keepRunning({ container }, ENV, made)).toBe("running");
    expect(calls.start).toEqual([]);
    expect(calls.intercepts).toEqual([]);
    expect(made).not.toHaveBeenCalled();
    expect(calls.timeout).toEqual([15 * 60_000, 15 * 60_000]);
  });

  it("starts nothing when a setting is wrong", async () => {
    const { container, calls } = fakeContainer(false);
    await expect(
      keepRunning({ container }, { ...ENV, WORK_AWAKE_MINUTES: "0" }, gates),
    ).rejects.toThrow();
    await expect(
      keepRunning({ container }, { ...ENV, ACCESS_DATABASE_URL: "" }, gates),
    ).rejects.toThrow("ACCESS_DATABASE_URL");
    expect(calls.start).toEqual([]);
    expect(calls.intercepts).toEqual([]);
  });

  it("says so when the Durable Object has no container", async () => {
    await expect(keepRunning({}, ENV, gates)).rejects.toThrow("no container");
  });
});

describe("a door that could not be set", () => {
  it("stops the container with SIGTERM, so the next call starts it again with both doors", async () => {
    const { container, calls } = fakeContainer(false);
    let refuse = true;
    container.interceptOutboundHttp = async (addr, binding) => {
      if (refuse) throw new Error("intercept refused");
      calls.intercepts.push([addr, binding]);
    };
    await expect(keepRunning({ container }, ENV, gates)).rejects.toThrow("intercept refused");
    expect(calls.signals).toEqual([15]);
    refuse = false;
    expect(await keepRunning({ container }, ENV, gates)).toBe("started");
    expect(calls.intercepts.map(([addr]) => addr)).toEqual([
      "files.hq-work.internal",
      "keep.hq-work.internal",
    ]);
  });
});

describe("the Worker", () => {
  it("asks the one Durable Object main on each timer", async () => {
    const { loop, asked } = fakeLoop();
    await host.scheduled(undefined, { WORK_LOOP: loop, FILES: {} as never });
    expect(asked).toEqual([{ name: "main", url: "https://work-loop/keep" }]);
  });

  it("fails the timer's run when the Durable Object fails", async () => {
    const { loop } = fakeLoop(500);
    await expect(
      host.scheduled(undefined, { WORK_LOOP: loop, FILES: {} as never }),
    ).rejects.toThrow("(500)");
  });

  it("has the press wake and the timer, and no address (wrangler.jsonc): only a binding reaches fetch", () => {
    expect(Object.keys(host).sort()).toEqual(["fetch", "scheduled"]);
  });

  it("the press wake: a POST to / keeps the loop up; anything else does nothing (task G7E)", async () => {
    const { loop, asked } = fakeLoop();
    const env = { WORK_LOOP: loop, FILES: {} as never };
    expect(
      (await host.fetch(new Request("https://hq-work/", { method: "POST" }), env)).status,
    ).toBe(204);
    expect(asked).toEqual([{ name: "main", url: "https://work-loop/keep" }]);
    expect((await host.fetch(new Request("https://hq-work/"), env)).status).toBe(405);
    expect(
      (await host.fetch(new Request("https://hq-work/x", { method: "POST" }), env)).status,
    ).toBe(404);
    expect(asked).toHaveLength(1);
  });

  it("the press wake answers 502 when the Durable Object fails", async () => {
    const { loop } = fakeLoop(500);
    const answer = await host.fetch(new Request("https://hq-work/", { method: "POST" }), {
      WORK_LOOP: loop,
      FILES: {} as never,
    });
    expect(answer.status).toBe(502);
  });

  it("two calls at once (a press and the timer) start one loop", async () => {
    // As Cloudflare's container API page says: start() sets running at once.
    let running = false;
    const starts: number[] = [];
    const container: ContainerLike = {
      get running() {
        return running;
      },
      start() {
        starts.push(1);
        running = true;
      },
      async setInactivityTimeout() {},
      async interceptOutboundHttp() {
        await new Promise((r) => setTimeout(r, 5));
      },
      signal() {},
    };
    const exports = { FilesGate: vi.fn(() => FILES), KeepDoor: vi.fn(() => KEEP) };
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const object = new WorkLoop({ container, exports }, {
      ...ENV,
      ...fakeLoop(),
      FILES: {},
    } as never);
    const answers = await Promise.all([
      object.fetch(new Request("https://work-loop/keep")),
      object.fetch(new Request("https://work-loop/keep")),
    ]);
    expect((await Promise.all(answers.map((a) => a.text()))).sort()).toEqual([
      "running",
      "started",
    ]);
    expect(starts).toHaveLength(1);
    log.mockRestore();
  });

  it("a call that fails does not stop the next one", async () => {
    let failOnce = true;
    const container: ContainerLike = {
      running: true,
      start() {},
      async setInactivityTimeout() {
        if (failOnce) {
          failOnce = false;
          throw new Error("not now");
        }
      },
      async interceptOutboundHttp() {},
      signal() {},
    };
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const object = new WorkLoop({ container }, { ...ENV, ...fakeLoop(), FILES: {} } as never);
    await expect(object.fetch(new Request("https://work-loop/keep"))).rejects.toThrow("not now");
    expect(await (await object.fetch(new Request("https://work-loop/keep"))).text()).toBe(
      "running",
    );
    log.mockRestore();
  });
});

describe("the keep door", () => {
  it("keeps the loop up on a POST to /", async () => {
    const { loop, asked } = fakeLoop();
    const answer = await keepDoor(
      new Request("http://keep.hq-work.internal/", { method: "POST" }),
      loop,
    );
    expect(answer.status).toBe(204);
    expect(asked).toEqual([{ name: "main", url: "https://work-loop/keep" }]);
  });

  it("does nothing else", async () => {
    const { loop, asked } = fakeLoop();
    expect((await keepDoor(new Request("http://keep.hq-work.internal/"), loop)).status).toBe(405);
    expect(
      (await keepDoor(new Request("http://keep.hq-work.internal/x", { method: "POST" }), loop))
        .status,
    ).toBe(404);
    expect(asked).toEqual([]);
  });

  it("answers 502 when the Durable Object fails", async () => {
    const { loop } = fakeLoop(500);
    const answer = await keepDoor(
      new Request("http://keep.hq-work.internal/", { method: "POST" }),
      loop,
    );
    expect(answer.status).toBe(502);
  });
});

describe("the pause (HQ_PAUSED)", () => {
  it("starts nothing, and asks a running container to stop", async () => {
    const asleep = fakeContainer(false);
    expect(await keepRunning(asleep, { ...ENV, HQ_PAUSED: "on" }, gates)).toBe("paused");
    expect(asleep.calls.start).toEqual([]);
    expect(asleep.calls.signals).toEqual([]);

    const awake = fakeContainer(true);
    expect(await keepRunning(awake, { ...ENV, HQ_PAUSED: "on" }, gates)).toBe("paused");
    expect(awake.calls.signals).toEqual([15]);
    // Its time is not made longer.
    expect(awake.calls.timeout).toEqual([]);
  });

  it("is on in production", () => {
    const text = readFileSync(join(import.meta.dirname, "wrangler.jsonc"), "utf8");
    expect(text.slice(0, text.indexOf('\n  "env": {'))).toContain('"HQ_PAUSED": "on"');
  });
});
