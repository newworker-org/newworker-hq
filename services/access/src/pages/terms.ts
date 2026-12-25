// The terms of a site: which of its links speak of them, what its site map says, and which of its sentences forbid us
// something, as far as code can see. Pure: no network, no model.
//
// Every rule here errs to one side. A link that is no page of terms costs one page more. One that is missed could say of a
// site that it has none, and that would open it.

import { parse, type DefaultTreeAdapterTypes as Tree } from "parse5";
import { onNeverList } from "../search/address.js";
import { even } from "./even.js";
import type { Forbids, Look, TermsLine, TermsSeen } from "./types.js";

/** Small letters without their marks, so "KOŞULLARI", "koşulları" and "kosullari" are one word. */
const plain = (text: string) =>
  text.toLocaleLowerCase("tr").normalize("NFKD").replace(/\p{M}/gu, "").replaceAll("ı", "i");

// ---------- links ----------
const RANKS = [
  /kullani(m|ci) ?(kosul|sart|sozlesme)|yasal ?(uyari|bildirim|not)|hukuki ?(uyari|bildirim)|telif|terms ?(of|and|&) ?(use|service|conditions)|terms ?conditions|user ?agg?reement|legal ?(notice|information)|copyright/,
  /uye(lik)? ?sozlesme|sozlesme(ler)? ve form|hukum ve (kosul|sart)|^(site )?(sozlesmeler|sozlesme|kosullar|sartlar|yasal|legal|terms|hukuki)$|site ?kosul/,
  /satis ?sozlesme|^kunye( bilgi\w*)?$|kunye(si)?$|^imprint$/,
];
/** Pages that are never a site's terms, whatever else their name says. */
const OTHER =
  /gizlilik|kvkk|aydinlatma|cerez|cookie|privacy|iade|teslimat|kargo|kampanya|garanti|odeme|cekilis/;
/** A longer name is a headline. */
const WORDS_MOST = 6;

/** The words of a link's address that name a page: its last pieces, and what a "?" asks for. */
function namesIn(url: URL): string[] {
  const read = (part: string) => {
    try {
      return decodeURIComponent(part.replaceAll("+", " "));
    } catch {
      return part;
    }
  };
  const pieces = url.pathname.split("/").filter(Boolean).slice(-2);
  return [...pieces, ...url.searchParams.values()].map((part) =>
    read(part)
      .replace(/\.\w{2,5}$/, "")
      .replace(/[-_]+(pg|id|p|c)?\d*$/i, "")
      .replace(/[-_.]+/g, " "),
  );
}

const NO_PAGE = /\.(jpe?g|png|webp|gif|svg|avif|ico|mp4|zip)$/i;

/** How much a link speaks of the site's terms: 1 the most, 3 the least, 0 not at all. */
export function termsRank(words: string, url: URL): 0 | 1 | 2 | 3 {
  if (NO_PAGE.test(url.pathname)) return 0;
  const names = [words, ...namesIn(url)]
    .map((name) => plain(name).replace(/\s+/g, " ").trim())
    .filter((name) => name !== "" && name.split(" ").length <= WORDS_MOST);
  const ranks = names.flatMap((name) => {
    const at = RANKS.findIndex((rank) => rank.test(name));
    return at < 0 || (at > 0 && OTHER.test(name)) ? [] : [at + 1];
  });
  return ranks.length === 0 ? 0 : (Math.min(...ranks) as 1 | 2 | 3);
}

