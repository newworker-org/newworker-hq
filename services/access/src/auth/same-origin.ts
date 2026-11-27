// A call that changes something (any method but GET, HEAD and OPTIONS) must come from the HQ
// page itself, not from another site the person has open. What is checked:
//
//   1. "Sec-Fetch-Site", which every current browser sends and a page cannot change. Only
//      "same-origin" passes.
//   2. Without it (an older browser): "Origin", which must be this service's own origin, taken
//      from the address the request came to.
//   3. Without either the call is refused. The screen always sends them; a script that is not a
//      browser has no reason to change anything here.
//
// The session cookie is SameSite=Lax too, which already keeps it off most cross-site calls.
// This check is the second lock and does not depend on the cookie.

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isSameOrigin(request: Request): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return true;
  const site = request.headers.get("sec-fetch-site");
  if (site !== null) return site === "same-origin";
  const origin = request.headers.get("origin");
  if (origin === null || origin === "null") return false;
  return origin === new URL(request.url).origin;
}
