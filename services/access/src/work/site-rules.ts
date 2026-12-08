// Where a fact of a web page stands (brief R4, item 1). Pure: no database, no network.
//
// A site a person gave (the card's web field, state ours or confirmed) is the company's. Any other page the round
// read (origin crawl or lookup) is a guess: a site whose address matches the company's name may belong to another
// company with the same name. Every other origin (upload, typed, import, share_link) is the company's own record.

import type { CompanyCard } from "@hq/contracts";
import { keptKey } from "../search/address.js";
import { readCloseConfig } from "./close-config.js";

export type Standing = "own" | "given" | "unconfirmed";

/** The origins of a record the round read from the web. */
const WEB_ORIGINS = new Set(["crawl", "lookup"]);

const fold = (s: string): string => s.trim().toLocaleLowerCase("tr-TR");

let webLabel: string | null = null;

/**
 * The card's web field: the one "who" label of config/close.yaml that names the web. Read from the file once, so the
 * label is never typed twice.
 */
export function webLabelOf(who: readonly string[]): string {
  const found = who.filter((l) => fold(l).includes("web"));
  if (found.length !== 1)
    throw new Error("config/close.yaml: labels.who needs exactly one web label");
  return found[0] as string;
}

function theWebLabel(): string {
  webLabel ??= webLabelOf(readCloseConfig().labels.who);
  return webLabel;
}

/** The host of an address or a bare host, in small letters, a leading "www." dropped. Null: not an address. */
export function hostOf(raw: string): string | null {
  const text = raw.trim();
  if (text === "") return null;
  const key = keptKey(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  if (key === null) return null;
  const host = new URL(key).hostname.toLowerCase();
  return host.startsWith("www.") ? host.slice(4) : host;
}

/** The host of the site a person gave: the card's web field, state ours or confirmed. Null: none was given. */
export function givenHost(card: CompanyCard | null, label: string = theWebLabel()): string | null {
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
