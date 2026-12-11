// What "Bu mu?" reads from one page of a company's site (task R3.1). Pure: no network, no model.
// Text from the web is data (CLAUDE.md rule 7): it is cut, read by fixed rules, and never followed.

import type { IdentityConfig } from "./config.js";

/** What one page gives. Every text is cut to its contract length by the caller. */
export type PageRead = {
  title: string | null;
  /** The name the site gives itself: og:site_name, else the organisation's name in its JSON-LD. */
  name: string | null;
  description: string | null;
  /** Legal names found, as written, the JSON-LD legalName first. */
  legal: string[];
  /** The newest date written on the page (yyyy-mm-dd), not after `today`. */
  newest: string | null;
  /** The newest copyright year. */
  copyright: number | null;
  /** "this company since": a founding date or year as the page writes it (yyyy-mm-dd). */
  since: string | null;
  /** A brand, a franchisor or a group: a unit word was found. */
  units: boolean;
  /** The words a sector is read from: title, description and headings, in small letters. */
  sectorText: string;
  /** The words of the whole page, in small letters, for the name check. */
  text: string;
  /** The page's own links that may lead to the legal name (absolute addresses on the same host). */
  legalLinks: string[];
};

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ccedil: "ç",
  Ccedil: "Ç",
  ouml: "ö",
  Ouml: "Ö",
  uuml: "ü",
  Uuml: "Ü",
  copy: "©",
  ndash: "–",
  mdash: "—",
};

/** HTML entities to letters: the named ones Turkish pages use, and every numbered one. */
export function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] === "#") {
      const n =
        code[1] === "x" || code[1] === "X"
          ? Number.parseInt(code.slice(2), 16)
          : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " ";
    }
    return NAMED[code] ?? all;
  });
}

const fold = (s: string) => s.toLocaleLowerCase("tr-TR");
const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/** The visible text of a page: scripts, styles and tags gone, entities read, spaces made one. */
export function pageText(html: string): string {
  return flat(
    decode(
      html
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
        .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|td|section|footer|header)>/gi, " | ")
        .replace(/<[^>]*>/g, " "),
    ),
  );
}

function meta(html: string, key: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const named = tag.match(/\b(?:name|property)\s*=\s*["']([^"']+)["']/i)?.[1];
    if (named === undefined || named.toLowerCase() !== key) continue;
    const content = tag.match(/\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i);
    const value = content?.[1] ?? content?.[2];
    if (value !== undefined && flat(decode(value)) !== "") return flat(decode(value));
  }
  return null;
}

/** The objects of the page's JSON-LD blocks, flat (a @graph is opened). A block that does not parse is skipped. */
function jsonLd(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const blocks = html.match(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi,
  );
  const walk = (v: unknown) => {
    if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v !== null && typeof v === "object") {
      const o = v as Record<string, unknown>;
      out.push(o);
      if (o["@graph"] !== undefined) walk(o["@graph"]);
    }
  };
  for (const block of blocks ?? []) {
    const body = block.replace(/^<script\b[^>]*>/i, "").replace(/<\/script\s*>$/i, "");
    try {
      walk(JSON.parse(body));
    } catch {
      // not JSON: skipped
    }
  }
  return out;
}

const isOrg = (o: Record<string, unknown>) => {
  const t = o["@type"];
  const types = Array.isArray(t) ? t : [t];
  return types.some(
    (x) =>
      typeof x === "string" &&
      /Organization|Corporation|LocalBusiness|RealEstateAgent|Store/i.test(x),
  );
};
const str = (v: unknown): string | null =>
  typeof v === "string" && flat(decode(v)) !== "" ? flat(decode(v)) : null;

const MONTHS: Record<string, number> = {
  ocak: 1,
  şubat: 2,
  mart: 3,
  nisan: 4,
  mayıs: 5,
  haziran: 6,
  temmuz: 7,
  ağustos: 8,
  eylül: 9,
  ekim: 10,
  kasım: 11,
  aralık: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");
/** A real day as yyyy-mm-dd, or null. */
export function dayOf(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Every date the text writes: 12.03.2024, 12/03/2024, 2024-03-12, 12 Mart 2024. */
export function datesIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/g)) {
    const d = dayOf(Number(m[3]), Number(m[2]), Number(m[1]));
    if (d) out.push(d);
  }
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const d = dayOf(Number(m[1]), Number(m[2]), Number(m[3]));
    if (d) out.push(d);
  }
  for (const m of fold(text).matchAll(
    /\b(\d{1,2})\s+(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+(\d{4})\b/gu,
  )) {
    const d = dayOf(Number(m[3]), MONTHS[m[2] as string] ?? 0, Number(m[1]));
    if (d) out.push(d);
  }
  return out;
}

