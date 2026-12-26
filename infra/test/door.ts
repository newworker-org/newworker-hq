// The app's own address (address.yaml): the customer's door and nothing else of HQ. No Cloudflare Access stands in front:
// whoever comes in has a code from their mail, which the service in the container checks.
//
// What a stranger can do here, all of it:
//   - read the built page, which this Worker sends itself: the container stays asleep
//   - ask for a code, try one, open an invitation. Only these three wake the container, so they are counted per visitor
//   - ask for a calendar file by its long secret, while the container is awake
// Everything else needs a session that was started here (sessions.ts). Our own side (/api/*, /cases, /) is not found.

import { isSameOrigin } from "../../services/access/src/auth/same-origin.js";
import { bindingAssets } from "../../services/access/src/platform/worker.js";
import { pagesOf } from "../../services/access/src/routes/page.js";
import { GUEST_HEADERS } from "../../services/access/src/share/headers.js";

type Limit = { limit(options: { key: string }): Promise<{ success: boolean }> };
export type DoorEnv = {
  /** "https://" and the app's address. */
  HQ_ADDRESS?: string;
  ASSETS?: { fetch(request: Request): Promise<Response> };
  /** What a stranger may ask, and what anybody may, per visitor and minute (wrangler.jsonc). */
  LIMIT_STRANGER?: Limit;
  LIMIT_ANYBODY?: Limit;
};

/** The calls that need no session. */
const OPEN: [method: string, path: RegExp][] = [
  ["POST", /^\/api\/c\/code$/],
  ["POST", /^\/api\/c\/sign-in$/],
  ["GET", /^\/api\/c\/invitations\/[^/]+$/],
  ["GET", /^\/api\/c\/calendar\/[A-Za-z0-9_-]{43}\.ics$/],
];
export const isOpen = (method: string, path: string) =>
  OPEN.some(([m, p]) => m === method && p.test(path));

/** Files of the built page. Its other pages (index.html, share.html) are not for this address. */
const FILE = /^\/(assets\/[^/]+|favicon\.svg)$/;
const PAGE = /^\/c(\/.*)?$/;

/** An answer of this Worker, with the headers the service puts on every answer under /api/c. */
export function say(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: GUEST_HEADERS });
}
const notFound = () => new Response("Not found", { status: 404, headers: GUEST_HEADERS });

/** One home has a whole IPv6 network, so its first half names the visitor. */
export function visitorOf(request: Request): string {
  const address = request.headers.get("cf-connecting-ip") ?? "unknown";
  if (!address.includes(":")) return address;
  const [front = "", back] = address.split("::");
  const groups = front.split(":").filter(Boolean);
  const after = back === undefined ? [] : back.split(":").filter(Boolean);
  const all =
    back === undefined
      ? groups
      : [
          ...groups,
          ...Array<string>(Math.max(0, 8 - groups.length - after.length)).fill("0"),
          ...after,
        ];
  return all.slice(0, 4).join(":");
}

/** The built page, sent by this Worker. */
function page(url: URL, env: DoorEnv): Promise<Response> {
  if (!env.ASSETS) throw new Error("The ASSETS binding is missing (wrangler.jsonc).");
  return pagesOf(bindingAssets(env.ASSETS))(new Request(url));
}

/** Answers a request to the app's address. `inside` hands one on to the object that owns the container. */
export async function customersDoor(
  request: Request,
  env: DoorEnv,
  inside: (request: Request) => Promise<Response>,
): Promise<Response> {
  const url = new URL(request.url);
  const { method } = request;
  if (url.protocol === "http:") {
    url.protocol = "https:";
    return new Response(null, { status: 308, headers: { location: url.toString() } });
  }
  const answer = await answerTo();
  const headers = new Headers(answer.headers);
  headers.set("strict-transport-security", "max-age=31536000");
  return new Response(answer.body, { status: answer.status, headers });

  async function answerTo(): Promise<Response> {
    const path = url.pathname;
    if (path === "/" && ["GET", "HEAD"].includes(method))
      return new Response(null, { status: 302, headers: { ...GUEST_HEADERS, location: "/c" } });
    if (PAGE.test(path) || FILE.test(path))
      return ["GET", "HEAD"].includes(method) ? page(url, env) : notFound();
    if (!path.startsWith("/api/c/")) return notFound();

    if (!isSameOrigin(request)) return say(403, "cross_site");
    const visitor = visitorOf(request);
    const limits = [env.LIMIT_ANYBODY, isOpen(method, path) ? env.LIMIT_STRANGER : undefined];
    for (const one of limits)
      if (one && !(await one.limit({ key: visitor })).success) return say(429, "too_many");

    const headers = new Headers(request.headers);
    // Access does not stand here, so nobody may say that it let them in.
    for (const name of [...headers.keys()]) if (name.startsWith("cf-access-")) headers.delete(name);
    // Looked at above, with the address the visitor sees. Behind it the address is http, which an older browser's
    // "Origin" would not match.
    if (!["GET", "HEAD", "OPTIONS"].includes(method)) headers.set("sec-fetch-site", "same-origin");
    return inside(new Request(request, { headers }));
  }
}
