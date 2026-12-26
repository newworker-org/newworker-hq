// When the test copy's container is up, and when it sleeps (keep.ts). A container and a storage that only remember.

import { beforeEach, describe, expect, it } from "vitest";
import {
  type ContainerLike,
  counts,
  look,
  type Port,
  type StateLike,
  settingsFor,
  visit,
} from "./keep.js";

const MINUTE = 60_000;
const ENV = {
  HQ_ENV: "production",
  CF_ACCESS_TEAM_DOMAIN: "ornek.cloudflareaccess.com",
  CF_ACCESS_AUD: "ornek-aud",
  ACCESS_DATABASE_URL: "postgresql://hq_access:ornek@db.example.com/ornek",
  ANTHROPIC_API_KEY: "sk-ant-ornek",
  PARALLEL_API_KEY: "ornek",
  HQ_TOTAL_NEEDED: "on",
  DEPLOY: "one",
};
const open = (path = "/", init: RequestInit = {}) =>
  new Request(`https://hq-test.ornek.workers.dev${path}`, init);
const page = (path = "/") => open(path, { headers: { "sec-fetch-mode": "navigate" } });
const news = () => open("/api/jobs");

/** What the container's two ports answer, and all that was done to it. */
class Copy implements ContainerLike {
  running = false;
  images = { hq: "registry.example/hq@sha256:1" };
  labels: Record<string, string> = {};
  busy: boolean | "no answer" = false;
  stopsOnSignal = true;
  /** How many times the page server refuses the connection before it answers. */
  cold = 0;
  done: string[] = [];
  env: Record<string, string> = {};
  asked: Request[] = [];
  timeout = 0;

  start(options: Parameters<ContainerLike["start"]>[0]) {
    if (this.running) throw new Error("already running");
    this.running = true;
    this.labels = options.labels;
    this.env = options.env;
    this.done.push(`start ${options.instance} ${options.image}`);
  }
  async inspect() {
    return this.running ? { image: this.images.hq, labels: this.labels } : null;
  }
  signal(n: number) {
    this.done.push(`signal ${n}`);
    if (this.stopsOnSignal) this.running = false;
  }
  async destroy() {
    this.done.push("destroy");
    this.running = false;
  }
  async setInactivityTimeout(ms: number) {
    this.timeout = ms;
  }
  getTcpPort(port: number): Port {
    return {
      fetch: async (request) => {
        const r = request instanceof Request ? request : new Request(request);
        if (!this.running) throw new Error("not running");
        if (port === 8788) {
          if (this.busy === "no answer") throw new Error("no answer");
          return Response.json({ busy: this.busy });
        }
        if (this.cold > 0) {
          this.cold -= 1;
          throw new Error("connection refused");
        }
        this.asked.push(r);
        return new Response(`page of ${new URL(r.url).pathname}`);
      },
    };
  }
}

let now = 0;
let copy: Copy;
let kept: Map<string, unknown>;
let alarm: number | null;
let state: StateLike;
const tools = {
  now: () => now,
  wait: async (ms: number) => {
    now += ms;
  },
};
const asks = (request: Request, env: Record<string, unknown> = ENV) =>
  visit(state, env, request, tools);
/** Lets the clock run and answers each alarm on its minute, for so many minutes. */
async function pass(minutes: number) {
  const end = now + minutes * MINUTE;
  while (alarm !== null && alarm <= end) {
    now = Math.max(now, alarm);
    alarm = null;
    await look(state, tools);
  }
  now = Math.max(now, end);
}

beforeEach(() => {
  now = Date.parse("2026-12-25T09:00:00Z");
  copy = new Copy();
  kept = new Map();
  alarm = null;
  state = {
    container: copy,
    storage: {
      get: async <T>(k: string) => kept.get(k) as T | undefined,
      put: async (k, v) => void kept.set(k, v),
      delete: async (k) => kept.delete(k),
      list: async <T>() => new Map(kept) as Map<string, T>,
      getAlarm: async () => alarm,
      setAlarm: async (at) => {
        alarm = at;
      },
    },
  };
});

