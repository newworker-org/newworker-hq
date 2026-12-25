// Which site a web address belongs to, and how two sites stand to each other (docs/contracts/customer-files.md, "A rule
// answered from a list"). A brand is one site, whatever page of it somebody wrote down. A place or a call is one page: the
// team's file says which of the two its cases are ("same_case"). Pure.

import { keyOf, normalise, onNeverList } from "../search/address.js";

/** Sites that hold many brands, each on a page of its own: markets, networks, stores of apps, lists of links. */
const MANY_BRANDS = [
  ...[
    "trendyol.com",
    "hepsiburada.com",
    "n11.com",
    "amazon.com",
    "amazon.com.tr",
    "ciceksepeti.com",
  ],
  ...["pttavm.com", "pazarama.com", "idefix.com", "yemeksepeti.com", "sahibinden.com", "etsy.com"],
  ...["alibaba.com", "ebay.com", "instagram.com", "facebook.com", "linkedin.com", "tiktok.com"],
  ...[
    "x.com",
    "twitter.com",
    "youtube.com",
    "youtu.be",
    "pinterest.com",
    "threads.net",
    "threads.com",
  ],
  ...["linktr.ee", "wikipedia.org", "google.com", "apps.apple.com", "medium.com"],
];

/** Endings under which every name belongs to somebody else. Beside these, "com.tr" and its like (SECOND). */
const SHARED_ENDINGS = [
  ...[
    "myshopify.com",
    "myikas.com",
    "wordpress.com",
    "blogspot.com",
    "wixsite.com",
    "business.site",
  ],
  ...["github.io", "pages.dev", "vercel.app", "netlify.app", "web.app"],
];
/** The word before a country's ending that is no name: "ornek.com.tr", "ornek.co.uk". */
const SECOND = /^(ac|av|bel|biz|co|com|dr|edu|gen|gov|info|k12|name|net|org|tel|tv|web)$/;

/** What a link carries to say where the reader came from. It changes nothing on the page. */
const CAMPAIGN = /^(utm_\w+|[a-z]*clid|gbraid|wbraid|igshid|mc_[ce]id)$/;

/** What makes two cases of a team the same. */
export type SameBy = "site" | "page";
/** "key" is what two addresses of one site have in common. "name" is the site's own word, without marks. */
export type Site = { key: string; own: string; name: string };

/** The part of a host that somebody owns: "ornek.com.tr" of "shop.ornek.com.tr". */
function owned(host: string): string {
  const words = host.split(".");
  const shared = SHARED_ENDINGS.find((e) => host.endsWith(`.${e}`));
  if (shared) return words.slice(-shared.split(".").length - 1).join(".");
  const [second = "", last = ""] = words.slice(-2);
  return words.slice(last.length === 2 && SECOND.test(second) ? -3 : -2).join(".");
}

export function siteOf(address: string | null | undefined, by: SameBy = "site"): Site | null {
  const url = address ? normalise(address) : null;
  if (!url) return null;
  const host = url.hostname.replace(/^www\./, "");
  // There a page is the brand, so the whole address counts and nothing is close to it.
  if (by === "page" || onNeverList(host, MANY_BRANDS)) {
    for (const k of [...url.searchParams.keys()]) if (CAMPAIGN.test(k)) url.searchParams.delete(k);
    return { key: keyOf(url).replace(/^https?:\/\/(www\.)?/, ""), own: "", name: "" };
  }
  const own = owned(host);
  return { key: host, own, name: (own.split(".")[0] ?? "").replaceAll("-", "") };
}

/** The first page of a site, in any of its languages. Any other word in the address may name a page: "/?p=123". */
const HOME = /^\/([a-z]{2}([-_][a-z]{2})?\/?)?((index|default|home)\.\w{2,5})?$/i;
export const isHome = (url: URL | null): boolean =>
  url !== null &&
  HOME.test(url.pathname) &&
  [...url.searchParams.keys()].every((k) => CAMPAIGN.test(k));

/** One site, two that may be the same brand's, or null. By page: one page, a page and the whole site it lies on, or null. */
export function compareSites(
  a: Site | null,
  b: Site | null,
  by: SameBy = "site",
): "same" | "similar" | null {
  if (!a || !b) return null;
  if (a.key === b.key) return "same";
  if (by === "page") {
    const [short, long] = a.key.length < b.key.length ? [a.key, b.key] : [b.key, a.key];
    return !short.includes("/") && long.startsWith(`${short}/`) ? "similar" : null;
  }
  return a.own !== "" && (a.own === b.own || a.name === b.name) ? "similar" : null;
}
