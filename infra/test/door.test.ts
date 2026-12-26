// The app's own address, tried as a stranger and as somebody who is signed in: door.ts, sessions.ts and mail-out.ts.

import { beforeEach, describe, expect, it } from "vitest";
import { customersDoor, visitorOf } from "./door.js";
import { mailOut } from "./mail-out.js";
import { ASKS_A_DAY, type SessionStore, WRONG_CODES, withSession } from "./sessions.js";

const HOME = "https://app.ornek.example";
const TOKEN = "t".repeat(43);
const COOKIE = "__Host-hq_customer";
const FILES: Record<string, string> = {
  "/door.html": "the door",
  "/index.html": "our side",
  "/share.html": "a share",
  "/assets/a.js": "script",
  "/favicon.svg": "<svg/>",
};

/** What got as far as the container. */
let inside: Request[];
let answer: () => Response;
let kept: Map<string, unknown>;
let now: number;
let counted: string[];
let full: boolean;
const store: SessionStore = {
  get: async <T>(k: string) => kept.get(k) as T | undefined,
  put: async (k, v) => void kept.set(k, v),
  delete: async (k) => kept.delete(k),
  list: async <T>({ prefix }: { prefix: string }) =>
    new Map([...kept].filter(([k]) => k.startsWith(prefix))) as Map<string, T>,
};
const limit = (name: string) => ({
  limit: async ({ key }: { key: string }) => {
    counted.push(`${name} ${key}`);
    return { success: !full };
  },
});
beforeEach(() => {
  inside = [];
  counted = [];
  full = false;
  kept = new Map();
  now = Date.parse("2026-12-26T09:00:00Z");
  answer = () => Response.json({ ok: true });
});

const visit = (path: string, init: RequestInit = {}) =>
  customersDoor(
    new Request(path.startsWith("http") ? path : `${HOME}${path}`, init),
    {
      HQ_ADDRESS: HOME,
      LIMIT_STRANGER: limit("stranger"),
      LIMIT_ANYBODY: limit("anybody"),
      ASSETS: {
        fetch: async (r) => {
          const file = FILES[new URL(r.url).pathname];
          return file === undefined ? new Response(null, { status: 404 }) : new Response(file);
        },
      },
    },
    (request) =>
      withSession(
        store,
        request,
        () => now,
        async () => {
          inside.push(request);
          return answer();
        },
      ),
  );
const post = (path: string, headers: Record<string, string> = {}) =>
  visit(path, {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin", ...headers },
    body: "{}",
  });
const signIn = async () => {
  answer = () =>
    Response.json(
      { ok: true },
      { headers: { "set-cookie": `${COOKIE}=${TOKEN}; Path=/; Secure; HttpOnly` } },
    );
  await post("/api/c/sign-in");
  answer = () => Response.json({ ok: true });
  inside = [];
};
const sessions = () => [...kept.keys()].filter((k) => k.startsWith("session:"));
const signedIn = { headers: { cookie: `${COOKIE}=${TOKEN}` } };

