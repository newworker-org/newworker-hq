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

/** The host of an address or a bare host, in small letters, a leading "www." dropped. Null: not an address. */
export function hostOf(raw: string): string | null {
  const text = raw.trim();
  if (text === "") return null;
  const key = keptKey(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  if (key === null) return null;
  const host = new URL(key).hostname.toLowerCase();
  return host.startsWith("www.") ? host.slice(4) : host;
}

/**
 * The host of the site a person gave: the card's web field (`label`, config/close.yaml web_label, as the service
 * loaded it), state ours or confirmed. Null: none was given.
 */
export function givenHost(card: CompanyCard | null, label: string): string | null {
  for (const g of card?.groups ?? []) {
    if (g.key !== "who") continue;
    for (const f of g.fields) {
      if (fold(f.label) !== fold(label)) continue;
      if (f.value === null || (f.state !== "ours" && f.state !== "confirmed")) continue;
      const host = hostOf(f.value);
      if (host !== null) return host;
    }
  }
  return null;
}

/**
 * Where a record stands: "given" when it was read from the web at the given host or a subdomain of it,
 * "unconfirmed" when it was read from any other web page, "own" for every other origin.
 */
export function standing(origin: string, url: string | null, given: string | null): Standing {
  if (!WEB_ORIGINS.has(origin)) return "own";
  if (given === null || url === null) return "unconfirmed";
  const host = hostOf(url);
  if (host !== null && (host === given || host.endsWith(`.${given}`))) return "given";
  return "unconfirmed";
}