/** An address that speaks of terms, and how plainly (termsRank). */
export type TermsLink = { address: string; rank: 1 | 2 | 3 };
const LINKS_MOST = 8;
/** Whose terms stand on many sites, under a form or in the foot, and bind nobody who reads the site itself. */
const PROVIDERS = ["google.com", "hcaptcha.com", "cloudflare.com", "shopify.com", "apple.com"];
const isProvider = (url: URL) => onNeverList(url.hostname, PROVIDERS);
/** The links of a page that speak of the site's terms, those that say it plainest first. Hidden ones and other sites' too. */
export function termsLinksIn(html: string, at: URL): TermsLink[] {
  const found = new Map<string, TermsLink>();
  const stack: Tree.Node[] = [parse(html)];
  let base = at;
  for (let node = stack.pop(); node; node = stack.pop()) {
    if ("tagName" in node) {
      const href = node.attrs.find((a) => a.name === "href")?.value;
      const to = href === undefined ? null : URL.parse(href.trim(), base.href);
      if (node.tagName === "base" && to) base = to;
      if (node.tagName === "a" && to && /^https?:$/.test(to.protocol)) {
        to.hash = "";
        const rank = termsRank(textIn(node).slice(0, 200), to);
        const there = found.get(to.href);
        if (rank !== 0 && to.href !== at.href && !isProvider(to) && (!there || rank < there.rank))
          found.set(to.href, { address: to.href, rank });
      }
    }
    if ("childNodes" in node) stack.push(...node.childNodes.toReversed());
  }
  return plainest(found.values());
}
const plainest = (all: Iterable<TermsLink>) =>
  [...all].toSorted((a, b) => a.rank - b.rank).slice(0, LINKS_MOST);
function textIn(from: Tree.ParentNode): string {
  const stack: Tree.Node[] = [from];
  let out = "";
  for (let node = stack.pop(); node; node = stack.pop()) {
    if ("value" in node) out += ` ${node.value}`;
    else if ("childNodes" in node) stack.push(...node.childNodes.toReversed());
  }
  return out.replace(/\s+/g, " ").trim();
}

// ---------- the site map ----------
/** Maps that hold a site's goods, its news or its pictures. No page of terms stands there. */
const GOODS =
  /product|urun|collection|koleksiyon|kategori|categor|brand|marka|image|gorsel|video|news|haber|blog|post|yazar|author|tag|etiket|galeri|\d{4}-\d\d/;
const PAGES = /page|sayfa|static|statik|content|icerik|kurumsal|policy|politika|sozlesme/;

export type SiteMap =
  | { kind: "pages"; terms: TermsLink[] }
  /** A map of maps. "first": they name the pages of the site itself. "maybe": nobody can tell what they hold. */
  | { kind: "maps"; first: string[]; maybe: string[] };
