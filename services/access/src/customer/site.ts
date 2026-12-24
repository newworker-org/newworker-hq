// Which site a web address belongs to, and how two sites stand to each other (docs/contracts/customer-files.md, "A rule
// answered from a list"). A brand is one site, whatever page of it somebody wrote down. Pure.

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

export function siteOf(address: string | null | undefined): Site | null {
  const url = address ? normalise(address) : null;
  if (!url) return null;
  const host = url.hostname.replace(/^www\./, "");
  // There a page is the brand, so the whole address counts and nothing is close to it.
  if (onNeverList(host, MANY_BRANDS))
    return { key: keyOf(url).replace(/^https?:\/\/(www\.)?/, ""), own: "", name: "" };
  const own = owned(host);
  return { key: host, own, name: (own.split(".")[0] ?? "").replaceAll("-", "") };
}

/** One site, two that may be the same brand's, or null. */
export function compareSites(a: Site | null, b: Site | null): "same" | "similar" | null {
  if (!a || !b) return null;
  if (a.key === b.key) return "same";
  return a.own !== "" && (a.own === b.own || a.name === b.name) ? "similar" : null;
}