describe("a stranger", () => {
  it("gets the built page of the door, and the container sleeps on", async () => {
    for (const path of ["/c", "/c/giris", "/c/davet/x", "/c/alan/takim/7"]) {
      const page = await visit(path);
      expect([page.status, await page.text()], path).toEqual([200, "the door"]);
      expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect(page.headers.get("strict-transport-security")).toBe("max-age=31536000");
    }
    expect(await (await visit("/assets/a.js")).text()).toBe("script");
    expect((await visit("/")).headers.get("location")).toBe("/c");
    expect(inside).toEqual([]);
  });

  it.each([
    ...[
      "/index.html",
      "/share.html",
      "/door.html",
      "/p/x",
      "/cases",
      "/cases/runs/1",
      "/musteriler",
    ],
    ...["/api/me", "/api/health", "/api/customers", "/api/p/x", "/api", "/api/c", "/api/c/../me"],
    ...["/assets/../index.html", "/assets/none.js", "/api/%63/session", "//api/me", "/C/giris"],
  ])("finds nothing at %s", async (path) => {
    const said = await visit(`${HOME}${path}`, { headers: { "cf-access-jwt-assertion": "a.b.c" } });
    expect(said.status).toBe(404);
    expect(inside).toEqual([]);
  });

  it("is told to sign in for every call but the open ones, with no cookie and with a made-up one", async () => {
    for (const path of ["/api/c/session", "/api/c/work/home", "/api/c/hub/frame", "/api/c/people"])
      for (const cookie of [null, `${COOKIE}=${"x".repeat(43)}`, COOKIE]) {
        const said = await visit(path, cookie === null ? {} : { headers: { cookie } });
        expect([said.status, await said.json()]).toEqual([401, { error: "not_signed_in" }]);
        expect(said.headers.get("cache-control")).toBe("no-store");
      }
    expect((await post("/api/c/work/teams/x/runs")).status).toBe(401);
    expect(inside).toEqual([]);
  });

  it("may ask for a code, try one, open an invitation and read a calendar, and is counted for it", async () => {
    await post("/api/c/code", { "cf-connecting-ip": "192.0.2.7" });
    await post("/api/c/sign-in");
    await visit("/api/c/invitations/abc");
    await visit(`/api/c/calendar/${TOKEN}.ics`);
    expect(inside.map((r) => new URL(r.url).pathname)).toEqual([
      ...["/api/c/code", "/api/c/sign-in", "/api/c/invitations/abc"],
      `/api/c/calendar/${TOKEN}.ics`,
    ]);
    expect(counted.slice(0, 2)).toEqual(["anybody 192.0.2.7", "stranger 192.0.2.7"]);
    inside = [];
    full = true;
    expect((await post("/api/c/code")).status).toBe(429);
    expect(inside).toEqual([]);
  });

  it("cannot say that Access let them in, or send a form from another site", async () => {
    await post("/api/c/code", { "cf-access-jwt-assertion": "a.b.c", "Cf-Access-Anything": "1" });
    expect([...(inside[0]?.headers.keys() ?? [])].filter((h) => h.startsWith("cf-access"))).toEqual(
      [],
    );
    for (const headers of [
      ["sec-fetch-site", "cross-site"],
      ["origin", "https://ornek.example"],
      ["x-a", "b"],
    ] as [string, string][]) {
      const said = await visit("/api/c/code", { method: "POST", headers: [headers], body: "{}" });
      expect(said.status).toBe(403);
    }
    expect(inside).toHaveLength(1);
  });

  it("is sent from http to https", async () => {
    const said = await visit("http://app.ornek.example/c/giris?a=1");
    expect([said.status, said.headers.get("location")]).toEqual([308, `${HOME}/c/giris?a=1`]);
  });
});

describe("one visitor without a session", () => {
  const from = (ip: string) => ({ "cf-connecting-ip": ip });
  const wrong = () => {
    answer = () => Response.json({ error: "wrong_code" }, { status: 403 });
  };

  it("is stopped before the service would lock the address, and others are not", async () => {
    wrong();
    for (let i = 0; i < WRONG_CODES; i++)
      expect((await post("/api/c/sign-in", from("192.0.2.7"))).status).toBe(403);
    const stopped = await post("/api/c/sign-in", from("192.0.2.7"));
    expect(stopped.status).toBe(423);
    expect(await stopped.json()).toEqual({ error: "locked", until: "2026-12-26T09:15:00.000Z" });
    expect(inside).toHaveLength(WRONG_CODES);
    expect((await post("/api/c/sign-in", from("192.0.2.8"))).status).toBe(403);
    now += 15 * 60_000;
    expect((await post("/api/c/sign-in", from("192.0.2.7"))).status).toBe(403);
  });

  it("begins at nothing again after the right code", async () => {
    for (let round = 0; round < 2; round++) {
      wrong();
      for (let i = 1; i < WRONG_CODES; i++) await post("/api/c/sign-in", from("192.0.2.7"));
      answer = () => Response.json({ ok: true });
      expect((await post("/api/c/sign-in", from("192.0.2.7"))).status).toBe(200);
    }
  });

  it("asks so often a day and not more, and is forgotten the day after", async () => {
    for (let i = 0; i < ASKS_A_DAY; i++) await post("/api/c/code", from("192.0.2.7"));
    expect((await post("/api/c/code", from("192.0.2.7"))).status).toBe(429);
    expect((await visit("/api/c/invitations/x", { headers: from("192.0.2.7") })).status).toBe(429);
    expect(inside).toHaveLength(ASKS_A_DAY);
    expect(JSON.stringify([...kept])).not.toContain("192.0.2.7");
    now += 24 * 60 * 60_000;
    expect((await post("/api/c/code", from("192.0.2.8"))).status).toBe(200);
    expect([...kept.keys()].filter((k) => k.startsWith("asked:"))).toHaveLength(1);
  });
});

