// Sign-in, sessions and sign-out, against a real database, signed in as hq_access.

import { createHash } from "node:crypto";
import { apiError, meReply, signOutReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readSettings } from "../../src/settings.js";
import {
  accessKeyPair,
  accessSettings,
  b64url,
  devSettings,
  TEAM,
  tokenParts,
} from "../support/platform.js";
import { addPerson, asOwner, cookieFrom, harness, unique } from "./support.js";

const HOUR = 60 * 60 * 1000;
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

let pair: Awaited<ReturnType<typeof accessKeyPair>>;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  pair = await accessKeyPair();
  h = harness(accessSettings(), { accessKeys: pair.keys });
});
afterAll(() => h.end());

const errorOf = (json: unknown) => apiError.parse(json).error;

async function sessionsOf(personId: string) {
  return asOwner<{
    token_sha256: string;
    created_at: Date;
    last_seen_at: Date;
    expires_at: Date;
    ended_at: Date | null;
    agent: string | null;
  }>(
    "select token_sha256, created_at, last_seen_at, expires_at, ended_at, agent from session where person_id = $1 order by created_at",
    [personId],
  );
}

/** Signs a person in with a good Access token. Returns the cookie for the next calls. */
async function signedIn(email: string) {
  const reply = await h.call("/api/me", { token: await pair.token({ email }, h.clock.now()) });
  expect(reply.status).toBe(200);
  const cookie = cookieFrom(reply.setCookie);
  if (!cookie) throw new Error("no session cookie");
  return cookie;
}

describe("no sign-in", () => {
  it.each([
    ["GET", "/api/me"],
    ["GET", "/api/brains"],
    ["GET", "/api/brains/newworker"],
    ["POST", "/api/brains"],
    ["GET", "/api/no-such-call"],
  ] as const)("%s %s answers 401 not_signed_in", async (method, path) => {
    const reply = await h.call(path, {
      method,
      body: method === "POST" ? { name: "Örnek", kind: "company" } : undefined,
    });
    expect(reply.status).toBe(401);
    expect(errorOf(reply.json)).toBe("not_signed_in");
    expect(reply.setCookie).toBeNull();
  });

  it("GET /api/health needs none", async () => {
    expect((await h.call("/api/health")).status).toBe(200);
  });
});

