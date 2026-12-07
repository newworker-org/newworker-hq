// The web address of a company, checked and written one way. The browser never fetches it.

const SCHEME = /^https?:\/\//i;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * "" for no address (allowed), the address as `<scheme>://<host><path>` (no query, no fragment, no
 * trailing slash), or null when it is not one we keep: another scheme, no dot in the host, an IP
 * address, a user or password, a port, or more than 300 characters.
 */
export function webAddress(text: string): string | null {
  const given = text.trim();
  if (given === "") return "";
  if (given.length > 300) return null;
  let full = given;
  if (!SCHEME.test(given)) {
    // A colon before the first slash is another scheme, a port or a password.
    const slash = given.indexOf("/");
    const colon = given.indexOf(":");
    if (colon !== -1 && (slash === -1 || colon < slash)) return null;
    full = `https://${given}`;
  }
  let url: URL;
  try {
    url = new URL(full);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "" || url.port !== "") return null;
  const host = url.hostname;
  if (!host.includes(".") || host.startsWith("[") || IPV4.test(host)) return null;
  if (host.startsWith(".") || host.endsWith("..")) return null;
  return `${url.protocol}//${host}${url.pathname.replace(/\/+$/, "")}`;
}