describe("the way out for mails", () => {
  const MAIL = { ...ENV, MAIL_URL: "http://192.0.2.1/" };
  it("stands before the container does, and leads to this Worker", async () => {
    const out = {};
    const way = copy as Copy & {
      interceptOutboundHttp?: (a: string, to: unknown) => Promise<void>;
    };
    way.interceptOutboundHttp = async (address, to) => {
      expect(to).toBe(out);
      copy.done.push(`mails ${address}`);
    };
    await visit({ ...state, exports: { MailOut: out } }, MAIL, page(), tools);
    expect(copy.done[0]).toBe("mails 192.0.2.1");
    expect(copy.done[1]).toMatch(/^start/);
    expect(copy.env.MAIL_URL).toBe("http://192.0.2.1/");
  });
  it("is needed when the container is told of it: else codes would be lost without a word", async () => {
    await expect(visit(state, MAIL, page(), tools)).rejects.toThrow("nothing takes the mails");
    expect(copy.running).toBe(false);
  });
});

describe("what counts as use", () => {
  it.each<[string, Request, boolean]>([
    ["opening a page", page("/"), true],
    ["a customer's page that asks while somebody is at it", open("/api/c/work/home"), true],
    [
      "the same page with nobody at it",
      open("/api/c/work/home", { headers: { "x-hq-unattended": "1" } }),
      false,
    ],
    ["a calendar program", open(`/api/c/calendar/${"k".repeat(43)}.ics`), false],
    ["a change", open("/api/brains/x/ask", { method: "POST" }), true],
    ["reading something new", open("/api/brains/x"), true],
    ["the page asking for news of jobs", open("/api/jobs"), false],
    ["of one job", open("/api/jobs/5f0c"), false],
    ["of the queues", open("/api/queues?brain=x"), false],
    ["of a company's teams", open("/api/brains/x/teams"), false],
    ["of a team's jobs", open("/api/brains/x/teams/finders/jobs"), false],
    ["opening the page of a run", page("/cases/runs/5f0c"), true],
    ["that page asking for itself again", page("/cases/runs/5f0c?again=1"), false],
    ["another page with that word", page("/cases/5f0c?again=1"), true],
    ["stopping a run", open("/api/cases/run/stop", { method: "POST" }), true],
    ["stopping a job", open("/api/jobs/5f0c/stop", { method: "POST" }), true],
  ])("%s", (_, request, expected) => {
    expect(counts(request)).toBe(expected);
  });
});

describe("a visit", () => {
  it("starts the container once, waits for the page, and hands the visit on as it came", async () => {
    copy.cold = 4;
    const res = await asks(page("/musteri?x=1"));
    expect(await res.text()).toBe("page of /musteri");
    expect(copy.done).toEqual(["start standard-1 registry.example/hq@sha256:1"]);
    expect(copy.asked.at(-1)?.url).toBe("http://hq-test.ornek.workers.dev/musteri?x=1");
    await asks(page("/"));
    expect(copy.done).toHaveLength(1);
  });

  it("two at once start one container", async () => {
    copy.cold = 2;
    const both = await Promise.all([asks(page("/")), asks(page("/a"))]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(copy.done).toHaveLength(1);
  });

  it("carries a change with its body, once", async () => {
    const res = await asks(open("/api/x", { method: "POST", body: "Örnek" }));
    expect(res.status).toBe(200);
    expect(copy.asked.filter((r) => r.method === "POST")).toHaveLength(1);
    expect(await copy.asked.at(-1)?.text()).toBe("Örnek");
  });

  it("a page that only asks for news does not wake a sleeping copy", async () => {
    const res = await asks(news());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "asleep" });
    expect(copy.done).toEqual([]);
    expect(alarm).toBeNull();
  });

  it("the page of a run that asked for itself again doesn't either, and tells a person how", async () => {
    const res = await asks(page("/cases/runs/5f0c?again=1"));
    expect(res.status).toBe(503);
    expect(res.headers.get("content-type")).toMatch(/text\/html/);
    expect(await res.text()).toContain('href="/cases/runs/5f0c"');
    expect(copy.done).toEqual([]);
  });

  it("says so when the container does not answer in time", async () => {
    copy.cold = 10_000;
    const res = await asks(page("/"));
    expect(res.status).toBe(503);
    expect(await res.text()).toMatch(/still starting/i);
  });

  it("a page opened by a person after a deploy gets the new version, not in the middle of a job", async () => {
    await asks(page("/"));
    const after = { ...ENV, DEPLOY: "two" };
    copy.busy = true;
    await asks(page("/"), after);
    expect(copy.done).toHaveLength(1);
    copy.busy = false;
    await asks(news(), after);
    expect(copy.done).toHaveLength(1);
    await Promise.all([asks(page("/"), after), asks(page("/a"), after)]);
    expect(copy.done.slice(1)).toEqual(["destroy", expect.stringMatching(/^start/)]);
    expect(copy.labels).toEqual({ deploy: "two" });
  });
});