describe("with Cloudflare Access", () => {
  it("a good token for a listed person: the person, and a new session", async () => {
    const person = await addPerson(h.data, { name: "Örnek Kurucu" });
    const reply = await h.call("/api/me", {
      token: await pair.token({ email: person.email.toUpperCase() }, h.clock.now()),
      headers: { "user-agent": "Ornek-Browser/1.0" },
    });
    expect(reply.status).toBe(200);
    expect(meReply.parse(reply.json)).toEqual({
      person: { id: person.id, name: "Örnek Kurucu", email: person.email, role: "founder" },
    });

    // The cookie: HttpOnly, SameSite=Lax, the whole site, 12 hours. Not Secure on plain http
    // in development (production is below).
    const line = reply.setCookie ?? "";
    expect(line).toMatch(/^hq_session=[A-Za-z0-9_-]{43};/);
    expect(line).toMatch(/; HttpOnly/);
    expect(line).toMatch(/; SameSite=Lax/);
    expect(line).toMatch(/; Path=\//);
    expect(line).toMatch(/; Max-Age=43200/);
    expect(line).not.toMatch(/Secure/);

    // The database holds the token's SHA-256, never the token.
    const token = (cookieFrom(line) ?? "").split("=")[1] ?? "";
    const rows = await sessionsOf(person.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.token_sha256).toBe(sha256(token));
    expect(rows[0]?.token_sha256).not.toContain(token);
    expect(rows[0]?.expires_at.getTime()).toBe(h.clock.now().getTime() + 12 * HOUR);
    expect(rows[0]?.agent).toBe("Ornek-Browser/1.0");
    const anywhere = await asOwner<{ n: number }>(
      "select count(*)::int as n from session where token_sha256 = $1 or ip = $1 or agent = $1",
      [token],
    );
    expect(anywhere[0]?.n).toBe(0);
  });

  it("with a session the token is not needed, and no second session starts", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    for (let i = 0; i < 3; i++) {
      const reply = await h.call("/api/me", { cookie });
      expect(reply.status).toBe(200);
      expect(meReply.parse(reply.json).person.id).toBe(person.id);
      expect(reply.setCookie).toBeNull();
    }
    expect(await sessionsOf(person.id)).toHaveLength(1);
  });

  it("an address that is not a person in the HQ: 403 not_on_the_list, no session", async () => {
    const reply = await h.call("/api/me", {
      token: await pair.token({ email: `${unique()}@example.com` }, h.clock.now()),
    });
    expect(reply.status).toBe(403);
    expect(errorOf(reply.json)).toBe("not_on_the_list");
    expect(reply.setCookie).toBeNull();
  });

  it("a switched-off person: 403 not_on_the_list, and an open session stops working", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    // Switched off by hand, sessions left open: the session must still stop.
    await asOwner("update person set disabled_at = now() where id = $1", [person.id]);
    const withCookie = await h.call("/api/me", { cookie });
    expect(withCookie.status).toBe(401);
    expect(withCookie.setCookie).toMatch(/^hq_session=;.*Max-Age=0/);
    const withToken = await h.call("/api/me", {
      cookie,
      token: await pair.token({ email: person.email }, h.clock.now()),
    });
    expect(withToken.status).toBe(403);
    expect(errorOf(withToken.json)).toBe("not_on_the_list");
  });

  it("switched off with pnpm people:off: every session is ended", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    const off = await h.data.switchOffPerson(person.email, h.clock.now());
    expect(off?.sessionsEnded).toBe(1);
    expect((await h.call("/api/me", { cookie })).status).toBe(401);
    expect((await sessionsOf(person.id))[0]?.ended_at).not.toBeNull();
  });

  it("a guest cannot sign in: guests come through share links only", async () => {
    const person = await addPerson(h.data, { role: "guest" });
    const reply = await h.call("/api/me", {
      token: await pair.token({ email: person.email }, h.clock.now()),
    });
    expect(reply.status).toBe(403);
    expect(errorOf(reply.json)).toBe("not_on_the_list");
  });

  it("a bad token is no sign-in: 401, for each way it can be bad", async () => {
    const person = await addPerson(h.data);
    const now = h.clock.now();
    const old = new Date(now.getTime() - 2 * HOUR);
    const [, payload] = tokenParts(await pair.token({ email: person.email }, now));
    const bad = {
      "wrong audience": await pair.token({ email: person.email, audience: ["ornek-other"] }, now),
      "wrong issuer": await pair.token(
        { email: person.email, issuer: "https://other.cloudflareaccess.com" },
        now,
      ),
      expired: await pair.token(
        { email: person.email, issuedAt: old, expiresAt: new Date(now.getTime() - 60_000) },
        old,
      ),
      "wrong key": await pair.token({ email: person.email, key: pair.stranger }, now),
      "alg none": `${b64url({ alg: "none", kid: "ornek-key-1" })}.${payload}.`,
      "made up": "ornek.ornek.ornek",
    };
    for (const [why, token] of Object.entries(bad)) {
      const reply = await h.call("/api/me", { token });
      expect(reply.status, why).toBe(401);
      expect(errorOf(reply.json), why).toBe("not_signed_in");
      expect(reply.setCookie, why).toBeNull();
    }
    expect(await sessionsOf(person.id)).toHaveLength(0);
  });

  it("the token is read from its header only", async () => {
    const person = await addPerson(h.data);
    const token = await pair.token({ email: person.email }, h.clock.now());
    const reply = await h.call("/api/me", { headers: { cookie: `CF_Authorization=${token}` } });
    expect(reply.status).toBe(401);
  });
});

describe("a session that is not good", () => {
  it("expired after 12 hours: 401, and a good token then starts a new one", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    h.clock.move(12 * HOUR - 1000);
    expect((await h.call("/api/me", { cookie })).status).toBe(200);
    h.clock.move(2000);
    const late = await h.call("/api/me", { cookie });
    expect(late.status).toBe(401);
    expect(errorOf(late.json)).toBe("not_signed_in");
    const again = await h.call("/api/me", {
      cookie,
      token: await pair.token({ email: person.email }, h.clock.now()),
    });
    expect(again.status).toBe(200);
    expect(cookieFrom(again.setCookie)).not.toBe(cookie);
    expect(await sessionsOf(person.id)).toHaveLength(2);
  });

  it("ended by sign-out: 401", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    const out = await h.call("/api/sign-out", { method: "POST", cookie });
    expect(out.status).toBe(200);
    expect(signOutReply.parse(out.json)).toEqual({ next: "/cdn-cgi/access/logout" });
    expect(out.setCookie).toMatch(/^hq_session=;.*Max-Age=0/);
    expect((await sessionsOf(person.id))[0]?.ended_at).not.toBeNull();
    expect((await h.call("/api/me", { cookie })).status).toBe(401);
  });

  it.each([
    ["made up", "hq_session=ornek-made-up-token"],
    ["empty", "hq_session="],
    ["the stored hash sent as the token", "HASH"],
  ])("%s: 401", async (_, cookieText) => {
    let cookie = cookieText;
    if (cookieText === "HASH") {
      const person = await addPerson(h.data);
      await signedIn(person.email);
      cookie = `hq_session=${(await sessionsOf(person.id))[0]?.token_sha256}`;
    }
    const reply = await h.call("/api/me", { cookie });
    expect(reply.status).toBe(401);
    expect(errorOf(reply.json)).toBe("not_signed_in");
  });

  it("last_seen_at is written at most once a minute", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    const start = (await sessionsOf(person.id))[0]?.last_seen_at.getTime();
    h.clock.move(30_000);
    await h.call("/api/me", { cookie });
    expect((await sessionsOf(person.id))[0]?.last_seen_at.getTime()).toBe(start);
    h.clock.move(31_000);
    await h.call("/api/me", { cookie });
    const moved = (await sessionsOf(person.id))[0]?.last_seen_at.getTime();
    expect(moved).toBe(h.clock.now().getTime());
    h.clock.move(10_000);
    await h.call("/api/me", { cookie });
    expect((await sessionsOf(person.id))[0]?.last_seen_at.getTime()).toBe(moved);
  });
});

