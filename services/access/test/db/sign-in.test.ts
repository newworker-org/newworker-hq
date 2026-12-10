// Sign-in, sessions and sign-out, against a real database, signed in as hq_access.
// With Cloudflare Access (production) the token is checked on every request; the session then
// only says which of our sessions this browser holds.

import { createHash } from "node:crypto";
import { apiError, meReply, signOutReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  accessKeyPair,
  accessSettings,
  b64url,
  devSettings,
  tokenParts,
} from "../support/platform.js";
import { addPerson, asOwner, cookieFrom, harness, unique } from "./support.js";

const HOUR = 60 * 60 * 1000;
const COOKIE = "__Host-hq_session";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

let pair: Awaited<ReturnType<typeof accessKeyPair>>;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  pair = await accessKeyPair();
  h = harness(accessSettings(), { accessKeys: pair.keys });
});
afterAll(() => h.end());

const errorOf = (json: unknown) => apiError.parse(json).error;
const tokenFor = (email: string) => pair.token({ email }, h.clock.now());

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
  const reply = await h.call("/api/me", { token: await tokenFor(email) });
  expect(reply.status).toBe(200);
  const cookie = cookieFrom(reply.setCookie);
  if (!cookie) throw new Error("no session cookie");
  return cookie;
}

/** A call as Cloudflare passes it on: the cookie and a good token for this address. */
async function asPerson(email: string, cookie: string | null) {
  return h.call("/api/me", { cookie, token: await tokenFor(email) });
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
    // In production it judges alarm 1 on the shared test database, so it may say 503 with codes: never 401.
    const reply = await h.call("/api/health");
    expect([200, 503]).toContain(reply.status);
    expect(reply.json).toMatchObject({ ok: reply.status === 200 });
  });

  it("a good session cookie without a token is 401: Cloudflare is asked every time", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    for (const path of ["/api/me", "/api/brains"]) {
      const reply = await h.call(path, { cookie });
      expect(reply.status, path).toBe(401);
      expect(errorOf(reply.json)).toBe("not_signed_in");
    }
    // The session itself is not ended: with the token it is the same session again.
    const back = await asPerson(person.email, cookie);
    expect(back.status).toBe(200);
    expect(back.setCookie).toBeNull();
    expect(await sessionsOf(person.id)).toHaveLength(1);
  });
});

