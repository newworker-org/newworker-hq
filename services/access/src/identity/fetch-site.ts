// One page of a company's site, read for "Bu mu?" (task R3.1). The fetcher's manners (config/fetch.yaml): our name
// in the user agent, robots.txt asked first, never a host on never_hosts, only ports 80 and 443, no user or password,
// no IP address. A redirect may only go to the same host or its "www." twin. At most max_bytes are read.
// Text from the web is data: it is returned as text and never followed.

import { checkAddress } from "../search/address.js";
import type { IdentityConfig } from "./config.js";

export type Fetched =
  | { ok: true; address: string; html: string }
  | { ok: false; why: "address" | "robots" | "failed" | "not_page" | "moved_away" };

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");

/** The address to read, or null when it is not one we read. */
export function readable(raw: string, config: IdentityConfig): URL | null {
  const checked = checkAddress(
    /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`,
    config.neverHosts,
  );
  if (!checked.ok) return null;
  const url = new URL(checked.url);
  if (url.port !== "" || IPV4.test(url.hostname) || url.hostname.startsWith("[")) return null;
  if (!url.hostname.includes(".")) return null;
  return url;
}

/** Whether robots.txt lets our token (or "*") read `path`: the longest matching rule wins, Allow on a tie. */
export function robotsAllow(robots: string, token: string, path: string): boolean {
  type Group = { agents: string[]; rules: { allow: boolean; path: string }[] };
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = (m[1] as string).toLowerCase();
    const value = (m[2] as string).trim();
    if (key === "user-agent") {
      if (!lastWasAgent || current === null) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && current !== null) {
      lastWasAgent = false;
      if (value !== "") current.rules.push({ allow: key === "allow", path: value });
    } else lastWasAgent = false;
  }
  const own = groups.filter((g) => g.agents.some((a) => a === token.toLowerCase()));
  const rules = (own.length > 0 ? own : groups.filter((g) => g.agents.includes("*"))).flatMap(
    (g) => g.rules,
  );
  let best: { allow: boolean; len: number } | null = null;
  for (const r of rules) {
    const prefix = r.path.replace(/\*.*$/, "").replace(/\$$/, "");
    if (!path.startsWith(prefix)) continue;
    const len = r.path.length;
    if (best === null || len > best.len || (len === best.len && r.allow))
      best = { allow: r.allow, len };
  }
  return best === null || best.allow;
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(size, maxBytes));
  let at = 0;
  for (const p of parts) {
    const take = Math.min(p.length, out.length - at);
    out.set(p.subarray(0, take), at);
    at += take;
    if (at >= out.length) break;
  }
  return out;
}

/** The text of the bytes, in the page's own charset (header, else <meta charset>), utf-8 when it names none we know. */
export function textOf(bytes: Uint8Array, contentType: string | null): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const named =
    contentType?.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1] ??
    head.match(/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i)?.[1] ??
    "utf-8";
  try {
    return new TextDecoder(named.toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

export type SiteFetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Reads one page. `robots` keeps each host's robots.txt for this one "Bu mu?" (a Map the caller makes), so a site is
 * asked once. Never throws: a page that cannot be read says why.
 */
export async function fetchPage(
  raw: string,
  config: IdentityConfig,
  send: SiteFetch,
  robots: Map<string, Promise<string>>,
): Promise<Fetched> {
  let url = readable(raw, config);
  if (url === null) return { ok: false, why: "address" };
  const home = bare(url.hostname);
  const headers = { "user-agent": config.userAgent, accept: "text/html,application/xhtml+xml" };
  const signal = AbortSignal.timeout(config.timeoutMs);
  try {
    for (let hop = 0; hop <= config.maxRedirects; hop += 1) {
      const origin = `${url.protocol}//${url.host}`;
      if (!robots.has(origin)) {
        robots.set(
          origin,
          // Not followed: a robots.txt that moves is read as none, so a redirect never leads the read elsewhere.
          send(`${origin}/robots.txt`, { headers, signal, redirect: "manual" })
            .then(async (r) => {
              if (r.ok) return textOf(await readCapped(r, 262144), null);
              await r.body?.cancel().catch(() => {});
              // A server that fails on robots.txt may not want us: read as "disallow all" (RFC 9309, 2.3.1.4).
              return r.status >= 500 ? "User-agent: *\nDisallow: /" : "";
            })
            .catch(() => "User-agent: *\nDisallow: /"),
        );
      }
      if (
        !robotsAllow(
          await (robots.get(origin) as Promise<string>),
          config.robotsToken,
          url.pathname,
        )
      )
        return { ok: false, why: "robots" };
      const response = await send(url.toString(), { headers, signal, redirect: "manual" });
      if (response.status >= 300 && response.status < 400) {
        const to = response.headers.get("location");
        await response.body?.cancel().catch(() => {});
        if (!to) return { ok: false, why: "failed" };
        const next = readable(new URL(to, url).toString(), config);
        if (next === null || bare(next.hostname) !== home) return { ok: false, why: "moved_away" };
        url = next;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return { ok: false, why: "failed" };
      }
      const type = response.headers.get("content-type");
      if (type !== null && !/html/i.test(type)) {
        await response.body?.cancel().catch(() => {});
        return { ok: false, why: "not_page" };
      }
      const html = textOf(await readCapped(response, config.maxBytes), type);
      return { ok: true, address: url.toString(), html };
    }
    return { ok: false, why: "failed" };
  } catch {
    return { ok: false, why: "failed" };
  }
}
