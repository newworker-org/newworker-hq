// The built HQ page (apps/hq/dist). A file that exists is sent as it is. Any other address that
// is not under /api gets index.html, so the page's own router can show it: the screen has links
// like /brains/ornek. An address that names a file (it ends in ".something") and finds none
// answers 404, so a missing script never comes back as a page.

import type { Context } from "hono";
import type { Platform } from "../platform/types.js";

const NAMES_A_FILE = /\/[^/]*\.[A-Za-z0-9]+$/;

/** Files under /assets/ carry their content's hash in the name, so they never change. */
function cacheFor(path: string): string {
  return path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
}

function withHeaders(file: Response, path: string): Response {
  const headers = new Headers(file.headers);
  headers.set("cache-control", cacheFor(path));
  headers.set("x-content-type-options", "nosniff");
  return new Response(file.body, { status: 200, headers });
}

export function pageRoute(platform: Platform) {
  return async (c: Context) => {
    const path = new URL(c.req.url).pathname;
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
