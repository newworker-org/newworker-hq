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
