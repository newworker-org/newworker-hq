// Addresses to read: one normal form to compare by, and the addresses never queued (worker.md,
// "The placeholder record for an address"). Pure: no database, no network.

export type Address =
  | { ok: true /** The form kept and compared. */; url: string }
  | { ok: false; reason: "invalid" | "credentials" | "never_host" };

/**
 * The compared form of an address: scheme and host in small letters, no fragment, no default
 * port, no dot at the end of the host, no empty query, and no trailing slash on the path (so "https://Ornek.com/a/" and "https://ornek.com/a#x"
 * are one). The query stays: it can change the page. Null for text that is not an http or https
 * address.
 */
export function normalise(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.hostname === "") return null;
  url.hash = "";
  // "ornek.com." is the host "ornek.com", and "/a?" with an empty query is "/a".
  if (url.hostname.endsWith(".")) url.hostname = url.hostname.replace(/\.+$/, "");
  if (url.hostname === "") return null;
  if (url.search === "") url.search = "";
  const path = url.pathname.replace(/\/+$/, "");
  url.pathname = path === "" ? "/" : path;
  return url;
}

/** The address as text, the one form compared and stored: the path "/" is written as nothing. */
export function keyOf(url: URL): string {
  const text = url.toString();
  return url.pathname === "/" && url.search === "" ? text.replace(/\/$/, "") : text;
}

/** Whether a host is on the list or a subdomain of a host on it. */
export function onNeverList(hostname: string, neverHosts: readonly string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return neverHosts.some((h) => host === h || host.endsWith(`.${h}`));
}

/** An address to queue: its normal form, or why it is never queued. */
export function checkAddress(raw: string, neverHosts: readonly string[]): Address {
  const url = normalise(raw);
  if (url === null) return { ok: false, reason: "invalid" };
  if (url.username !== "" || url.password !== "") return { ok: false, reason: "credentials" };
  if (onNeverList(url.hostname, neverHosts)) return { ok: false, reason: "never_host" };
  return { ok: true, url: keyOf(url) };
}

/** The compared form of an address already kept, or null when it cannot be read. */
export function keptKey(stored: string): string | null {
  const url = normalise(stored);
  return url === null ? null : keyOf(url);
}
