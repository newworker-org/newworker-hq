// The Worker's start (src/worker-start.ts) and its platform (src/platform/worker.ts), without
// Cloudflare: the bindings and the database are made in the test. That wrangler builds the
// Worker is checked by "wrangler deploy --dry-run" (docs/deploy.md); this file checks what the
// Worker does with its settings.

import { describe, expect, it } from "vitest";
import { nodeCrypto } from "../src/platform/node.js";
import type { DbClient, DbPool } from "../src/platform/types.js";
import { bindingAssets, hyperdrivePool, webCrypto } from "../src/platform/worker.js";
import { accessWorker, NOT_STARTED_TEXT, type WorkerEnv } from "../src/worker-start.js";
import { AUD, TEAM } from "./support/platform.js";

type Login = { login: string; superuser: boolean; owner: boolean; others: string[]; app: boolean };
const HQ_ACCESS: Login = {
  login: "hq_access",
  superuser: false,
  owner: false,
  others: [],
  app: true,
};

const NOTHING_DUE = { loop: false, reader: false };

/** A database that answers the login check as "login", and counts how often it is asked. */
function fakeDb(
  login: Login | Error,
  due: { loop: boolean; reader: boolean } | Error = NOTHING_DUE,
) {
  const seen = { connects: 0, loginChecks: 0 };
  const pool: DbPool = {
    async connect(): Promise<DbClient> {
      seen.connects++;
      if (login instanceof Error) throw login;
      return {
        query: async <R>(sql: string) => {
          if (sql.includes("session_user")) seen.loginChecks++;
          // The health check's facts: a Sunday, nothing due. Asleep, so nothing is silent.
          const house = {
            now: new Date("2026-12-13T09:00:00Z"),
            loop_beat: null,
            loop_took: null,
            loop_busy: false,
            reader_beat: null,
            reader_took: null,
            reader_busy: false,
            due_loop: 0,
            due_loop_no_card: 0,
            due_reader: 0,
          };
          if (sql.includes("loop_task") && due instanceof Error) throw due;
          const rows = sql.includes("session_user")
            ? [login]
            : sql.includes("loop_task")
              ? [due]
              : sql.includes("house_beat")
                ? [house]
                : [];
          const command = sql.trim().split(/\s+/)[0]?.toUpperCase() ?? "";
          return { rows: rows as R[], rowCount: rows.length, command };
        },
        release: () => {},
      };
    },
  };
  return { pool, seen };
}