describe("sleep", () => {
  it("stops 15 to 20 minutes after the last use, and then nothing looks any more", async () => {
    await asks(page("/"));
    await pass(14);
    expect(copy.running).toBe(true);
    await pass(6);
    expect(copy.done.at(-1)).toBe("signal 15");
    await pass(2);
    expect(alarm).toBeNull();
    expect(copy.done).toHaveLength(2);
  });

  it("a forgotten tab does not keep it up", async () => {
    await asks(page("/"));
    for (let m = 0; m < 20; m++) {
      await pass(1);
      await asks(news());
    }
    expect(copy.running).toBe(false);
  });

  it("stays up while a job runs, also with nobody there, and sleeps after it", async () => {
    await asks(page("/"));
    copy.busy = true;
    await pass(5 * 60);
    expect(copy.running).toBe(true);
    expect(copy.timeout).toBeGreaterThan(5 * MINUTE);
    copy.busy = false;
    await pass(5);
    expect(copy.running).toBe(false);
  });

  it("a job that hangs ends 6 hours after the last use at the latest", async () => {
    await asks(page("/"));
    copy.busy = true;
    await pass(6 * 60 + 5);
    expect(copy.done.at(-1)).toBe("signal 15");
    expect(copy.running).toBe(false);
  });

  it("one that does not listen is stopped a minute later", async () => {
    await asks(page("/"));
    copy.stopsOnSignal = false;
    await pass(22);
    expect(copy.done.slice(1)).toEqual(["signal 15", "destroy"]);
  });

  it("one that no longer says whether it works is stopped at the third time", async () => {
    await asks(page("/"));
    copy.busy = "no answer";
    await pass(11);
    expect(copy.running).toBe(true);
    await pass(5);
    expect(copy.done.at(-1)).toBe("destroy");
  });

  it("a visit after sleep starts it again", async () => {
    await asks(page("/"));
    await pass(25);
    await asks(page("/"));
    expect(copy.running).toBe(true);
    expect(alarm).not.toBeNull();
  });
});

describe("its settings", () => {
  it("get their names from a list, and nothing else of the Worker goes in", () => {
    const out = settingsFor({ ...ENV, SOMETHING: "else", COPY: {} });
    expect(Object.keys(out).toSorted()).toEqual([
      ...["ACCESS_DATABASE_URL", "ANTHROPIC_API_KEY", "CF_ACCESS_AUD", "CF_ACCESS_TEAM_DOMAIN"],
      ...["HQ_ENV", "HQ_TOTAL_NEEDED", "PARALLEL_API_KEY"],
    ]);
  });
  it("without the database or the sign-in it does not start, and the names are said, no value", () => {
    const { ACCESS_DATABASE_URL: _, CF_ACCESS_AUD: __, ...rest } = ENV;
    expect(() => settingsFor(rest)).toThrow(/ACCESS_DATABASE_URL, CF_ACCESS_AUD/);
    const { ACCESS_DATABASE_URL } = ENV;
    const closed = settingsFor({ ...rest, ACCESS_DATABASE_URL, HQ_OUR_SIDE: "closed" });
    expect(closed.HQ_OUR_SIDE).toBe("closed");
  });
  it("the customer's hub has its login when there is one, and the copy starts without", () => {
    const hub = "postgresql://hq_customer:ornek@db.example.com/ornek";
    expect(settingsFor({ ...ENV, HUB_DATABASE_URL: hub }).HUB_DATABASE_URL).toBe(hub);
    expect(settingsFor(ENV)).not.toHaveProperty("HUB_DATABASE_URL");
  });
  it("without the word that a money limit must be there it does not start either", () => {
    const { HQ_TOTAL_NEEDED: _, ...rest } = ENV;
    expect(() => settingsFor(rest)).toThrow(/HQ_TOTAL_NEEDED/);
  });
});