describe("with Cloudflare Access", () => {
  it("a good token for a listed person: the person, and a new session", async () => {
    const person = await addPerson(h.data, { name: "Örnek Kurucu" });
    const reply = await h.call("/api/me", {
      token: await tokenFor(person.email.toUpperCase()),
      headers: { "user-agent": "Ornek-Browser/1.0" },
    });
    expect(reply.status).toBe(200);
    expect(meReply.parse(reply.json)).toEqual({
      person: { id: person.id, name: "Örnek Kurucu", email: person.email, role: "founder" },
      // Since 0013: our own Brain, for Home. The seed makes it.
      own_brain: { slug: "newworker", name: "newworker" },
    });

    // The cookie: "__Host-", Secure, HttpOnly, SameSite=Lax, the whole site, 12 hours.
    const line = reply.setCookie ?? "";
    expect(line).toMatch(new RegExp(`^${COOKIE}=[A-Za-z0-9_-]{43};`));
    expect(line).toMatch(/; HttpOnly/);
    expect(line).toMatch(/; Secure/);
    expect(line).toMatch(/; SameSite=Lax/);
    expect(line).toMatch(/; Path=\//);
    expect(line).toMatch(/; Max-Age=43200/);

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

  it("with the session and the token, no second session starts", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    for (let i = 0; i < 3; i++) {
      const reply = await asPerson(person.email, cookie);
      expect(reply.status).toBe(200);
      expect(meReply.parse(reply.json).person.id).toBe(person.id);
      expect(reply.setCookie).toBeNull();
    }
    expect(await sessionsOf(person.id)).toHaveLength(1);
  });

  it("a session of one person and a token of another: the token wins, the old session ends", async () => {
    const first = await addPerson(h.data, { name: "Örnek Bir" });
    const second = await addPerson(h.data, { name: "Örnek İki" });
    const cookie = await signedIn(first.email);
    const reply = await asPerson(second.email, cookie);
    expect(reply.status).toBe(200);
    expect(meReply.parse(reply.json).person.id).toBe(second.id);
    const fresh = cookieFrom(reply.setCookie);
    expect(fresh).not.toBeNull();
    expect(fresh).not.toBe(cookie);
    expect((await sessionsOf(first.id))[0]?.ended_at).not.toBeNull();
    expect(await sessionsOf(second.id)).toHaveLength(1);
    // The first person's cookie is no good any more, even with the first person's token.
    const again = await asPerson(first.email, cookie);
    expect(again.status).toBe(200);
    expect(again.setCookie).not.toBeNull();
    expect(await sessionsOf(first.id)).toHaveLength(2);
  });

  it("a session of one person and a token of someone not on the list: 403, the session ends", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    const reply = await asPerson(`${unique()}@example.com`, cookie);
    expect(reply.status).toBe(403);
    expect(errorOf(reply.json)).toBe("not_on_the_list");
    expect(reply.setCookie).toMatch(new RegExp(`^${COOKIE}=;.*Max-Age=0`));
    expect((await sessionsOf(person.id))[0]?.ended_at).not.toBeNull();
  });

  it("an address that is not a person in the HQ: 403 not_on_the_list, no session", async () => {
    const reply = await h.call("/api/me", { token: await tokenFor(`${unique()}@example.com`) });
    expect(reply.status).toBe(403);
    expect(errorOf(reply.json)).toBe("not_on_the_list");
  });

  it("an address with a space, a tab or a line break is nobody, not a cleaned-up somebody", async () => {
    const person = await addPerson(h.data);
    const [local, domain] = person.email.split("@");
    for (const email of [
      `${person.email} `,
      ` ${person.email}`,
      `${local} @${domain}`,
      `${local}\t@${domain}`,
      `${person.email}\n`,
    ]) {
      const reply = await h.call("/api/me", { token: await tokenFor(email) });
      expect(reply.status, JSON.stringify(email)).toBe(403);
      expect(errorOf(reply.json)).toBe("not_on_the_list");
    }
    expect(await sessionsOf(person.id)).toHaveLength(0);
  });

  it("an address with a zero byte is nobody (403), not a fault in the database (500)", async () => {
    const person = await addPerson(h.data);
    const [local, domain] = person.email.split("@");
    const logged = h.logs.length;
    for (const email of [`${person.email}\u0000`, `${local}\u0000@${domain}`]) {
      const reply = await h.call("/api/me", { token: await tokenFor(email) });
      expect(reply.status, JSON.stringify(email)).toBe(403);
      expect(errorOf(reply.json)).toBe("not_on_the_list");
    }
    expect(h.logs.slice(logged)).toEqual([]);
    expect(await sessionsOf(person.id)).toHaveLength(0);
  });

  it("only A to Z is put in small letters: Ö in the token is not ö in the HQ", async () => {
    const email = `örnek-${unique()}@example.com`;
    await addPerson(h.data, { email });
    expect((await h.call("/api/me", { token: await tokenFor(email) })).status).toBe(200);
    // The rest in capitals A to Z is fine; a capital Ö is another address.
    expect(
      (await h.call("/api/me", { token: await tokenFor(`ö${email.slice(1).toUpperCase()}`) }))
        .status,
    ).toBe(200);
    const capital = `Ö${email.slice(1)}`;
    const reply = await h.call("/api/me", { token: await tokenFor(capital) });
    expect(reply.status).toBe(403);
  });

  it("a switched-off person: 403 not_on_the_list, and an open session stops working", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    // Switched off by hand, sessions left open: the session must still stop.
    await asOwner("update person set disabled_at = now() where id = $1", [person.id]);
    const reply = await asPerson(person.email, cookie);
    expect(reply.status).toBe(403);
    expect(errorOf(reply.json)).toBe("not_on_the_list");
    expect(reply.setCookie).toMatch(new RegExp(`^${COOKIE}=;.*Max-Age=0`));
  });

  it("switched off with pnpm people:off: every session is ended", async () => {
    const person = await addPerson(h.data);
    await signedIn(person.email);
    const off = await h.data.switchOffPerson(person.email, h.clock.now());
    expect(off?.sessionsEnded).toBe(1);
    expect((await sessionsOf(person.id))[0]?.ended_at).not.toBeNull();
  });

  it("a guest cannot sign in: guests come through share links only", async () => {
    const person = await addPerson(h.data, { role: "guest" });
    const reply = await h.call("/api/me", { token: await tokenFor(person.email) });
    expect(reply.status).toBe(403);
    expect(errorOf(reply.json)).toBe("not_on_the_list");
  });

  it("a bad token is no sign-in: 401, for each way it can be bad, also with a good session", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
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
      "no expiry": await pair.token({ email: person.email, expiresAt: null }, now),
      "wrong key": await pair.token({ email: person.email, key: pair.stranger }, now),
      "alg none": `${b64url({ alg: "none", kid: "ornek-key-1" })}.${payload}.`,
      "made up": "ornek.ornek.ornek",
    };
    for (const [why, token] of Object.entries(bad)) {
      for (const withCookie of [null, cookie]) {
        const reply = await h.call("/api/me", { token, cookie: withCookie });
        expect(reply.status, why).toBe(401);
        expect(errorOf(reply.json), why).toBe("not_signed_in");
        expect(reply.setCookie, why).toBeNull();
      }
    }
    expect(await sessionsOf(person.id)).toHaveLength(1);
  });

  it("the token is read from its header only", async () => {
    const person = await addPerson(h.data);
    const token = await tokenFor(person.email);
    const reply = await h.call("/api/me", { headers: { cookie: `CF_Authorization=${token}` } });
    expect(reply.status).toBe(401);
  });
});

