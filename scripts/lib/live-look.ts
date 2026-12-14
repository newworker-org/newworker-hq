// The pure parts of scripts/live-look.ts: which requests of the robot's browser get the Access
// headers, which are stopped, and what counts as a failed redirect. No browser here, so they can
// be tested without one.
//
// The robot only reads. A request to the HQ that is not a GET or a HEAD is stopped. The two
// Access headers go to the HQ's own address and to nowhere else: not to a third party, and not
// to the place a redirect points at (Cloudflare Access sends a refused request to its own login
// address, which would be a failure anyway).

export const ID_HEADER = "cf-access-client-id";
export const SECRET_HEADER = "cf-access-client-secret";

/** What to do with one request of the browser. */
export type Plan =
  /** Stop it: it would change something at the HQ, or it leaves the HQ in a page's own address bar. */
  | "abort"
  /** Send it with the two Access headers: it goes to the HQ's own address and only reads. */
  | "with-headers"
  /** Send it as it is, with no Access header: it goes somewhere else. */
  | "plain";

/** The origin (scheme, host, port) of an address, or null when it is not an address. */
export function originOf(address: string): string | null {
  try {
    const origin = new URL(address).origin;
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}

const READS = new Set(["GET", "HEAD"]);

export function planRequest(
  hqOrigin: string,
  address: string,
  method: string,
  isPageNavigation: boolean,
): Plan {
  const origin = originOf(address);
  if (origin === hqOrigin) return READS.has(method.toUpperCase()) ? "with-headers" : "abort";
  // A page of its own that is not the HQ's: the robot never goes there (it is a redirect to a login, or a link).
  if (isPageNavigation) return "abort";
  return "plain";
}

/** The request's headers with the two Access headers taken out, in any case of letters. */
export function withoutAccessHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const low = name.toLowerCase();
    if (low !== ID_HEADER && low !== SECRET_HEADER) out[name] = value;
  }
  return out;
}

/** The request's headers with the two Access headers put in (replacing any that were there). */
export function withAccessHeaders(
  headers: Record<string, string>,
  clientId: string,
  clientSecret: string,
): Record<string, string> {
  return {
    ...withoutAccessHeaders(headers),
    "CF-Access-Client-Id": clientId,
    "CF-Access-Client-Secret": clientSecret,
  };
}

/**
 * A response from the HQ's own address that points somewhere else is a failure: the robot is not
 * signed in, or the HQ moved. True for a 3xx whose Location leaves the HQ's origin.
 */
export function leavesTheHq(
  hqOrigin: string,
  requestAddress: string,
  status: number,
  location: string | null | undefined,
): boolean {
  if (status < 300 || status > 399 || !location) return false;
  if (originOf(requestAddress) !== hqOrigin) return false;
  let target: string | null;
  try {
    target = originOf(new URL(location, requestAddress).href);
  } catch {
    target = null;
  }
  return target !== hqOrigin;
}

/** A comma list of paths, each starting with one "/", no address, no blanks. Throws on anything else. */
export function parsePaths(list: string): string[] {
  const paths = list
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p !== "");
  for (const p of paths) {
    if (!p.startsWith("/") || p.startsWith("//") || /\s/.test(p)) {
      throw new Error("LOOK_PATHS holds a path that does not start with one /.");
    }
  }
  return paths;
}

/** The Brains' slugs from the reply of GET /api/brains. Anything else gives an empty list. */
export function brainSlugs(reply: unknown): string[] {
  const brains = (reply as { brains?: unknown } | null)?.brains;
  if (!Array.isArray(brains)) return [];
  const slugs: string[] = [];
  for (const b of brains) {
    const slug = (b as { slug?: unknown } | null)?.slug;
    if (typeof slug === "string" && /^[a-z0-9-]+$/.test(slug)) slugs.push(slug);
  }
  return slugs;
}

/** The picture's file name: a number, never the page's address. 01.png, 02.png, ...; a page's lower windows 01-2.png, 01-3.png, ... */
export function pictureName(index: number, more = 0): string {
  const page = String(index + 1).padStart(2, "0");
  return more > 0 ? `${page}-${more + 1}.png` : `${page}.png`;
}
