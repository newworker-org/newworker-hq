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
  /kullani(m|ci) ?(kosul|sart|sozlesme)|yasal ?(uyari|bildirim|not)|hukuki ?(uyari|bildirim)|telif|terms ?(of|and|&) ?(use|service|conditions)|terms ?conditions|user ?agg?reement|legal ?(notice|information)|copyright|(gizlilik|privacy|cerez\w*|cookies?) (ve|and|&) (yasal|legal|kosul|sart|kullanim|terms)|\b(yasal|legal|kosullar\w*|sartlar\w*|terms) (ve|and|&) (gizlilik|privacy|cerez|cookie)/,
  /uye(lik)? ?sozlesme|sozlesme(ler)? ve form|hukum ve (kosul|sart)|^(site )?(sozlesmeler|sozlesme|kosullar|sartlar|yasal|legal|terms|hukuki)$|site ?kosul/,
  /satis ?(sozlesme|sart|kosul)|\b(yasal|legal|hukuki)\b|^kunye( bilgi\w*)?$|kunye(si)?$|^imprint$/,
];
/** Some sites have what they forbid there and nowhere else, so it is always read too. */
const PRIVACY = /gizlilik|privacy/;
/** What the law on personal data has every site say. A site without a page on privacy has this one. */
const NOTICE = /kvkk|aydinlatma|kisisel veri/;
/** Pages that are never a site's terms, whatever else their name says. */
const OTHER =
  /gizlilik|kvkk|aydinlatma|cerez|cookie|privacy|iade|teslimat|kargo|kampanya|garanti|odeme|cekilis/;
/** A longer name is a headline. In letters: enough for these words, also written as %C4%B1. */
const WORDS_MOST = 6;
const NAME_MOST = 300;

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
    read(part.slice(0, NAME_MOST))
      .replace(/\.\w{2,5}$/, "")
      .replace(/[-_]+(pg|id|p|c)?\d*$/i, "")
      .replace(/[-_.]+/g, " "),
  );
}

/** A picture, a file, or a piece of news with its day in the address. */
const NO_PAGE = /\.(jpe?g|png|webp|gif|svg|avif|ico|mp4|zip)$|\/20\d\d\/[01]?\d\//i;

/** How much a link speaks of the site's terms: 1 the most, 3 the least, 0 not at all. 4 is the page on privacy, and 5
 * what stands in for it. */
export function termsRank(words: string, url: URL): TermsLink["rank"] | 0 {
  if (NO_PAGE.test(url.pathname)) return 0;
  const names = [words, ...namesIn(url)]
    .map((name) => plain(name).replace(/\s+/g, " ").trim())
    .filter((name) => name !== "" && name.split(" ").length <= WORDS_MOST);
  const ranks = names.flatMap((name) => {
    const at = RANKS.findIndex((rank) => rank.test(name));
    return at < 0 || (at > 0 && OTHER.test(name)) ? [] : [at + 1];
  });
  if (ranks.length > 0) return Math.min(...ranks) as 1 | 2 | 3;
  if (names.some((name) => PRIVACY.test(name))) return 4;
  return names.some((name) => NOTICE.test(name)) ? 5 : 0;
}

/** An address that speaks of terms, and how plainly (termsRank). */
export type TermsLink = { address: string; rank: 1 | 2 | 3 | 4 | 5 };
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
    // One by one: a page may hold more of them side by side than one call can take.
    if ("childNodes" in node) for (const n of node.childNodes.toReversed()) stack.push(n);
  }
  return plainest(found.values());
}
const plainest = (all: Iterable<TermsLink>) => {
  const sorted = [...all].toSorted((a, b) => a.rank - b.rank);
  const isPrivacy = (l: TermsLink) => l.rank >= 4;
  return [
    ...sorted.filter((l) => !isPrivacy(l)).slice(0, LINKS_MOST),
    ...sorted.filter(isPrivacy).slice(0, 2),
  ];
};
function textIn(from: Tree.ParentNode): string {
  const stack: Tree.Node[] = [from];
  let out = "";
  for (let node = stack.pop(); node; node = stack.pop()) {
    if ("value" in node) out += ` ${node.value}`;
    else if ("childNodes" in node) for (const n of node.childNodes.toReversed()) stack.push(n);
  }
  return out.replace(/\s+/g, " ").trim();
}

