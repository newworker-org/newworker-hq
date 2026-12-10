// Who is asking.
//
// With Cloudflare Access (production), on every request:
//   1. The Access token must be good, or the answer is 401 not_signed_in, cookie or not.
//      Cloudflare is the one that knows who is at the keyboard; the keys are kept, so this is cheap.
//   2. A session cookie whose open session belongs to the token's person: that person.
//   3. A session that belongs to someone else is ended. Then the token's address must be a person
//      in the HQ who may come in, or the answer is 403 not_on_the_list. A new session starts and
//      its cookie is set.
//
// The robot (scripts/robot.ts) comes with a Cloudflare service token, which has no e-mail. When
// the token is good, has no e-mail, and its common_name is exactly HQ_ROBOT_ACCESS_CLIENT_ID, the
// request acts as the person HQ_ROBOT_PERSON_EMAIL (who must be allowed in, as above). The robot
// gets no session: every request carries its token. It may only GET and HEAD: any other method is
// 403 not_allowed before a route runs. A token with no e-mail and any other name is 401.
//
// On a laptop (DEV_SIGN_IN_EMAIL): a session cookie with an open session is that person.
// Otherwise the dev address, which must be a person in the HQ, gets a new session.
// With neither: 401 not_signed_in.
//
// The session: a random token in the cookie, only its SHA-256 in the database, 12 hours long from
// when it started, ended on sign-out, when the person is switched off, or when Cloudflare says
// someone else is at this browser.

import type { Person } from "@hq/contracts";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Data } from "../data/index.js";
import { normalEmail } from "../email.js";
import type { Platform } from "../platform/types.js";
import type { Settings } from "../settings.js";
import { ACCESS_HEADER, verifiedAccess } from "./access-token.js";

export const SESSION_HOURS = 12;
const SESSION_MS = SESSION_HOURS * 60 * 60 * 1000;

export type SignedIn = { Variables: { person: Person } };

/**
 * In production the cookie is "__Host-" named: the browser then takes it only when it is Secure,
 * for the whole site and for this host alone. On a laptop (plain http) that is not possible.
 */
export function sessionCookieName(settings: Settings): string {
  return settings.env === "production" ? "__Host-hq_session" : "hq_session";
}

function cookieOptions(settings: Settings) {
  return {
    httpOnly: true,
    secure: settings.env === "production",
    sameSite: "Lax",
    path: "/",
  } as const;
}

/**
 * Who may come in: a person who is not switched off and is not a guest (docs/contracts/api.md:
 * a guest reads only through a share link).
 */
export function mayEnter(person: Person | null): person is Person {
  return person !== null && person.disabled_at === null && person.role !== "guest";
}

const refuse = (c: Context, status: 401 | 403, error: "not_signed_in" | "not_on_the_list") =>
  c.json({ error }, status);

export function signIn(platform: Platform, data: Data): MiddlewareHandler<SignedIn> {
  const { settings, clock, crypto } = platform;
  const cookie = sessionCookieName(settings);
  const access = settings.access;
  const keys = platform.accessKeys;
  if (access && !keys) throw new Error("Cloudflare Access is configured without a key source.");

  /** Starts a session for this address, or refuses it. */
  async function startFor(c: Context, email: string | null, now: Date) {
    const person = email === null ? null : await data.personByEmail(email);
    if (!mayEnter(person)) {
      deleteCookie(c, cookie, cookieOptions(settings));
      return null;
    }
    const fresh = crypto.randomToken();
    await data.startSession({
      personId: person.id,
      tokenSha256: await crypto.sha256Hex(fresh),
      now,
      expiresAt: new Date(now.getTime() + SESSION_MS),
      ip: c.req.header("cf-connecting-ip") ?? null,
      agent: c.req.header("user-agent")?.slice(0, 300) ?? null,
    });
    setCookie(c, cookie, fresh, { ...cookieOptions(settings), maxAge: SESSION_MS / 1000 });
    return person;
  }

  return async (c, next) => {
    const now = clock.now();
    const sessionToken = getCookie(c, cookie);
    const hash = sessionToken ? await crypto.sha256Hex(sessionToken) : null;

    if (access && keys) {
      const who = await verifiedAccess(c.req.header(ACCESS_HEADER), keys, access, now);
      if (who === null) return refuse(c, 401, "not_signed_in");
      if (who.email === null) {
        const robot = settings.robot;
        if (!robot || who.commonName !== robot.clientId) return refuse(c, 401, "not_signed_in");
        const person = await data.personByEmail(robot.personEmail);
        if (!mayEnter(person)) return refuse(c, 403, "not_on_the_list");
        if (c.req.method !== "GET" && c.req.method !== "HEAD") {
          // "not_allowed" is the contract's code for a refused act; no new code is made here.
          return c.json({ error: "not_allowed", message: "The robot only reads." }, 403);
        }
        c.set("person", person);
        return next();
      }
      const email = normalEmail(who.email);
      if (hash) {
        const held = await data.sessionPerson(hash, now);
        if (mayEnter(held) && held.email === email) {
          c.set("person", held);
          return next();
        }
        // Someone else's session, or one that may no longer be used: it ends here.
        if (held) await data.endSession(hash, now);
      }
      const person = await startFor(c, email, now);
      if (!person) return refuse(c, 403, "not_on_the_list");
      c.set("person", person);
      return next();
    }

    if (hash) {
      const held = await data.sessionPerson(hash, now);
      if (mayEnter(held)) {
        c.set("person", held);
        return next();
      }
      deleteCookie(c, cookie, cookieOptions(settings));
    }
    if (!settings.devSignInEmail) return refuse(c, 401, "not_signed_in");
    const person = await startFor(c, settings.devSignInEmail, now);
    if (!person) return refuse(c, 403, "not_on_the_list");
    c.set("person", person);
    return next();
  };
}

/** Ends this browser's session, if it has one, and takes the cookie away. */
export async function signOut(c: Context, platform: Platform, data: Data): Promise<void> {
  const cookie = sessionCookieName(platform.settings);
  const token = getCookie(c, cookie);
  if (token) await data.endSession(await platform.crypto.sha256Hex(token), platform.clock.now());
  deleteCookie(c, cookie, cookieOptions(platform.settings));
}
