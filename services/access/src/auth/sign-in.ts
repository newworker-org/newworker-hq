// Who is asking. In this order:
//
//   1. A session cookie with an open session: that person. Cloudflare's token is not checked
//      again while the session lasts.
//   2. Otherwise an e-mail address from Cloudflare Access (a good token in the request), or on a
//      laptop DEV_SIGN_IN_EMAIL. The address must be a person in the HQ who is not switched off,
//      or the answer is 403 not_on_the_list. Then a new session starts and its cookie is set.
//   3. Otherwise 401 not_signed_in.
//
// The session: a random token in the cookie, only its SHA-256 in the database, 12 hours long from
// when it started, ended on sign-out or when the person is switched off.

import type { Person } from "@hq/contracts";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";
import type { Settings } from "../settings.js";
import { ACCESS_HEADER, verifiedEmail } from "./access-token.js";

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
 * Who may come in: a person who is not switched off. A person with the role "guest" is refused
 * too: a guest reaches the HQ only through a share link, never by signing in, and phase 1 has
 * nothing that limits what a signed-in person sees. The contract does not say this yet.
 */
export function mayEnter(person: Person | null): person is Person {
  return person !== null && person.disabled_at === null && person.role !== "guest";
}

const refuse = (c: Context, status: 401 | 403, error: "not_signed_in" | "not_on_the_list") =>
  c.json({ error }, status);

export function signIn(platform: Platform, data: Data): MiddlewareHandler<SignedIn> {
  const { settings, clock, crypto } = platform;
  const cookie = sessionCookieName(settings);

  return async (c, next) => {
    const now = clock.now();
    const token = getCookie(c, cookie);
    if (token) {
      const person = await data.sessionPerson(await crypto.sha256Hex(token), now);
      if (mayEnter(person)) {
        c.set("person", person);
        return next();
      }
      deleteCookie(c, cookie, cookieOptions(settings));
    }

    let email: string | null = null;
    if (settings.devSignInEmail) {
      email = settings.devSignInEmail;
    } else if (settings.access && platform.accessKeys) {
      email = await verifiedEmail(
        c.req.header(ACCESS_HEADER),
        platform.accessKeys,
        settings.access,
        now,
      );
    }
    if (!email) return refuse(c, 401, "not_signed_in");

    const person = await data.personByEmail(email);
    if (!mayEnter(person)) return refuse(c, 403, "not_on_the_list");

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