const assets = {
  fetch: async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (path === "/index.html") {
      return new Response("<!doctype html><title>HQ</title>", {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    if (path === "/old") return new Response(null, { status: 307, headers: { location: "/" } });
    return new Response("Not found", { status: 404 });
  },
};

const PRODUCTION: WorkerEnv = {
  HQ_ENV: "production",
  CF_ACCESS_TEAM_DOMAIN: TEAM,
  CF_ACCESS_AUD: AUD,
  HYPERDRIVE: { connectionString: "postgres://hq_access:x@hyperdrive.local:5432/hq" },
  ASSETS: assets,
  FILES: {
    put: async () => ({}),
    createMultipartUpload: async () => ({ uploadId: "x" }),
    resumeMultipartUpload: () => {
      throw new Error("no");
    },
    head: async () => null,
    delete: async () => {},
  },
};

function worker(login: Login | Error) {
  const db = fakeDb(login);
  const logs: string[] = [];
  const w = accessWorker({ pool: () => db.pool, log: (line) => logs.push(line) });
  const ask = (path: string, env: WorkerEnv = PRODUCTION) =>
    w.fetch(new Request(`https://hq.example.com${path}`), env);
  return { ask, logs, seen: db.seen };
}

describe("the Worker refuses to start", () => {
  it("with DEV_SIGN_IN_EMAIL in production, without asking the database, for good", async () => {
    const w = worker(HQ_ACCESS);
    const env = { ...PRODUCTION, DEV_SIGN_IN_EMAIL: "ornek@example.com" };
    for (const path of ["/api/health", "/", "/api/me"]) {
      const answer = await w.ask(path, env);
      expect(answer.status).toBe(503);
      expect(await answer.text()).toBe(NOT_STARTED_TEXT);
    }
    expect(w.seen.connects).toBe(0);
    expect(w.logs).toHaveLength(1);
    expect(w.logs[0]).toMatch(/will not start\. DEV_SIGN_IN_EMAIL is set and HQ_ENV is production/);
  });

  it("in production without Cloudflare Access", async () => {
    const w = worker(HQ_ACCESS);
    const env = { ...PRODUCTION, CF_ACCESS_TEAM_DOMAIN: "", CF_ACCESS_AUD: "" };
    expect((await w.ask("/api/health", env)).status).toBe(503);
    expect(w.logs[0]).toMatch(/Cloudflare Access is not configured/);
  });

  it.each([
    ["HYPERDRIVE", /HYPERDRIVE binding is missing/],
    ["ASSETS", /ASSETS binding is missing/],
    ["FILES", /FILES binding \(the R2 bucket\) is missing/],
  ])("without the %s binding", async (name, why) => {
    const w = worker(HQ_ACCESS);
    const env = { ...PRODUCTION, [name]: undefined };
    expect((await w.ask("/api/health", env)).status).toBe(503);
    expect(w.logs[0]).toMatch(why);
  });

  it("signed in as the owner, and asks again on the next request", async () => {
    const w = worker({ ...HQ_ACCESS, login: "hq", owner: true });
    expect((await w.ask("/api/health")).status).toBe(503);
    expect((await w.ask("/api/health")).status).toBe(503);
    expect(w.logs).toHaveLength(2);
    expect(w.logs[0]).toMatch(/could not start yet.*"hq", which can skip the Brain seal/);
  });

  it("while the database does not answer, and asks again on the next request", async () => {
    const w = worker(new Error("connect ETIMEDOUT"));
    expect((await w.ask("/api/health")).status).toBe(503);
    expect((await w.ask("/api/health")).status).toBe(503);
    expect(w.seen.connects).toBe(2);
  });
});

describe("the Worker, started", () => {
  it("checks the login once, then serves the app", async () => {
    const w = worker(HQ_ACCESS);
    const health = await w.ask("/api/health");
    expect(health.status).toBe(200);
    // The health address reads the database on every call (alarm 1); the login is checked only once.
    expect(await health.json()).toEqual({ ok: true, alarms: [] });
    const checks = w.seen.loginChecks;
    const connects = w.seen.connects;
    expect((await w.ask("/api/health")).status).toBe(200);
    expect(w.seen.loginChecks).toBe(checks);
    expect(w.seen.connects).toBeGreaterThan(connects);
    expect(w.logs).toContain("database login: hq_access");
  });

  it("a share link's call uses the HYPERDRIVE_GUEST pool, never the hq_access one", async () => {
    const main = fakeDb(HQ_ACCESS);
    const guest = { connects: 0, from: "" };
    const logs: string[] = [];
    const w = accessWorker({
      pool: () => main.pool,
      guestPool: (binding) => {
        guest.from = binding.connectionString;
        return {
          async connect(): Promise<DbClient> {
            guest.connects++;
            throw new Error("the guest's database is a fake here");
          },
        };
      },
      log: (line) => logs.push(line),
    });
    const env: WorkerEnv = {
      ...PRODUCTION,
      HYPERDRIVE_GUEST: { connectionString: "postgres://hq_guest:x@hyperdrive.local:5432/hq" },
    };
    expect((await w.fetch(new Request("https://hq.example.com/api/health"), env)).status).toBe(200);
    const before = main.seen.connects;
    const page = `https://hq.example.com/api/p/${"a".repeat(43)}/page`;
    const answer = await w.fetch(new Request(page, { headers: { "x-share-code": "000000" } }), env);
    expect(answer.status).toBe(500);
    expect(guest.from).toBe("postgres://hq_guest:x@hyperdrive.local:5432/hq");
    expect(guest.connects).toBeGreaterThan(0);
    // The share link's call did not touch the hq_access pool.
    expect(main.seen.connects).toBe(before);
    expect(logs.join("\n")).not.toMatch(/no HYPERDRIVE_GUEST/);
  });

  it("without HYPERDRIVE_GUEST it still serves, the share link's calls answer 500, and the log says why once", async () => {
    const w = worker(HQ_ACCESS);
    const page = `/api/p/${"a".repeat(43)}/page`;
    expect((await w.ask("/api/health")).status).toBe(200);
    const before = w.seen.connects;
    expect((await w.ask(page)).status).toBe(500);
    expect((await w.ask(page)).status).toBe(500);
    expect(w.logs.filter((l) => /no HYPERDRIVE_GUEST binding/.test(l))).toHaveLength(1);
    // On a Worker no line sends the reader to the Node setting.
    expect(w.logs.join("\n")).not.toMatch(/GUEST_DATABASE_URL/);
    expect(w.seen.connects).toBe(before);
  });

  it("every request needs a Cloudflare Access token in production", async () => {
    const w = worker(HQ_ACCESS);
    expect((await w.ask("/api/me")).status).toBe(401);
  });

  it("serves the built page for the page's own links, with the page route's headers", async () => {
    const w = worker(HQ_ACCESS);
    const page = await w.ask("/brains/ornek");
    expect(page.status).toBe(200);
    expect(page.headers.get("cache-control")).toBe("no-cache");
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await page.text()).toContain("<title>HQ</title>");
    expect((await w.ask("/assets/nothere.js")).status).toBe(404);
  });
});

describe("the Worker's platform", () => {
  it("assets: a 200 is the file, anything else is no file", async () => {
    const files = bindingAssets(assets);
    expect((await files.get("/index.html"))?.status).toBe(200);
    expect(await files.get("/nothere.js")).toBeNull();
    expect(await files.get("/old")).toBeNull();
    expect(await files.get("//elsewhere.example.com/x.js")).toBeNull();
    expect(await files.get("relative.js")).toBeNull();
  });

  it("Web Crypto gives what node:crypto gives", async () => {
    for (const text of ["", "ornek", "Örnek Kişi şğü"]) {
      expect(await webCrypto.sha256Hex(text)).toBe(await nodeCrypto.sha256Hex(text));
    }
    const token = webCrypto.randomToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(webCrypto.randomToken()).not.toBe(token);
  });

  it("the Hyperdrive pool makes one client per piece of work and closes it once", async () => {
    const made: { ended: number; onError?: (cause: Error) => void }[] = [];
    const logs: string[] = [];
    const pool = hyperdrivePool(
      "postgres://hq_access:x@hyperdrive.local/hq",
      (line) => logs.push(line),
      (url) => {
        expect(url).toBe("postgres://hq_access:x@hyperdrive.local/hq");
        const one: (typeof made)[number] = { ended: 0 };
        made.push(one);
        return {
          on: (_event: string, listener: (cause: Error) => void) => {
            one.onError = listener;
          },
          connect: async () => {},
          query: async () => ({ rows: [{ n: 1 }], rowCount: 1, command: "SELECT" }),
          end: async () => {
            one.ended++;
          },
        } as never;
      },
    );
    const first = await pool.connect();
    expect((await first.query("select 1 as n")).rows).toEqual([{ n: 1 }]);
    first.release();
    first.release(true);
    expect(made[0]?.ended).toBe(1);
    made[0]?.onError?.(new Error("This socket has been closed."));
    expect(logs).toEqual([]);

    const second = await pool.connect();
    made[1]?.onError?.(new Error("connection reset"));
    second.release();
    expect(made).toHaveLength(2);
    expect(logs).toEqual(["database connection lost: connection reset"]);
  });
});

describe("the wake timer (task G7E)", () => {
  function timed(due: { loop: boolean; reader: boolean } | Error, bound = true) {
    const db = fakeDb(HQ_ACCESS, due);
    const logs: string[] = [];
    const woke: string[] = [];
    const binding = (name: string) => ({
      fetch: async (url: string, init?: RequestInit) => {
        woke.push(`${name} ${init?.method} ${url}`);
        return new Response(null, { status: 204 });
      },
    });
    const env: WorkerEnv = bound
      ? { ...PRODUCTION, WORK_WAKE: binding("work"), RECORD_WAKE: binding("record") }
      : PRODUCTION;
    const w = accessWorker({ pool: () => db.pool, log: (line) => logs.push(line) });
    return { run: () => w.scheduled(undefined, env), logs, woke };
  }

  it("no work means no wake", async () => {
    const t = timed({ loop: false, reader: false });
    await t.run();
    expect(t.woke).toEqual([]);
  });

  it("wakes the loop when it has work due or running, and the reader when it has", async () => {
    const loop = timed({ loop: true, reader: false });
    await loop.run();
    expect(loop.woke).toEqual(["work POST https://hq-work/"]);
    const both = timed({ loop: true, reader: true });
    await both.run();
    expect(both.woke.sort()).toEqual([
      "record POST https://hq-record/",
      "work POST https://hq-work/",
    ]);
    expect(both.logs).toContain("wake timer: the file reader has work");
  });

  it("a missed press is caught: work left in the database is woken by the next run", async () => {
    const t = timed({ loop: true, reader: false });
    await t.run();
    await t.run();
    expect(t.woke).toEqual(["work POST https://hq-work/", "work POST https://hq-work/"]);
  });

  it("never fails: a database that does not answer, or no binding, is only logged", async () => {
    const down = timed(new Error("postgres://hq_access:ornek@host/db"));
    await expect(down.run()).resolves.toBeUndefined();
    expect(down.woke).toEqual([]);
    expect(down.logs.at(-1)).toBe("wake timer: the database did not answer: Error");
    const unbound = timed({ loop: true, reader: true }, false);
    await expect(unbound.run()).resolves.toBeUndefined();
    expect(unbound.logs.filter((l) => l.startsWith("wake: no binding"))).toHaveLength(2);
  });
});