// ---------- the site map ----------
/** Maps that hold a site's goods, its news or its pictures. No page of terms stands there. */
const GOODS =
  /product|urun|collection|koleksiyon|kategori|categor|brand|marka|image|gorsel|video|news|haber|blog|post|yazar|author|tag|etiket|galeri|\d{4}-\d\d/;
const PAGES = /page|sayfa|static|statik|content|icerik|kurumsal|policy|politika|sozlesme/;

/** The longest address we read, and how many of them one map may name. */
const ADDRESS_MOST = 2_100;
const ADDRESSES_MOST = 50_000;

export type SiteMap =
  | { kind: "pages"; terms: TermsLink[] }
  /** A map of maps. "first": they name the pages of the site itself. "maybe": nobody can tell what they hold. */
  | { kind: "maps"; first: string[]; maybe: string[] };
/** What a site map says of the site's terms. Null: this is none. */
export function mapIn(text: string): SiteMap | null {
  const kind = /<(?:\w+:)?(urlset|sitemapindex)\b/i.exec(text)?.[1]?.toLowerCase();
  if (kind === undefined) return null;
  const all: string[] = [];
  // Only the beginning is a pattern. One that looks for the end too would start anew at every letter.
  for (const m of text.matchAll(/<(?:\w+:)?loc>/gi)) {
    const from = m.index + m[0].length;
    const rest = text.slice(from, from + ADDRESS_MOST).trimStart();
    const packed = rest.startsWith("<![CDATA[");
    const [said = "", end] = (packed ? rest.slice(9) : rest).split(packed ? "]]>" : "<", 2);
    const address = said.trim().replaceAll("&amp;", "&");
    if (end === undefined || !/^https?:\/\//i.test(address) || !URL.canParse(address)) continue;
    // More than a map may name (sitemaps.org). What stands after them we wouldn't see.
    if (all.push(address) > ADDRESSES_MOST) return null;
  }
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
  const [first, maybe]: [string[], string[]] = [[], []];
  for (const address of known) {
    if (PAGES.test(name(address))) first.push(address);
    else if (!GOODS.test(name(address))) maybe.push(address);
  }
  return { first, maybe };
}

// ---------- sentences that forbid ----------
export type Finding = { kind: Forbids; sentence: string };

const ROBOTS =
  /\b(robot(?! ?degil)|spider|crawl(er|ing)|orumcek|scrap(er|ing)|bot(lar|s)?\b|veri madenciligi|data mining)/;
const AUTOMATIC =
  /\b(otomatik (arac|program|yazilim|sistem|yontem|yol)|automat(ed|ic) (means|tool|device|system|process))/;
/** Taking a site's data together, whoever does it. */
const COLLECTING = /(?<!kisisel )veriler\w* (toplan|derlen|cekil)\w* .{0,60}(kotuye kullan|yasak)/;
/** What the law on personal data has every shop say of its own machines. */
const OWN_MACHINES = /kisisel veri|islenen veri|personal data/;
/** Every shop of two large makers of shops says it: nobody may overload its machines. */
const OVERLOADING = /otomatik program\w* yukle\w* zorla\w*/g;
const YOUR_RIGHT =
  /otomatik sistem\w*( ile| \w+iyla)? analiz|\b(solely|exclusively) (through|by|via) automat(ed|ic) (means|systems)/g;
const NOT =
  /m[ae]z(lar|siniz)?\b|yasak|izinsiz|kacin|aykiri|ihlal|\b(not|no|never|without|prohibit\w*|forbid\w*)\b/;
/** A line of a list of what is forbidden: the word "forbidden" stands above it. */
const DOING = /m[ae]([ky]|si|s?in[ae]?)?\b|kullan|\bus(e|ing)\b|ing\b/;
const THE_SITE = /\bsite|icerik|sayfa|erisi|veri|taran|content|page|access/;

const COPY =
  "(kopya|cogalt|alinti|iktibas|yayinla|yayimla|dagit|kullan(il|ama)|copy|copie|reproduc|quot|republish|distribut|used?\\b)";
const NO_LEAVE =
  "(izinsiz|izi?n\\w* ?(olmadan|olmaksizin|olmadikca|alinmadan|alinmaksizin|alinmadikca|verilmeden|verilmedikce)|without (?!your)[\\w ,'’]{0,60}(permission|consent|authori[sz]ation))";
const WITH_LEAVE =
  "(ancak|yalniz\\w*|sadece) .{0,80}(izi?n\\w* (alinarak|alinmak|alindi\\w*|ile|dahilinde)|izniyle)";
const COPYING = [
  new RegExp(`${NO_LEAVE}.*${COPY}|${COPY}.*${NO_LEAVE}|${WITH_LEAVE}.*${COPY}`),
  /((kopyala|alintila|yayinla|yayimla)(na|ya)|(cogalt|alinti yap)(il)?a|iktibas ed(il)?e)m[ae]z/,
  /\b(icerik|icerig|yazi(?!li)|metin|metn|bilgi|haber|gorsel|resim|sayfa).*izinsiz (kullanim|kullanma)\w* .{0,40}(yasak|ihlal|suc|m[ae]z)/,
  /(kopyalan|cogaltil|alintilan|yayinlan|yayimlan)\w*.{0,120}izin veril(me|mez)/,
  /(may|must|can) ?not (be )?(copy|copied|reproduce|republish|quote)/,
];
/** What it says of the data of its members, or of whom it answers to, speaks of no copying unless it says so itself. */
const NOT_COPYING =
  /(diger|baska) kullanici\w* .{0,30}bilgi|sorumluluk kabul etme|sorumlu (tutulam|degil)/;
/** What a page on privacy says of its visitors: their data, and not the site's words or pictures. */
const YOUR_DATA = new RegExp(
  [
    "(kisisel|kullanici|uye|musteri|ziyaretci)\\w* (tarafindan \\w+ )?(veri|bilgi)|(veri|bilgi)(ler)?iniz",
    // The leave is the member's to give, not the site's.
    "(kullanici|uye|musteri|ziyaretci)(n?in|ler\\w*) (onay|izn|haber|riza|talimat)",
    "\\b(your|personal|user|customer) (data|information)",
  ].join("|"),
);
const ITS_CONTENT =
  /icerik|yazi(?!li)|metin|gorsel|resim|fotograf|content|\btexts?\b|image|picture/;
/** The exchange's own words on its index. Every page of finance news has to carry them, and they bind nothing else. */
const EXCHANGE = /^["“]?bist (isim|ismi)\b/;
const PRIVATE = [
  /(kisisel|sahsi|ozel|bireysel) (ve ticari olmayan )?(kullanim|amac)|non ?-?commercial|personal use/,
  /ticari (olmayan )?amac.{0,120}((kullan|isle|sat|devred|aktar)\w*m[ae]z|yasak)|(yalniz|sadece).{0,120}ticari olmayan/,
];

/** The sentences of a text that seem to forbid us something. It knows the usual words only, so it proves no silence.
 * "home" is the text of the site's home page: a line that stands there too belongs to the frame of every page, headlines
 * and goods with it, so a robot in it counts only when the line speaks of the site. "isPrivacy": the text tells what the
 * site does with the data of its visitors, with programs of its own. */
export function forbidsIn(text: string, home = "", isPrivacy = false): Finding[] {
  const frame = new Set(sentencesOf(home));
  return sentencesOf(text).flatMap((sentence): Finding[] => {
    const said = plain(sentence);
    if (EXCHANGE.test(said)) return [];
    const isYourData = isPrivacy && YOUR_DATA.test(said) && !ITS_CONTENT.test(said);
    if (isYourData && !(ROBOTS.test(said) && NOT.test(said))) return [];
    if (COLLECTING.test(said) || forbidsPrograms(said, frame.has(sentence) || isPrivacy))
      return [{ kind: "programs", sentence }];
    const speaksOfCopying = NOT_COPYING.test(said) ? COPYING.slice(1) : COPYING;
    if (speaksOfCopying.some((c) => c.test(said))) return [{ kind: "copying", sentence }];
    return PRIVATE.some((p) => p.test(said)) ? [{ kind: "private", sentence }] : [];
  });
}
function forbidsPrograms(said: string, isFrame: boolean): boolean {
  const isRobot = ROBOTS.test(said);
  if (!isRobot && !AUTOMATIC.test(said.replace(YOUR_RIGHT, "").replace(OVERLOADING, "")))
    return false;
  if (isFrame) return NOT.test(said) && (THE_SITE.test(said) || new RegExp(NO_LEAVE).test(said));
  return NOT.test(said) || (DOING.test(said) && (isRobot || !OWN_MACHINES.test(said)));
}
/** A longer sentence is read in pieces. Each begins a little before the last one ended, so nothing is cut in two. */
const PIECE = 1_500;
const OVERLAP = 400;
const sentencesOf = (text: string) =>
  text.split(/\n|(?<=[.!?;])\s+/).flatMap((all) => {
    const s = all.trim();
    const pieces: string[] = s === "" ? [] : [s.slice(0, PIECE)];
    for (let end = PIECE; end < s.length; end += PIECE - OVERLAP)
      pieces.push(s.slice(end - OVERLAP, end - OVERLAP + PIECE).trim());
    return pieces;
  });

// ---------- the verdict ----------
const SENTENCE_MOST = 600;
/** A home page with fewer letters proves nothing by naming no terms: it is closed for work, or a door to something else. */
const HOME_LEAST = 600;

/** An error of the site's own, or of the line to it. It says nothing about the terms, so it is tried again another day. */
const isPassing = (look: Look) =>
  look.opened === "failed" ||
  (look.opened === "refused" && (look.status >= 500 || look.status === 429)) ||
  // We could not ask what it allows.
  (look.opened === "shut" && ["robots_unread", "pause", "address", "terms"].includes(look.why));
/** Its link leads to nothing. */
const isGone = (look: Look) =>
  look.opened === "refused" && (look.status === 404 || look.status === 410);
const allOf = ({ home, pages, privacy }: TermsSeen) => [
  home,
  ...pages,
  ...(privacy ? [privacy] : []),
];
const textOf = (look: Look) => ("text" in look ? look.text : "");
const at = (look: Look) => ("final" in look && look.final ? look.final : look.address);

/**
 * What code alone can say of a site's terms. Null: nothing for good, because the site had an error of its own.
 * "ask_model": code found nothing against us in terms it saw whole. So a model can only shut a site and never open one,
 * and a page that gives it orders wins nothing.
 */
export function lineOf(seen: TermsSeen, charsMost: number): TermsLine | "ask_model" | null {
  const { home, pages, map, privacy } = seen;
  const all = allOf(seen);
  const found = all.flatMap((look) =>
    forbidsIn(textOf(look), textOf(home), look === privacy).map((f) => ({
      ...{ ...f, address: at(look) },
    })),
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
  const read = pages.filter((p) => !isGone(p));
  const half = (read.length > 0 ? read : pages).find((p) => p.opened !== "content");
  if (half) return unseen(at(half));
  if (privacy && !isGone(privacy) && privacy.opened !== "content") return unseen(at(privacy));
  const saysLittle = home.opened === "part" || textOf(home).length < HOME_LEAST;
  if (pages.length === 0 && (map === "part" || saysLittle)) return unseen(null);
  const letters = textsOf(seen).reduce((n, t) => n + t.text.length, 0);
  return letters > charsMost ? unseen(null) : "ask_model";
}

/** The line once a model looked for what code doesn't know the words of. */
export function lineWith(seen: TermsSeen, said: readonly Finding[]): TermsLine {
  const found = said.filter((f) => !EXCHANGE.test(plain(f.sentence)));
  // Once for each page, however many sentences a model names.
  const all = allOf(seen).map((look) => ({ look, text: even(textOf(look)) }));
  const proven = found.flatMap((f) => {
    const sentence = even(f.sentence);
    const page = sentence && all.find((p) => p.text.includes(sentence));
    return page ? [{ ...f, address: at(page.look) }] : [];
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
  return allOf(seen).flatMap((look) => {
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
