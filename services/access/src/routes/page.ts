// The built HQ page (apps/hq/dist). A file that exists is sent as it is. Any other address that
// is not under /api gets index.html, so the page's own router can show it: the screen has links
// like /brains/ornek. An address that names a file (it ends in ".something") and finds none
// answers 404, so a missing script never comes back as a page.

import { type Context, Hono } from "hono";
import type { Assets, Platform } from "../platform/types.js";
import { GUEST_HEADERS } from "../share/headers.js";

const NAMES_A_FILE = /\/[^/]*\.[A-Za-z0-9]+$/;

/** Files under /assets/ carry their content's hash in the name, so they never change. */
function cacheFor(path: string): string {
  return path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
}

/** The prospect's page: /p/<token> and nothing deeper. */
const SHARE_PATH = /^\/p\/[^/]+\/?$/;

/** The customer's page: /c and every address under it (a file under /c/ does not exist). */
const DOOR_PATH = /^\/c(\/.*)?$/;

/** What share.html may do: its own files only, no frames, no form posted out, no base tag, no plug-ins. */
export const SHARE_CSP =
  "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'";

/** The guest's own 404: plain Turkish, every guest header and the CSP, never the HQ's page. */
function guestNotFound(c: Context): Response {
  const response = c.text("Sayfa bulunamadı.", 404);
  for (const [name, value] of Object.entries(GUEST_HEADERS)) response.headers.set(name, value);
  response.headers.set("content-security-policy", SHARE_CSP);
  return response;
}

function withHeaders(file: Response, path: string): Response {
  const headers = new Headers(file.headers);
  headers.set("cache-control", cacheFor(path));
  headers.set("x-content-type-options", "nosniff");
  return new Response(file.body, { status: 200, headers });
}

/** The same pages for a Worker that stands in front of a container and sends them itself (infra/test/door.ts). */
export function pagesOf(assets: Assets): (request: Request) => Promise<Response> {
  const pages = new Hono().get("*", pageRoute({ assets }));
  return async (request) => pages.fetch(request);
}

export function pageRoute(platform: Pick<Platform, "assets">) {
  return async (c: Context) => {
    const path = new URL(c.req.url).pathname;
    if (SHARE_PATH.test(path)) {
      const share = await platform.assets.get("/share.html");
      if (!share) return guestNotFound(c);
      const headers = new Headers(share.headers);
      for (const [name, value] of Object.entries(GUEST_HEADERS)) headers.set(name, value);
      headers.set("content-security-policy", SHARE_CSP);
      return new Response(share.body, { status: 200, headers });
    }
    // Everything else under /p/ is the guest's 404, never the HQ's index.html.
    if (path.startsWith("/p/")) return guestNotFound(c);
    // C2.2: the customer's door (/c, /c/giris, /c/davet/<token>, /c/bugun): its own page, never the HQ's index.html.
    if (DOOR_PATH.test(path)) {
      const door = await platform.assets.get("/door.html");
      if (!door) return guestNotFound(c);
      const headers = new Headers(door.headers);
      for (const [name, value] of Object.entries(GUEST_HEADERS)) headers.set(name, value);
      headers.set("content-security-policy", SHARE_CSP);
      return new Response(door.body, { status: 200, headers });
    }
    if (path !== "/" && path !== "/index.html") {
      const file = await platform.assets.get(path);
      if (file) return withHeaders(file, path);
      if (NAMES_A_FILE.test(path)) return c.text("Not found", 404);
    }
    const index = await platform.assets.get("/index.html");
    if (!index) {
      return c.text("The HQ page is not built. Run: pnpm --filter @hq/app build", 404);
    }
    return withHeaders(index, "/index.html");
  };
}
