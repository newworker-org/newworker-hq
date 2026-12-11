// Where a fact of a web page stands (brief R4, item 1). Pure: no database, no network.
//
// A site a person gave (the card's web field, state ours or confirmed) is the company's. Any other page the round
// read (origin crawl or lookup) is a guess: a site whose address matches the company's name may belong to another
// company with the same name. Every other origin (upload, typed, import, share_link) is the company's own record.

import type { CompanyCard } from "@hq/contracts";
import { keptKey } from "../search/address.js";

export type Standing = "own" | "given" | "unconfirmed";

/** The origins of a record the round read from the web. */
const WEB_ORIGINS = new Set(["crawl", "lookup"]);

const fold = (s: string): string => s.trim().toLocaleLowerCase("tr-TR");

/** A site a person gave: its host, and on a shared platform (config/close.yaml shared_hosts) the page's path too. */
export type GivenSite = { host: string; path: string | null };

/** The address of a page as compared: host (no "www."), path in small letters with no trailing slash. */
function placeOf(raw: string): { host: string; path: string } | null {
  const text = raw.trim();
  if (text === "") return null;
  const key = keptKey(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  if (key === null) return null;
  const url = new URL(key);
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase().replace(/\/+$/, "");
  return { host: host.startsWith("www.") ? host.slice(4) : host, path: path === "" ? "/" : path };
}

const within = (host: string, root: string): boolean => host === root || host.endsWith(`.${root}`);

/** The host of an address or a bare host, in small letters, a leading "www." dropped. Null: not an address. */
export function hostOf(raw: string): string | null {
  return placeOf(raw)?.host ?? null;
}

/**
 * The site a person gave: the card's web field (config/close.yaml web_label, as the service loaded it), state ours or
 * confirmed. On a shared platform (shared_hosts: linkedin.com, instagram.com and the like) the site is the given page
 * and the pages under it, never the whole platform; a bare shared host gives nothing. Null: none was given.
 */
export function givenSite(
  card: CompanyCard | null,
  site: { webLabel: string; sharedHosts: readonly string[] },
): GivenSite | null {
  for (const g of card?.groups ?? []) {
    if (g.key !== "who") continue;
    for (const f of g.fields) {
      if (fold(f.label) !== fold(site.webLabel)) continue;
      if (f.value === null || (f.state !== "ours" && f.state !== "confirmed")) continue;
      const place = placeOf(f.value);
      if (place === null) continue;
      if (!site.sharedHosts.some((h) => within(place.host, h)))
        return { host: place.host, path: null };
      if (place.path !== "/") return place;
    }
  }
  return null;
}

/** The host of the site a person gave (givenSite), for words. Null: none was given. */
export function givenHost(
  card: CompanyCard | null,
  site: { webLabel: string; sharedHosts: readonly string[] },
): string | null {
  return givenSite(card, site)?.host ?? null;
}

/**
 * Where a record stands: "given" when it was read from the web at the given site (its host or a subdomain of it; on a
 * shared platform the given page or a page under it), "unconfirmed" when it was read from any other web page, "own" for
 * every other origin.
 */
export function standing(origin: string, url: string | null, given: GivenSite | null): Standing {
  if (!WEB_ORIGINS.has(origin)) return "own";
  if (given === null || url === null) return "unconfirmed";
  const place = placeOf(url);
  if (place === null || !within(place.host, given.host)) return "unconfirmed";
  if (given.path === null) return "given";
  return place.path === given.path || place.path.startsWith(`${given.path}/`)
    ? "given"
    : "unconfirmed";
}

const MONTH_WORDS: Record<string, number> = {
  jan: 1,
  oca: 1,
  feb: 2,
  şub: 2,
  sub: 2,
  mar: 3,
  apr: 4,
  nis: 4,
  may: 5,
  jun: 6,
  haz: 6,
  jul: 7,
  tem: 7,
  aug: 8,
  ağu: 8,
  agu: 8,
  sep: 9,
  eyl: 9,
  oct: 10,
  eki: 10,
  nov: 11,
  kas: 11,
  dec: 12,
  ara: 12,
};

/**
 * The day a search engine gives a page, as yyyy-mm-dd: "2019-03-12", "12.03.2019", "12 Mar 2019", "Mar 12, 2019",
 * "12 Mart 2019". Null for anything else, "3 gün önce" too (a page that new is never before a company's start).
 */
export function pageDay(text: string | null): string | null {
  if (text === null) return null;
  const t = text.trim().toLocaleLowerCase("tr-TR");
  const day = (y: number, m: number, d: number) => {
    if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  };
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return day(Number(m[1]), Number(m[2]), Number(m[3]));
  m = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (m) return day(Number(m[3]), Number(m[2]), Number(m[1]));
  m = t.match(/^(\d{1,2})\s+(\p{L}{3})\p{L}*\.?\s+(\d{4})$/u);
  if (m) return day(Number(m[3]), MONTH_WORDS[m[2] as string] ?? 0, Number(m[1]));
  m = t.match(/^(\p{L}{3})\p{L}*\.?\s+(\d{1,2}),?\s+(\d{4})$/u);
  if (m) return day(Number(m[3]), MONTH_WORDS[m[1] as string] ?? 0, Number(m[2]));
  return null;
}

/**
 * Whether a page is dated before "this company since" (0051, ruling R1): such a page is about an earlier company, so
 * it is not a source about this one. False when either date is not known.
 */
export function beforeSince(pageDate: string | null, since: string | null): boolean {
  const day = pageDay(pageDate);
  return day !== null && since !== null && day < since;
}