/** "this company since", as the text writes it: a founding year, the earliest one that is said so. */
export function sinceIn(text: string): string | null {
  const t = fold(text);
  const years: number[] = [];
  const patterns = [
    /\b((?:19|20)\d{2})\s*(?:yılından beri|yılından bu yana|'?(?:den|dan|ten|tan) beri|'?(?:den|dan|ten|tan) bu yana)/gu,
    /\bkuruluş(?:u|umuz)?(?: yılı| tarihi)?\s*[:-]?\s*((?:19|20)\d{2})\b/gu,
    /\b((?:19|20)\d{2})\s*yılında\s*kurul/gu,
    /\b(?:since|est\.?|founded(?: in)?)\s*((?:19|20)\d{2})\b/gu,
  ];
  for (const p of patterns) for (const m of t.matchAll(p)) years.push(Number(m[1]));
  if (years.length === 0) return null;
  return `${Math.min(...years)}-01-01`;
}

/**
 * The legal names a text writes: words that start with a capital (or a digit, "&" or "ve"/"VE" between them) right
 * before a legal ending ("Anonim Şirketi", "A.Ş.", "Ltd. Şti."). Stops at a sign (":", "|", "©") or a year.
 */
export function legalNamesIn(text: string, endings: readonly string[]): string[] {
  const out: string[] = [];
  const lower = fold(text);
  for (const ending of endings) {
    let at = lower.indexOf(ending);
    while (at !== -1) {
      const after = lower[at + ending.length];
      const before = lower[at - 1];
      // A whole ending: a space before it, and no letter right after it.
      if (before === " " && (after === undefined || !/\p{L}/u.test(after))) {
        const head = text.slice(Math.max(0, at - 160), at).trimEnd();
        const words = head.split(" ");
        const kept: string[] = [];
        for (let i = words.length - 1; i >= 0 && kept.length < 14; i -= 1) {
          const w = words[i] as string;
          if (w === "") break;
          if (/^(ve|VE|Ve|&|-)$/.test(w) && kept.length > 0) {
            kept.unshift(w);
            continue;
          }
          if (/^(19|20)\d{2}$/.test(w) || /[:|©®™»«]/.test(w)) break;
          if (!/^[\p{Lu}\d&]/u.test(w)) break;
          kept.unshift(w);
        }
        while (kept.length > 0 && /^(ve|VE|Ve|&|-)$/.test(kept[0] as string)) kept.shift();
        if (kept.length > 0) {
          const name = flat(`${kept.join(" ")} ${text.slice(at, at + ending.length)}`);
          if (name.length <= 300) out.push(name);
        }
      }
      at = lower.indexOf(ending, at + ending.length);
    }
  }
  return out;
}

/** The legal name to show: the one written most often, the longest of those. */
export function pickLegal(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  const count = new Map<string, { name: string; n: number }>();
  for (const name of names) {
    const key = fold(name);
    const was = count.get(key);
    count.set(key, { name: was?.name ?? name, n: (was?.n ?? 0) + 1 });
  }
  return (
    [...count.values()].sort((a, b) => b.n - a.n || b.name.length - a.name.length)[0]?.name ?? null
  );
}