describe("a session that is not good is never used: a new one starts", () => {
  it("expired after 12 hours", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    h.clock.move(12 * HOUR - 1000);
    const still = await asPerson(person.email, cookie);
    expect(still.status).toBe(200);
    expect(still.setCookie).toBeNull();
    h.clock.move(2000);
    const late = await asPerson(person.email, cookie);
    expect(late.status).toBe(200);
    expect(cookieFrom(late.setCookie)).not.toBe(cookie);
    expect(await sessionsOf(person.id)).toHaveLength(2);
  });

  it("ended by sign-out", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    const out = await h.call("/api/sign-out", { method: "POST", cookie });
    expect(out.status).toBe(200);
    expect(signOutReply.parse(out.json)).toEqual({ next: "/cdn-cgi/access/logout" });
    expect(out.setCookie).toMatch(new RegExp(`^${COOKIE}=;.*Max-Age=0.*; Secure`));
    expect((await sessionsOf(person.id))[0]?.ended_at).not.toBeNull();
    const after = await asPerson(person.email, cookie);
    expect(after.status).toBe(200);
    expect(cookieFrom(after.setCookie)).not.toBe(cookie);
    expect(await sessionsOf(person.id)).toHaveLength(2);
  });

  it.each([
    ["made up", "ornek-made-up-token"],
    ["the stored hash sent as the token", "HASH"],
  ])("%s", async (_, value) => {
    const person = await addPerson(h.data);
    let cookieValue = value;
    if (value === "HASH") {
      await signedIn(person.email);
      cookieValue = (await sessionsOf(person.id))[0]?.token_sha256 ?? "";
    }
    const before = (await sessionsOf(person.id)).length;
    const reply = await asPerson(person.email, `${COOKIE}=${cookieValue}`);
    expect(reply.status).toBe(200);
    expect(cookieFrom(reply.setCookie)).not.toBe(`${COOKIE}=${cookieValue}`);
    expect(await sessionsOf(person.id)).toHaveLength(before + 1);
  });

  it("the development name means nothing in production", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    const plain = cookie.replace(COOKIE, "hq_session");
    const reply = await asPerson(person.email, plain);
    expect(reply.setCookie).not.toBeNull();
    expect(await sessionsOf(person.id)).toHaveLength(2);
  });

  it("last_seen_at is written at most once a minute", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    const start = (await sessionsOf(person.id))[0]?.last_seen_at.getTime();
    h.clock.move(30_000);
    await asPerson(person.email, cookie);
    expect((await sessionsOf(person.id))[0]?.last_seen_at.getTime()).toBe(start);
    h.clock.move(31_000);
    await asPerson(person.email, cookie);
    const moved = (await sessionsOf(person.id))[0]?.last_seen_at.getTime();
    expect(moved).toBe(h.clock.now().getTime());
    h.clock.move(10_000);
    await asPerson(person.email, cookie);
    expect((await sessionsOf(person.id))[0]?.last_seen_at.getTime()).toBe(moved);
  });
});

describe("sign-out", () => {
  it("without a session it still answers, and changes nothing", async () => {
    const reply = await h.call("/api/sign-out", { method: "POST" });
    expect(reply.status).toBe(200);
    expect(signOutReply.parse(reply.json)).toEqual({ next: "/cdn-cgi/access/logout" });
  });

  it("from another site it is refused with 403 cross_site, and the session stays", async () => {
    const person = await addPerson(h.data);
    const cookie = await signedIn(person.email);
    const reply = await h.call("/api/sign-out", {
      method: "POST",
      cookie,
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(reply.status).toBe(403);
    expect(errorOf(reply.json)).toBe("cross_site");
    const still = await asPerson(person.email, cookie);
    expect(still.status).toBe(200);
    expect(still.setCookie).toBeNull();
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
  it("every request is signed in as that person, with a session that is then used", async () => {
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
      // On plain http in development: not Secure, and not "__Host-".
      const line = reply.setCookie ?? "";
      expect(line).toMatch(/^hq_session=[A-Za-z0-9_-]{43};/);
      expect(line).toMatch(/; HttpOnly/);
      expect(line).toMatch(/; SameSite=Lax/);
      expect(line).not.toMatch(/Secure/);
      const cookie = cookieFrom(line);
      const next = await dev.call("/api/me", { cookie, token: "ornek" });
      expect(next.status).toBe(200);
      expect(next.setCookie).toBeNull();
      expect(await sessionsOf(person.id)).toHaveLength(1);
      // An expired session is not used: the dev address gets a new one.
      dev.clock.move(12 * HOUR + 1000);
      const late = await dev.call("/api/me", { cookie });
      expect(late.status).toBe(200);
      expect(cookieFrom(late.setCookie)).not.toBe(cookie);
      expect(await sessionsOf(person.id)).toHaveLength(2);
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