describe("somebody who signed in", () => {
  it("goes on with the session that was started here, and only its hash is kept", async () => {
    await signIn();
    expect((await visit("/api/c/work/home", signedIn)).status).toBe(200);
    expect(inside).toHaveLength(1);
    expect(JSON.stringify([...kept])).not.toContain(TOKEN);
  });

  it("an older browser without Sec-Fetch-Site may change things from our own page", async () => {
    await signIn();
    const headers = { ...signedIn.headers, origin: HOME };
    await visit("/api/c/hub/acts/x", { method: "POST", headers, body: "{}" });
    expect(inside[0]?.headers.get("sec-fetch-site")).toBe("same-origin");
  });

  it("is forgotten after signing out, after the service said no, and after 30 days", async () => {
    await signIn();
    await post("/api/c/sign-out", signedIn.headers);
    expect(sessions()).toEqual([]);
    await signIn();
    answer = () => Response.json({ error: "not_signed_in" }, { status: 401 });
    await visit("/api/c/session", signedIn);
    expect(sessions()).toEqual([]);
    await signIn();
    now += 30 * 24 * 60 * 60_000;
    expect((await visit("/api/c/session", signedIn)).status).toBe(401);
    expect(inside).toEqual([]);
  });

  it("a wrong code starts nothing", async () => {
    answer = () => Response.json({ error: "wrong_code" }, { status: 403 });
    await post("/api/c/sign-in");
    expect(sessions()).toEqual([]);
  });
});

it("a home's whole IPv6 network is one visitor", () => {
  const of = (ip: string) => visitorOf(new Request(HOME, { headers: { "cf-connecting-ip": ip } }));
  expect(of("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2");
  expect(of("2001:db8:1:2::9")).toBe("2001:db8:1:2");
  expect(of("2001:db8::9")).toBe("2001:db8:0:0");
  expect(of("192.0.2.7")).toBe("192.0.2.7");
});

describe("the way out for mails", () => {
  const sent: unknown[] = [];
  const env = {
    MAIL_FROM: "giris@app.ornek.example",
    MAIL: { send: async (m: unknown) => sent.push(m) },
  };
  const ask = (body: unknown, more = {}) =>
    mailOut(new Request("http://192.0.2.1/", { method: "POST", body: JSON.stringify(body) }), {
      ...env,
      ...more,
    });
  const good = { to: "a@ornek.example", subject: "Kod", text: "123456" };
  it("sends one plain mail from our address and from no other", async () => {
    expect((await ask(good)).status).toBe(202);
    expect(sent).toEqual([{ from: { email: env.MAIL_FROM, name: "newworker" }, ...good }]);
    expect((await ask({ ...good, from: "x@ornek.example" })).status).toBe(400);
    expect((await ask({ ...good, to: ["a@ornek.example"] })).status).toBe(400);
    expect((await ask({ ...good, subject: "Örnek\r\nBcc: x@ornek.example" })).status).toBe(400);
  });
  it("says so when it was not sent", async () => {
    const send = async () => Promise.reject(new Error("no"));
    expect((await ask(good, { MAIL: { send } })).status).toBe(502);
    expect((await ask(good, { MAIL: undefined })).status).toBe(503);
  });
  it("the small version sends to its one mailbox, whichever of the five signs in, and to nobody else", async () => {
    const only = { MAIL_ONLY_TO: "kisi@ornek.example" };
    sent.length = 0;
    for (const to of ["kisi@ornek.example", "kisi+kerem@ornek.example"])
      expect((await ask({ ...good, to }, only)).status).toBe(202);
    expect(sent.map((m) => (m as { to: string }).to)).toEqual(Array(2).fill(only.MAIL_ONLY_TO));
    for (const to of ["a@ornek.example", "kisi@baska.example", "kisi2@ornek.example"])
      expect((await ask({ ...good, to }, only)).status).toBe(403);
    expect(sent).toHaveLength(2);
  });
});