/** Reads one page of `host`, fetched at `address`. `today` bounds the dates (a page may write a future event). */
export function readPage(
  html: string,
  address: string,
  config: IdentityConfig,
  today: string,
): PageRead {
  const text = pageText(html);
  const ld = jsonLd(html);
  const org = ld.find(isOrg);
  const titleTag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1];
  const title = titleTag ? flat(decode(titleTag.replace(/<[^>]*>/g, " "))) || null : null;
  const name = meta(html, "og:site_name") ?? (org ? str(org.name) : null);
  const description = meta(html, "description") ?? meta(html, "og:description");
  const headings = (html.match(/<h[12]\b[^>]*>[\s\S]*?<\/h[12]\s*>/gi) ?? [])
    .map((h) => decode(h.replace(/<[^>]*>/g, " ")))
    .join(" ");

  const legal = [
    ...(org && str(org.legalName) ? [str(org.legalName) as string] : []),
    ...legalNamesIn(text, config.legalEndings),
  ];

  const dated = [
    ...datesIn(text),
    ...[...html.matchAll(/<time\b[^>]*datetime\s*=\s*["'](\d{4}-\d{2}-\d{2})/gi)].map(
      (m) => m[1] as string,
    ),
    ...ld.flatMap((o) =>
      ["dateModified", "datePublished"].flatMap((k) => {
        const v = str(o[k])?.slice(0, 10);
        return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? [v] : [];
      }),
    ),
  ].filter((d) => d <= today && d >= "1990-01-01");
  const newest = dated.length > 0 ? (dated.sort().at(-1) ?? null) : null;

  const thisYear = Number(today.slice(0, 4));
  const years = [
    ...text.matchAll(
      /(?:©|copyright|telif)\s*(?:\(c\)\s*)?((?:19|20)\d{2})(?:\s*[-–]\s*((?:19|20)\d{2}))?/giu,
    ),
  ]
    .flatMap((m) => [Number(m[1]), ...(m[2] ? [Number(m[2])] : [])])
    .filter((y) => y <= thisYear && y >= 1990);
  const copyright = years.length > 0 ? Math.max(...years) : null;

  const founding = org ? str(org.foundingDate) : null;
  const sinceLd = founding?.match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/);
  const since =
    sinceLd !== null && sinceLd !== undefined
      ? dayOf(Number(sinceLd[1]), Number(sinceLd[2] ?? 1), Number(sinceLd[3] ?? 1))
      : sinceIn(text);

  const lowerText = fold(text);
  const units = config.unitWords.some((w) => lowerText.includes(w));

  const base = new URL(address);
  const legalLinks: string[] = [];
  for (const m of html.matchAll(
    /<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a\s*>/gi,
  )) {
    let url: URL;
    try {
      url = new URL(decode(m[1] as string), base);
    } catch {
      continue;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    if (url.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) continue;
    const said = fold(`${decodeURIComponent(url.pathname)} ${pageText(m[2] as string)}`);
    if (!config.legalPages.some((w) => said.includes(w))) continue;
    url.hash = "";
    const kept = url.toString();
    if (kept !== base.toString() && !legalLinks.includes(kept)) legalLinks.push(kept);
  }

  return {
    title,
    name,
    description,
    legal,
    newest,
    copyright,
    since,
    units,
    sectorText: fold(`${title ?? ""} ${description ?? ""} ${name ?? ""} ${headings}`),
    text: lowerText,
    legalLinks,
  };
}

/** The sector of config/identity.yaml with most words in `text`, or null when none has one. */
export function sectorOf(text: string, sectors: IdentityConfig["sectors"]): string | null {
  let best: { name: string; n: number } | null = null;
  for (const s of sectors) {
    const n = s.words.reduce((sum, w) => sum + (text.split(w).length - 1), 0);
    if (n > 0 && (best === null || n > best.n)) best = { name: s.name, n };
  }
  return best?.name ?? null;
}

/** Letters with their Turkish marks taken off, small: for comparing a name with a domain. */
export function plain(text: string): string {
  return fold(text)
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "");
}

/** The words of a name, in order, letters and digits only, without its legal ending. */
export function nameWords(name: string, endings: readonly string[]): string[] {
  let n = fold(name);
  for (const e of endings) if (n.endsWith(` ${e}`)) n = n.slice(0, -e.length - 1);
  return plain(n).match(/[a-z0-9]+/g) ?? [];
}

/**
 * Whether the typed name is on the site: its words side by side in the title, the site's name, the legal name or the
 * page's text, or as the domain's first label ("Örnek Yapı": ornekyapi.com.tr). Words apart do not count: a page that
 * says "örnek" here and "yapı" there is not "Örnek Yapı".
 */
export function carriesName(
  typed: string,
  site: {
    domain: string;
    title: string | null;
    name: string | null;
    legal: string | null;
    text: string;
  },
  endings: readonly string[],
): boolean {
  const words = nameWords(typed, endings);
  if (words.length === 0) return false;
  const hay = ` ${plain(`${site.title ?? ""} ${site.name ?? ""} ${site.legal ?? ""} ${site.text}`).replace(/[^a-z0-9]+/g, " ")} `;
  // The domain's first label: the words run together ("ornekyapi"), or its dashed parts starting with them
  // ("ornek-yapi-market"). A longer word does not count: "ornekcamlar" is not "Örnek Cam".
  const label = plain(site.domain.split(".")[0] ?? "");
  const parts = label.split("-");
  const inDomain =
    label.replace(/-/g, "") === words.join("") || words.every((w, i) => parts[i] === w);
  return hay.includes(` ${words.join(" ")} `) || inDomain;
}

/** The letter mark: the first letter of the site's name, its legal name, else its domain. One capital. */
export function letterOf(...names: (string | null)[]): string {
  for (const n of names) {
    const l = n?.match(/\p{L}/u)?.[0];
    if (l) return l.toLocaleUpperCase("tr-TR");
  }
  return "?";
}
