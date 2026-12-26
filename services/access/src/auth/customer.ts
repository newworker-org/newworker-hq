// The customer's door (task C2.2; contract list 1, line 31): a customer's person signs in with a code sent to their
// address, on a path of its own beside Cloudflare's wall (/api/c/* and the page /c/*), as the guest door does.
//
//   - Its own cookie: "__Host-hq_customer" in production, "hq_customer" on a laptop. Our door (auth/sign-in.ts) never
//     reads it, and this door never reads ours. Our door refuses a customer's session even under its own cookie
//     (mayEnter), and this door refuses any session whose person is not a customer.
//   - The session is a row of `session` (0002) of a person whose role is `customer`, 30 days from the sign-in, ended on
//     sign-out, on removal (0052 ends every session of a removed member) and when the person is switched off.
//   - Every piece of work of a signed-in customer runs on data built on their session (memberPool): the database
//     names the session first (set_config('hq.session', id, true)) and takes the Brain from `member`, never from the
//     address. Our face (auth/face.ts) then answers as Sahip or Üye from member.role.

import { CUSTOMER_SESSION_DAYS, type Person } from "@hq/contracts";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { parse } from "hono/utils/cookie";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";
import type { Settings } from "../settings.js";
import type { SignedIn } from "./sign-in.js";

export const CUSTOMER_SESSION_MS = CUSTOMER_SESSION_DAYS * 24 * 60 * 60 * 1000;

/** "__Host-" in production: the browser takes it only when Secure, for the whole site and this host alone. */
export function customerCookieName(settings: Pick<Settings, "env">): string {
  return settings.env === "production" ? "__Host-hq_customer" : "hq_customer";
}

function cookieOptions(settings: Settings) {
  return {
    httpOnly: true,
    secure: settings.env === "production",
    sameSite: "Lax",
    path: "/",
  } as const;
}

/** Sets the cookie of a fresh session: the token in the cookie, only its hash in the database. */
export function setCustomerCookie(c: Context, settings: Settings, token: string): void {
  setCookie(c, customerCookieName(settings), token, {
    ...cookieOptions(settings),
    maxAge: CUSTOMER_SESSION_MS / 1000,
  });
}

export function dropCustomerCookie(c: Context, settings: Settings): void {
  deleteCookie(c, customerCookieName(settings), cookieOptions(settings));
}

/** The token in a "cookie" header of production, for the Worker in front of a container (infra/test/sessions.ts). */
export function customerTokenIn(header: string | null): string | null {
  const name = customerCookieName({ env: "production" });
  return (header && parse(header, name)[name]) || null;
}

/** The hash of this browser's customer token, or null when it sends none. */
export async function customerTokenHash(c: Context, platform: Platform): Promise<string | null> {
  const token = getCookie(c, customerCookieName(platform.settings));
  return token ? platform.crypto.sha256Hex(token) : null;
}

/**
 * The customer behind this request's customer cookie: an open session, not past its end, of a person who is a
 * customer and not switched off. Null for anything else, and the cookie is taken away.
 */
export async function customerOf(
  c: Context,
  platform: Platform,
  data: Data,
): Promise<{ person: Person; sessionId: string } | null> {
  const hash = await customerTokenHash(c, platform);
  if (hash === null) return null;
  const held = await data.sessionPerson(hash, platform.clock.now());
  if (held === null || held.person.role !== "customer") {
    dropCustomerCookie(c, platform.settings);
    return null;
  }
  return held;
}

/** Who the customer's door found for a request, kept by the request itself until the routes read it. */
export type Found = { person: Person; sessionId: string };

/**
 * The sign-in step of the customer's routes (routes/customer.ts): the person and session the door found for this very
 * request, set as our sign-in step sets ours. A request the door did not find: 401.
 */
export function customerStep(found: WeakMap<Request, Found>): MiddlewareHandler<SignedIn> {
  return async (c, next) => {
    const who = found.get(c.req.raw);
    if (!who) return c.json({ error: "not_signed_in" }, 401);
    c.set("person", who.person);
    c.set("session", who.sessionId);
    return next();
  };
}