describe("sign-out", () => {
  it("without a session it still answers, and changes nothing", async () => {
    const reply = await h.call("/api/sign-out", { method: "POST" });
    expect(reply.status).toBe(200);
    expect(signOutReply.parse(reply.json)).toEqual({ next: "/cdn-cgi/access/logout" });
  });

  it("from another site it is refused, and the session stays", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    const reply = await h.call("/api/sign-out", {
      method: "POST",
      cookie,
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(reply.status).toBe(403);
    expect((await h.call("/api/me", { cookie })).status).toBe(200);
  });

  it("without Cloudflare Access, next is null", async () => {
    const dev = harness(devSettings(`${unique()}@example.com`));
    try {
      const reply = await dev.call("/api/sign-out", { method: "POST" });
      expect(signOutReply.parse(reply.json)).toEqual({ next: null });
    } finally {
      await dev.end();
    }
  });
});

describe("on a laptop (DEV_SIGN_IN_EMAIL)", () => {
  it("every request is signed in as that person, with a session", async () => {
    const email = `${unique()}@example.com`;
    const dev = harness(devSettings(email));
    try {
      const person = await addPerson(dev.data, {
        email,
        name: "Örnek Geliştirici",
        role: "engineer",
      });
      const reply = await dev.call("/api/me");
      expect(reply.status).toBe(200);
      expect(meReply.parse(reply.json).person).toEqual({
        id: person.id,
        name: "Örnek Geliştirici",
        email,
        role: "engineer",
      });
      expect(cookieFrom(reply.setCookie)).toMatch(/^hq_session=/);
      // An Access token is not looked at: none is configured.
      expect((await dev.call("/api/me", { token: "ornek" })).status).toBe(200);
    } finally {
      await dev.end();
    }
  });

  it("the dev e-mail must still be a person in the HQ", async () => {
    const dev = harness(devSettings(`${unique()}@example.com`));
    try {
      const reply = await dev.call("/api/me");
      expect(reply.status).toBe(403);
      expect(errorOf(reply.json)).toBe("not_on_the_list");
    } finally {
      await dev.end();
    }
  });
});

describe("in production", () => {
  it('the cookie is Secure and named "__Host-", and the session works with it', async () => {
    const prod = harness(
      readSettings({
        HQ_ENV: "production",
        CF_ACCESS_TEAM_DOMAIN: TEAM,
        CF_ACCESS_AUD: "ornek-audience-tag",
      }),
      { accessKeys: pair.keys },
    );
    try {
      const person = await addPerson(prod.data);
      const reply = await prod.call("/api/me", {
        token: await pair.token({ email: person.email }, prod.clock.now()),
      });
      expect(reply.status).toBe(200);
      expect(reply.setCookie).toMatch(/^__Host-hq_session=[A-Za-z0-9_-]{43};/);
      expect(reply.setCookie).toMatch(/; Secure/);
      expect(reply.setCookie).toMatch(/; HttpOnly/);
      const cookie = cookieFrom(reply.setCookie);
      expect((await prod.call("/api/me", { cookie })).status).toBe(200);
      // The development name means nothing in production.
      const plain = (cookie ?? "").replace("__Host-hq_session", "hq_session");
      expect((await prod.call("/api/me", { cookie: plain })).status).toBe(401);
      // A made-up "__Host-" cookie is cleared with the same rules it was set with.
      const madeUp = await prod.call("/api/me", { cookie: "__Host-hq_session=ornek" });
      expect(madeUp.status).toBe(401);
      expect(madeUp.setCookie).toMatch(/^__Host-hq_session=;.*Max-Age=0.*; Secure/);
      // Sign-out ends the session and clears the cookie.
      const out = await prod.call("/api/sign-out", { method: "POST", cookie });
      expect(signOutReply.parse(out.json)).toEqual({ next: "/cdn-cgi/access/logout" });
      expect(out.setCookie).toMatch(/^__Host-hq_session=;.*Max-Age=0.*; Secure/);
      expect((await prod.call("/api/me", { cookie })).status).toBe(401);
    } finally {
      await prod.end();
    }
  });
});
