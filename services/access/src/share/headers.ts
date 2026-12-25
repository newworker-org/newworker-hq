// The headers of every reply under /api/p/ and /p/ (S4 rules 8 to 10): not indexed, no Referer,
// never kept by a cache, never in a frame. The CSP of share.html is added by the page route.

import type { MiddlewareHandler } from "hono";

export const GUEST_HEADERS: Readonly<Record<string, string>> = {
  "x-robots-tag": "noindex, nofollow, noarchive",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
};

/** Sets them on the reply after the route has answered, so a refusal and a fault carry them too. */
export const guestHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  // A company's logo never changes under its address, and every page draws many: the browser it was given to may keep it.
  const kept = c.res.headers.get("cache-control")?.startsWith("private, max-age=") ?? false;
  for (const [name, value] of Object.entries(GUEST_HEADERS))
    if (!(kept && name === "cache-control")) c.res.headers.set(name, value);
};