/** What a site map says of the site's terms. Null: this is none. */
export function mapIn(text: string): SiteMap | null {
  const kind = /<(?:\w+:)?(urlset|sitemapindex)\b/i.exec(text)?.[1]?.toLowerCase();
  if (kind === undefined) return null;
  const all = [
    ...text.matchAll(/<(?:\w+:)?loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*</gi),
  ]
    .map((m) => (m[1] ?? "").replaceAll("&amp;", "&"))
    .filter((address) => /^https?:\/\//i.test(address) && URL.canParse(address));
  if (kind === "urlset") {
    const terms = [...new Set(all)].flatMap((address): TermsLink[] => {
      const rank = termsRank("", new URL(address));
      return rank === 0 ? [] : [{ address, rank }];
    });
    return { kind: "pages", terms: plainest(terms) };
  }
  return { kind: "maps", ...mapsWorthAsking(all) };
}
/** Of the addresses of maps: those that name the site's own pages, and those that nobody can tell. */
export function mapsWorthAsking(all: readonly string[]): { first: string[]; maybe: string[] } {
  const name = (address: string) => plain(new URL(address).pathname + new URL(address).search);
  const known = all.filter((a) => URL.canParse(a));
  const first = known.filter((a) => PAGES.test(name(a)));
  return { first, maybe: known.filter((a) => !first.includes(a) && !GOODS.test(name(a))) };
}

// ---------- sentences that forbid ----------
export type Finding = { kind: Forbids; sentence: string };

const ROBOTS =
  /\b(robot(?! ?degil)|spider|crawl(er|ing)|orumcek|scrap(er|ing)|bot(lar|s)?\b|veri madenciligi|data mining)/;
const AUTOMATIC =
  /\b(otomatik (arac|program|yazilim|sistem|yontem|yol)|automat(ed|ic) (means|tool|device|system|process))/;
/** What the law on personal data has every shop say of its own machines. */
const OWN_MACHINES = /kisisel veri|islenen veri|personal data/;
const YOUR_RIGHT = /otomatik sistem\w*( ile| \w+iyla)? analiz/g;
const NOT =
  /m[ae]z(lar|siniz)?\b|yasak|izinsiz|kacin|aykiri|ihlal|\b(not|no|never|without|prohibit\w*|forbid\w*)\b/;
/** A line of a list of what is forbidden: the word "forbidden" stands above it. */
const DOING = /m[ae]([ky]|si|s?in[ae]?)?\b|kullan|\bus(e|ing)\b|ing\b/;
const THE_SITE = /\bsite|icerik|sayfa|erisi|veri|taran|content|page|access/;

const COPY =
  "(kopya|cogalt|alinti|iktibas|yayinla|yayimla|dagit|kullanil|copy|copie|reproduc|quot|republish|distribut|used?\\b)";
const NO_LEAVE =
  "(izinsiz|izni? ?(olmadan|olmaksizin|alinmadan|alinmaksizin|alinmadikca)|without (?!your)[\\w ,'’]{0,60}(permission|consent|authori[sz]ation))";
const COPYING = [
  new RegExp(`${NO_LEAVE}.*${COPY}|${COPY}.*${NO_LEAVE}`),
  /(kopyalana|cogaltila|alintilana|iktibas edile|alinti yapila|yayinlana|yayimlana)m[ae]z/,
  /(may|must|can) ?not (be )?(copy|copied|reproduce|republish|quote)/,
];
/** The exchange's own words on its index. Every page of finance news has to carry them, and they bind nothing else. */
const EXCHANGE = /^["“]?bist (isim|ismi)\b/;
const PRIVATE = [
  /(kisisel|sahsi|ozel|bireysel) (ve ticari olmayan )?(kullanim|amac)|non ?-?commercial|personal use/,
  /ticari (olmayan )?amac.{0,120}((kullan|isle|sat|devred|aktar)\w*m[ae]z|yasak)|(yalniz|sadece).{0,120}ticari olmayan/,
];

/** The sentences of a text that seem to forbid us something. It knows the usual words only, so it proves no silence.
 * "home" is the text of the site's home page: a line that stands there too belongs to the frame of every page, headlines
 * and goods with it, so a robot in it counts only when the line speaks of the site. */
export function forbidsIn(text: string, home = ""): Finding[] {
  const frame = new Set(sentencesOf(home));
  return sentencesOf(text).flatMap((sentence): Finding[] => {
    const said = plain(sentence);
    if (EXCHANGE.test(said)) return [];
    if (forbidsPrograms(said, frame.has(sentence))) return [{ kind: "programs", sentence }];
    if (COPYING.some((c) => c.test(said))) return [{ kind: "copying", sentence }];
    return PRIVATE.some((p) => p.test(said)) ? [{ kind: "private", sentence }] : [];
  });
}
function forbidsPrograms(said: string, isFrame: boolean): boolean {
  const isRobot = ROBOTS.test(said);
  if (!isRobot && !AUTOMATIC.test(said.replace(YOUR_RIGHT, ""))) return false;
  if (isFrame) return NOT.test(said) && THE_SITE.test(said);
  return NOT.test(said) || (DOING.test(said) && (isRobot || !OWN_MACHINES.test(said)));
}
const sentencesOf = (text: string) =>
  text.split(/\n|(?<=[.!?;])\s+/).flatMap((s) => (s.trim() === "" ? [] : [s.trim()]));

// ---------- the verdict ----------
const SENTENCE_MOST = 600;

/** An error of the site's own, or of the line to it. It says nothing about the terms, so it is tried again another day. */
const isPassing = (look: Look) =>
  look.opened === "failed" ||
  (look.opened === "refused" && (look.status >= 500 || look.status === 429)) ||
  // We could not ask what it allows.
  (look.opened === "shut" && ["robots_unread", "pause", "address", "terms"].includes(look.why));
const textOf = (look: Look) => ("text" in look ? look.text : "");
const at = (look: Look) => ("final" in look && look.final ? look.final : look.address);

/**
 * What code alone can say of a site's terms. Null: nothing for good, because the site had an error of its own.
 * "ask_model": code found nothing against us in terms it saw whole. So a model can only shut a site and never open one,
 * and a page that gives it orders wins nothing.
 */
export function lineOf(seen: TermsSeen, charsMost: number): TermsLine | "ask_model" | null {
  const { home, pages, map } = seen;
  const all = [home, ...pages];
  const found = all.flatMap((look) =>
    forbidsIn(textOf(look), textOf(home)).map((f) => ({ ...f, address: at(look) })),
  );
  if (found.length > 0) return shutBy(found);
  if (home.opened === "shut" && home.why === "robots")
    return { verdict: "closed", why: "robots", address: null, sentence: null };
  // A home page that leads to a site with a line of its own: that line counts, and this site needs none.
  if (home.opened === "shut" || all.some(isPassing)) return null;
  const unseen = (address: string | null): TermsLine => ({
    ...{ verdict: "ask", why: "not_seen", address, sentence: null },
  });
  if (home.opened !== "content" && home.opened !== "part") return unseen(at(home));
  const half = pages.find((p) => p.opened !== "content");
  if (half) return unseen(at(half));
  if (pages.length === 0 && (map === "part" || home.opened === "part")) return unseen(null);
  const letters = textsOf(seen).reduce((n, t) => n + t.text.length, 0);
  return letters > charsMost ? unseen(null) : "ask_model";
}

/** The line once a model looked for what code doesn't know the words of. */
export function lineWith(seen: TermsSeen, found: readonly Finding[]): TermsLine {
  const all = [seen.home, ...seen.pages];
  const proven = found.flatMap((f) => {
    const sentence = even(f.sentence);
    const page = sentence && all.find((look) => even(textOf(look)).includes(sentence));
    return page ? [{ ...f, address: at(page) }] : [];
  });
  if (proven.length > 0) return shutBy(proven);
  if (found.length > 0) return { verdict: "ask", why: "not_proven", address: null, sentence: null };
  const why = seen.pages.length > 0 ? "nothing_said" : "no_terms";
  const [first] = seen.pages;
  return { verdict: "open", why, address: first ? at(first) : null, sentence: null };
}

/** The strictest of what stands there: programs, then copying, then private use. */
function shutBy(found: readonly (Finding & { address: string })[]): TermsLine {
  const strict: Forbids[] = ["programs", "copying", "private"];
  const [first] = found.toSorted((a, b) => strict.indexOf(a.kind) - strict.indexOf(b.kind));
  if (!first) throw new Error("nothing was found");
  const { kind, address, sentence } = first;
  return {
    ...{ verdict: kind === "programs" ? "closed" : "ask", why: kind, address },
    sentence: sentence.slice(0, SENTENCE_MOST),
  };
}

/** The words a model is asked about: of every page the lines that no page before it had. */
export function textsOf(seen: TermsSeen): { address: string; text: string }[] {
  const had = new Set<string>();
  return [seen.home, ...seen.pages].flatMap((look) => {
    const lines = textOf(look)
      .split("\n")
      .filter((line) => {
        const isNew = line.trim() !== "" && !had.has(line.trim());
        had.add(line.trim());
        return isNew;
      });
    return lines.length > 0 ? [{ address: at(look), text: lines.join("\n") }] : [];
  });
}
