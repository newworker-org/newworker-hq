// The list reader (task R1.1, backlog P1-13; contract list 3 line 7, migration 0050). Pure: no database, no
// network, no model.
//
// When a company's site has a countable public list (offices, branches, projects, stores), each row is read by code
// and becomes a "listed" thing: its source is the list's page, it has no quote, and it is counted apart from checked
// facts. A list of people (agents, staff) is never read row by row (data.md rule 6).
//
// The walk is worked out again from every page read so far, so a take that is cut off loses nothing:
//   1. the site's first page names the list pages (a link whose words or path say "ofisler", "şubeler" ...);
//   2. a list page gives its rows, the number of rows it says it has ("214 ofis"), its page links and its filters;
//   3. its page links are read; a later page whose rows were all seen before is a repeat, and its links are not
//      followed;
//   4. when pages repeat, or the pages end before the rows claimed, the list's filters are walked (a <select> of a
//      get form, or links to the same path with another query), each with its own page links.
// The walk ends when the rows read reach the rows claimed, when nothing is left to read, or at the page limit.
//
// Web pages are hostile input. The parser is linear in the page's length, never recursive, and stops at a depth and an
// element count; every walk of the tree uses its own stack. Web text is data, never instructions: it is only cut,
// folded and compared here.

import { keptKey } from "../search/address.js";
import { fold } from "./fold.js";

// ---------- the page as text ----------

const CHARSET = /<meta[^>]{0,500}charset\s*=\s*["']?\s*([A-Za-z0-9_-]{1,40})/i;

/** A kept page's bytes as text: the charset its first bytes name (as a browser reads it), else UTF-8. */
export function decodePage(bytes: Uint8Array): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const named = CHARSET.exec(head)?.[1]?.toLowerCase();
  if (named && !/^utf-?(16|32)/.test(named)) {
    try {
      return new TextDecoder(named).decode(bytes);
    } catch {
      // an unknown name: read as UTF-8
    }
  }
  return new TextDecoder("utf-8").decode(bytes);
}

/** A path's words, its %-escapes read when they can be (an escape that is not UTF-8 stays as written). */
export function pathWords(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

// ---------- a lenient HTML tree ----------

export type El = { tag: string; attrs: Record<string, string>; kids: Node[] };
type Node = El | string;

const VOID = new Set(
  "area base br col embed hr img input link meta source track wbr".split(" ").map((t) => t),
);
const RAW = new Set(["script", "style", "textarea", "template", "noscript", "svg", "iframe"]);
/** An open tag of these is closed by a new one of the same family at its level (li closes li, td closes td ...). */
const CLOSED_BY: Record<string, readonly string[]> = {
  li: ["li"],
  p: ["p", "div", "ul", "ol", "table", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article"],
  tr: ["tr"],
  td: ["td", "th", "tr"],
  th: ["td", "th", "tr"],
  option: ["option"],
  dt: ["dt", "dd"],
  dd: ["dt", "dd"],
};
/** Deeper than this, a tag is kept as a leaf: its words go to the element above. */
export const MAX_DEPTH = 256;
/** After this many elements the rest of the page is not read. */
export const MAX_ELEMENTS = 100_000;

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  middot: "·",
  rsaquo: "›",
  raquo: "»",
  laquo: "«",
  lsaquo: "‹",
  hellip: "…",
};

export function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, code: string) => {
    if (code[0] === "#") {
      const n =
        code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    return NAMED[code.toLowerCase()] ?? all;
  });
}

const ATTR = /([^\s=/>"']{1,100})(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
const TAG_NAME = /^([a-zA-Z][\w:-]{0,40})/;

function attrsOf(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(ATTR)) {
    const name = (m[1] ?? "").toLowerCase();
    if (name === "" || name in out) continue;
    out[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

/**
 * The page as a tree. Never throws and never goes back over the page: each tag is found with one forward search for
 * its ">", so a page of any shape costs time in proportion to its length.
 */
export function parseHtml(html: string): El {
  const root: El = { tag: "#root", attrs: {}, kids: [] };
  const stack: El[] = [root];
  const open = new Map<string, number>(); // how many of each tag are on the stack
  const top = () => stack[stack.length - 1] ?? root;
  const push = (el: El) => {
    stack.push(el);
    open.set(el.tag, (open.get(el.tag) ?? 0) + 1);
  };
  const pop = () => {
    const el = stack.pop();
    if (el) open.set(el.tag, (open.get(el.tag) ?? 1) - 1);
  };
  let count = 0;
  let at = 0;
  const n = html.length;
  while (at < n && count < MAX_ELEMENTS) {
    const lt = html.indexOf("<", at);
    if (lt === -1) {
      top().kids.push(decodeEntities(html.slice(at)));
      break;
    }
    if (lt > at) top().kids.push(decodeEntities(html.slice(at, lt)));
    const next = html[lt + 1] ?? "";
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      at = end === -1 ? n : end + 3;
      continue;
    }
    const gt = html.indexOf(">", lt + 1);
    if (gt === -1) {
      // No ">" is left anywhere: the rest is words.
      top().kids.push(decodeEntities(html.slice(lt)));
      break;
    }
    at = gt + 1;
    if (next === "!" || next === "?") continue; // a doctype, an instruction
    if (next === "/") {
      const name = TAG_NAME.exec(html.slice(lt + 2, Math.min(gt, lt + 50)).trim())?.[1];
      const close = name?.toLowerCase();
      if (close === undefined || (open.get(close) ?? 0) === 0) continue;
      while (stack.length > 1) {
        const t = top();
        pop();
        if (t.tag === close) break;
      }
      continue;
    }
    const name = TAG_NAME.exec(html.slice(lt + 1, Math.min(gt, lt + 50)))?.[1];
    if (name === undefined) {
      top().kids.push(decodeEntities(html.slice(lt, gt + 1)));
      continue;
    }
    const tag = name.toLowerCase();
    const raw = html.slice(lt + 1 + name.length, gt);
    const el: El = { tag, attrs: attrsOf(raw), kids: [] };
    count += 1;
    if (RAW.has(tag)) {
      // Its words are never read: skip to its end tag, one forward search.
      const end = new RegExp(`</${tag}\\s*>`, "ig");
      end.lastIndex = at;
      const e = end.exec(html);
      at = e ? end.lastIndex : n;
      top().kids.push(el);
      continue;
    }
    for (;;) {
      const t = top();
      if (t !== root && (CLOSED_BY[t.tag] ?? []).includes(tag)) pop();
      else break;
    }
    top().kids.push(el);
    if (!VOID.has(tag) && !/\/\s*$/.test(raw) && stack.length <= MAX_DEPTH) push(el);
  }
  return root;
}

const isEl = (n: Node): n is El => typeof n !== "string";

/** Every element under `el`, in page order, without the parts never read (scripts and the like). */
export function* elements(el: El): Generator<El> {
  const todo: Node[] = [...el.kids].reverse();
  while (todo.length > 0) {
    const k = todo.pop() as Node;
    if (!isEl(k) || RAW.has(k.tag)) continue;
    yield k;
    for (let i = k.kids.length - 1; i >= 0; i -= 1) todo.push(k.kids[i] as Node);
  }
}

const BLOCK = /^(p|div|li|tr|td|th|h[1-6]|br)$/;

/**
 * The words of an element, spaces made one. `skip` leaves an element and all under it out. With `most`, the walk stops
 * after that many characters or elements: enough for a row, and a row nested in rows never costs its whole subtree.
 */
function wordsOf(
  el: El,
  skip: (e: El) => boolean = () => false,
  most: { chars: number; nodes: number } = { chars: Infinity, nodes: Infinity },
): string {
  const parts: string[] = [];
  const todo: (Node | " ")[] = [...el.kids].reverse();
  let chars = 0;
  let nodes = 0;
  while (todo.length > 0 && chars < most.chars && nodes < most.nodes) {
    const k = todo.pop() as Node | " ";
    if (typeof k === "string") {
      parts.push(k);
      chars += k.length;
      continue;
    }
    nodes += 1;
    if (RAW.has(k.tag) || skip(k)) continue;
    if (BLOCK.test(k.tag)) todo.push(" ");
    for (let i = k.kids.length - 1; i >= 0; i -= 1) todo.push(k.kids[i] as Node);
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/** The words of an element, spaces made one. */
export function textOf(el: El): string {
  return wordsOf(el);
}

// ---------- what a list page holds ----------

export type ListRow = {
  /** The row's name: its heading, its first bold words or link words, or its first words. */
  name: string;
  /** All its words, cut. */
  text: string;
  /** The address it links to, in its compared form, or null. */
  link: string | null;
  /** The key it is told apart by: its folded name, as the database keeps one listed thing per name and page. */
  key: string;
};

/** The longest a row's name and words are kept, in characters. */
export const NAME_CHARS = 200;
export const ROW_CHARS = 400;
/** How far a row's words and parts are walked: a row is short, so a hostile page's deep rows cost little. */
const ROW_WALK = { chars: 4 * ROW_CHARS, nodes: 2000 };
const rowText = (el: El) => wordsOf(el, undefined, ROW_WALK);
/** The first `n` elements under an element. */
function* firstElements(el: El, n: number): Generator<El> {
  let seen = 0;
  for (const e of elements(el)) {
    if (seen >= n) return;
    seen += 1;
    yield e;
  }
}
/** A group of fewer like elements is not a list. */
export const MIN_ROWS = 3;

/** Parts of a page that never hold the list. */
const NEVER_LIST = new Set(["nav", "header", "footer", "select", "form", "head", "aside", "menu"]);
const NEVER_ROLES = new Set(["navigation", "banner", "contentinfo", "menu", "menubar"]);
/** Words of a link or a button, never a row's name. */
const GENERIC =
  /^(detay|detaylar|detaylı bilgi|incele|devamı|devamını oku|daha fazla|tümü|tıklayın|git|görüntüle|more|details|read more|view|see more)$/iu;

const cut = (text: string, n: number) => {
  const chars = Array.from(text);
  return chars.length <= n
    ? text
    : `${chars
        .slice(0, n - 1)
        .join("")
        .trimEnd()}…`;
};

const signature = (el: El) =>
  `${el.tag}.${(el.attrs.class ?? "")
    .split(/\s+/)
    .filter((c) => c !== "" && !/^(active|selected|current|first|last|odd|even)$/i.test(c))
    .sort()
    .join(".")}`;

/** An address on a page, in its compared form, or null when it is not one (a script, a mail address ...). */
export function resolve(href: string | undefined, base: string): string | null {
  if (href === undefined) return null;
  const h = href.trim();
  if (h === "" || h.startsWith("#") || /^(javascript|mailto|tel|data):/i.test(h)) return null;
  try {
    return keptKey(new URL(h, base).toString());
  } catch {
    return null;
  }
}

const hostOfKey = (key: string) => new URL(key).hostname.replace(/^www\./, "");

function rowOf(el: El, base: string): ListRow | null {
  const text = rowText(el);
  // A row of a page bar ("1", "2", "»") or an empty box is not a row.
  if (Array.from(text).length < 3 || /^[\d\s.,›»«‹<>|-]*$/.test(text)) return null;
  const named = (t: string) => Array.from(t).length >= 2 && !GENERIC.test(t);
  let name = "";
  let link: string | null = null;
  for (const e of firstElements(el, ROW_WALK.nodes)) {
    if (name === "" && /^h[1-6]$/.test(e.tag) && named(rowText(e))) name = rowText(e);
    if (link === null && e.tag === "a") link = resolve(e.attrs.href, base);
  }
  if (name === "") {
    for (const e of firstElements(el, ROW_WALK.nodes)) {
      if (e.tag === "strong" || e.tag === "b" || e.tag === "a") {
        const t = rowText(e);
        if (named(t)) {
          name = t;
          break;
        }
      }
    }
  }
  if (name === "") {
    for (const k of el.kids) {
      const t = typeof k === "string" ? k.replace(/\s+/g, " ").trim() : rowText(k);
      if (named(t)) {
        name = t;
        break;
      }
    }
  }
  if (name === "") return null;
  name = cut(name, NAME_CHARS);
  return { name, text: cut(text, ROW_CHARS), link, key: fold(name) };
}

/** Whether an element sits in a part that never holds the list. */
function hidden(el: El): boolean {
  return (
    NEVER_LIST.has(el.tag) ||
    NEVER_ROLES.has((el.attrs.role ?? "").toLowerCase()) ||
    /display\s*:\s*none|visibility\s*:\s*hidden/i.test(el.attrs.style ?? "") ||
    "hidden" in el.attrs
  );
}

/**
 * The page's list: the largest group of like elements under one parent (same tag, same classes), each with words,
 * outside the menu, the header, the footer and the forms. Rows only of a table's head are left out. Empty: no list.
 */
export function rowsOf(page: El, base: string): ListRow[] {
  let best: ListRow[] = [];
  let bestChars = 0;
  const todo: El[] = [page];
  while (todo.length > 0) {
    const el = todo.pop() as El;
    if (hidden(el)) continue;
    const groups = new Map<string, El[]>();
    for (const k of el.kids) {
      if (!isEl(k) || RAW.has(k.tag) || hidden(k)) continue;
      todo.push(k);
      const s = signature(k);
      const list = groups.get(s);
      if (list) list.push(k);
      else groups.set(s, [k]);
    }
    for (const group of groups.values()) {
      if (group.length < MIN_ROWS || group.length < best.length) continue;
      const rows = group
        .filter((g) => !(g.tag === "tr" && g.kids.filter(isEl).every((c) => c.tag === "th")))
        .map((g) => rowOf(g, base))
        .filter((r): r is ListRow => r !== null);
      if (rows.length < MIN_ROWS) continue;
      const chars = rows.reduce((n, r) => n + r.text.length, 0);
      if (rows.length > best.length || (rows.length === best.length && chars > bestChars)) {
        best = rows;
        bestChars = chars;
      }
    }
  }
  return best;
}

/** Words that name the things a list counts. People are never among them. */
const COUNTED =
  "sonuç|sonuc|kayıt|kayit|ofis|şube|sube|proje|bayi|bayii|mağaza|magaza|lokasyon|nokta|showroom|tesis|fabrika|depo|otel|restoran|ilan|results?|offices?|branch(?:es)?|projects?|stores?|locations?|dealers?";
const NUMBER = "(\\d{1,3}(?:[.,]\\d{3})+|\\d{1,6})";
const CLAIM = new RegExp(
  `(?:^|[^\\p{L}\\d])(?:toplam\\s+)?${NUMBER}\\s*(?:adet\\s+)?(?:${COUNTED})(?![\\p{L}])`,
  "iu",
);
/** "Toplam 214" alone, never "Toplam 35.000 m²" or "toplam 3 yıl". */
const CLAIM_TOTAL = new RegExp(
  `(?:^|[^\\p{L}\\d])(?:toplam|total)\\s*:?\\s*${NUMBER}(?![\\d.,])(?!\\s*(?:m²|m2|km|metre|tl|₺|\\$|€|%|yıl|yil|ay\\b|gün|gun|kişi|kisi|çalışan|calisan|danışman|danisman))`,
  "iu",
);

/** The page's words outside the menu, the header, the footer and the hidden parts. */
function bodyText(page: El): string {
  return wordsOf(page, (e) => hidden(e) || e.tag === "title");
}

const numberOf = (raw: string) => Number(raw.replace(/[.,]/g, ""));

/** The number of rows the page says its list has ("214 ofis", "Toplam 214"), or null when it says none. */
export function claimedOf(page: El): number | null {
  const text = bodyText(page);
  const m = CLAIM.exec(text) ?? CLAIM_TOTAL.exec(text);
  if (!m?.[1]) return null;
  const n = numberOf(m[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

const PAGE_PARAMS = new Set([
  "page",
  "sayfa",
  "p",
  "pg",
  "paged",
  "pagenumber",
  "pageindex",
  "start",
  "offset",
  "s",
]);
const PAGE_PATH = /\/(?:page|sayfa)\/(\d+)$/i;
const NEXT_WORDS = /^(?:\d{1,4}|sonraki|ileri|next|›|»|>|>>|→)$/i;

/** The path of an address without a page part ("/ofisler/sayfa/3" is "/ofisler"). */
const listPath = (key: string) =>
  new URL(key).pathname.replace(PAGE_PATH, "").replace(/\/+$/, "") || "/";

/** The query of an address without its page parameters, as text. */
function queryWithoutPage(url: URL): string {
  const p = new URLSearchParams(url.search);
  for (const k of [...p.keys()]) if (PAGE_PARAMS.has(k.toLowerCase())) p.delete(k);
  p.sort();
  return p.toString();
}

/** The page number an address names (by a page parameter or a "/sayfa/N" path), or null. */
function pageNumber(key: string): number | null {
  const url = new URL(key);
  for (const [k, v] of url.searchParams) {
    if (PAGE_PARAMS.has(k.toLowerCase()) && /^\d{1,6}$/.test(v)) return Number(v);
  }
  const m = PAGE_PATH.exec(url.pathname);
  return m?.[1] ? Number(m[1]) : null;
}

/** The page links of a list page: the same list (path and filters), another page of it. */
export function pageLinksOf(page: El, base: string): string[] {
  const here = new URL(base);
  const out = new Set<string>();
  for (const e of elements(page)) {
    if (e.tag !== "a") continue;
    const to = resolve(e.attrs.href, base);
    if (to === null || to === keptKey(base)) continue;
    const there = new URL(to);
    if (hostOfKey(to) !== hostOfKey(base) || listPath(to) !== listPath(base)) continue;
    if (queryWithoutPage(there) !== queryWithoutPage(here)) continue;
    const byParam = [...there.searchParams.keys()].some((k) => PAGE_PARAMS.has(k.toLowerCase()));
    const byPath = PAGE_PATH.test(there.pathname);
    if (byParam || byPath || NEXT_WORDS.test(textOf(e))) out.add(to);
  }
  return [...out];
}

/**
 * The list's filters: each choice of a <select> in a get form (or in no form), and links to the same path with a
 * query that is not a page. One choice at a time, never a mix.
 */
export function filterLinksOf(page: El, base: string): string[] {
  const out = new Set<string>();
  const todo: { el: El; form: El | null }[] = [{ el: page, form: null }];
  while (todo.length > 0) {
    const { el, form } = todo.pop() as { el: El; form: El | null };
    const below: { el: El; form: El | null }[] = [];
    for (const k of el.kids) {
      if (!isEl(k) || RAW.has(k.tag)) continue;
      const f = k.tag === "form" ? k : form;
      if (k.tag === "select" && k.attrs.name) {
        const method = (f?.attrs.method ?? "get").toLowerCase();
        if (method !== "get") continue;
        const action = resolve(f?.attrs.action ?? base, base) ?? keptKey(base);
        if (action === null || hostOfKey(action) !== hostOfKey(base)) continue;
        for (const o of elements(k)) {
          if (o.tag !== "option") continue;
          const value = (o.attrs.value ?? textOf(o)).trim();
          if (value === "" || /^(0|-1|all|tümü|tumu|hepsi|seçiniz|seciniz)$/i.test(value)) continue;
          const url = new URL(action);
          for (const key of [...url.searchParams.keys()])
            if (PAGE_PARAMS.has(key.toLowerCase())) url.searchParams.delete(key);
          url.searchParams.set(k.attrs.name, value);
          const key = keptKey(url.toString());
          if (key !== null) out.add(key);
        }
        continue;
      }
      if (k.tag === "a") {
        const to = resolve(k.attrs.href, base);
        if (to !== null && hostOfKey(to) === hostOfKey(base) && listPath(to) === listPath(base)) {
          const q = queryWithoutPage(new URL(to));
          if (q !== "" && q !== queryWithoutPage(new URL(base))) out.add(to);
        }
      }
      below.push({ el: k, form: f });
    }
    for (let i = below.length - 1; i >= 0; i -= 1)
      todo.push(below[i] as { el: El; form: El | null });
  }
  return [...out];
}

// ---------- finding the lists on the site's first page ----------

/** Words of a link to a list of things. */
const LIST_WORDS =
  /(?<![\p{L}])(ofisler|ofislerimiz|şubeler|şubelerimiz|subeler|subelerimiz|projeler|projelerimiz|bayiler|bayilerimiz|bayi ağı|mağazalar|mağazalarımız|magazalar|magazalarimiz|lokasyonlar|tesisler|tesislerimiz|referanslar|referanslarımız|offices|branches|projects|stores|locations|dealers)(?![\p{L}])/iu;
/** Words of a list of people: never read row by row. Whole words, so "ekipman" or "danışmanlık" are not people. */
export const PEOPLE_WORDS =
  /(?<![\p{L}])(danışman(lar|larımız|ımız)?|danisman(lar|larimiz|imiz)?|emlakçı(lar|larımız)?|emlakci(lar|larimiz)?|personel(imiz)?|çalışan(lar|larımız)?|calisan(lar|larimiz)?|kadro(muz)?|ekip|ekibimiz|ekibi|yönetim kurulu|yonetim kurulu|avukat(lar|larımız)?|doktor(lar|larımız)?|hekim(ler|lerimiz)?|kişi(ler)?|kisi(ler)?|agents?|people|staff|team|consultants?)(?![\p{L}])/iu;

/** The list pages a site's first page links to, best first: same site, words or path of a list, never of people. */
export function listPagesOf(page: El, base: string, most: number): string[] {
  const scored = new Map<string, number>();
  for (const e of elements(page)) {
    if (e.tag !== "a") continue;
    const to = resolve(e.attrs.href, base);
    if (to === null || to === keptKey(base) || hostOfKey(to) !== hostOfKey(base)) continue;
    const words = textOf(e);
    const path = pathWords(new URL(to).pathname).replace(/[-_/]+/g, " ");
    if (PEOPLE_WORDS.test(words) || PEOPLE_WORDS.test(path)) continue;
    const score = (LIST_WORDS.test(words) ? 2 : 0) + (LIST_WORDS.test(path) ? 1 : 0);
    if (score > 0) scored.set(to, Math.max(score, scored.get(to) ?? 0));
  }
  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, most)
    .map(([u]) => u);
}

// ---------- the walk ----------

/** A page read: its words as kept, or null when it could not be read. */
export type PageRead = string | null;

export type ListWalk = {
  /** The list's own page. */
  list: string;
  /** Every row read, once each by its name, in the order first seen. */
  rows: ListRow[];
  /** The number of rows the list says it has, or null. */
  claimed: number | null;
  /** The pages of the list that were read. */
  pagesRead: number;
  /** A later page's rows were all seen before: the page links repeat, so the filters were walked. */
  repeats: boolean;
  /** Addresses still to read for this list. Empty: the walk of this list is over. */
  needed: string[];
};

/** The words "rows read of rows claimed" ("200 / 200 satır"; "152 satır" when the list says no number). */
export function rowsLine(read: number, claimed: number | null): string {
  return claimed === null ? `${read} satır` : `${read} / ${claimed} satır`;
}

/**
 * Walks one list from the pages read so far. `pages` holds every page read, by the compared address asked for;
 * `baseOf` gives the address a page was reached at (after redirects), which its links are read against. `room` is how
 * many more pages this list may ask for. A list whose page names people is never read: no rows.
 */
export function walkList(
  list: string,
  pages: ReadonlyMap<string, PageRead>,
  room: number,
  baseOf: (url: string) => string = (u) => u,
): ListWalk {
  const out: ListWalk = { list, rows: [], claimed: null, pagesRead: 0, repeats: false, needed: [] };
  const want = new Set<string>();
  const ask = (url: string) => {
    if (!pages.has(url) && want.size < room) want.add(url);
  };
  const first = pages.get(list);
  if (first === undefined) {
    ask(list);
    out.needed = [...want];
    return out;
  }
  if (first === null) return out;
  const head = parseHtml(first);
  let h1 = "";
  let title = "";
  for (const e of elements(head)) {
    if (h1 === "" && e.tag === "h1") h1 = textOf(e);
    if (title === "" && e.tag === "title") title = textOf(e);
    if (h1 !== "" && title !== "") break;
  }
  if (PEOPLE_WORDS.test(h1) || PEOPLE_WORDS.test(title)) return out;
  out.claimed = claimedOf(head);

  const seen = new Set<string>();
  const take = (rows: ListRow[]): boolean => {
    let fresh = false;
    for (const r of rows) {
      if (seen.has(r.key)) continue;
      seen.add(r.key);
      out.rows.push(r);
      fresh = true;
    }
    return fresh;
  };

  // A chain of pages from a start: the start's rows, then its page links, breadth first. A later page (number 2 or
  // more) with no new row is a repeat: its own links are not followed. "?page=1" is the start again, never a repeat.
  const visited = new Set<string>();
  const chain = (start: string, startPage: El) => {
    const queue: string[] = [];
    let q = 0;
    const add = (from: El, at: string) => {
      for (const u of pageLinksOf(from, baseOf(at))) if (!visited.has(u)) queue.push(u);
    };
    visited.add(start);
    out.pagesRead += 1;
    const fresh = take(rowsOf(startPage, baseOf(start)));
    if (fresh || start === list) add(startPage, start);
    while (q < queue.length) {
      const u = queue[q] as string;
      q += 1;
      if (visited.has(u)) continue;
      visited.add(u);
      const got = pages.get(u);
      if (got === undefined) {
        ask(u);
        continue;
      }
      if (got === null) continue;
      out.pagesRead += 1;
      const p = parseHtml(got);
      if (take(rowsOf(p, baseOf(u)))) add(p, u);
      else if ((pageNumber(u) ?? 2) > 1) out.repeats = true;
    }
  };
  chain(list, head);
  const full = () => out.claimed !== null && out.rows.length >= out.claimed;
  const waiting = want.size > 0;
  // The filters, when the pages repeat or ended short of the rows claimed, and only once the page links are read.
  if (!waiting && !full() && (out.repeats || out.claimed !== null)) {
    for (const f of filterLinksOf(head, baseOf(list))) {
      if (visited.has(f)) continue;
      const got = pages.get(f);
      if (got === undefined) {
        ask(f);
        visited.add(f);
        continue;
      }
      if (got === null) {
        visited.add(f);
        continue;
      }
      chain(f, parseHtml(got));
      if (full()) break;
    }
  }
  out.needed = full() ? [] : [...want];
  return out;
}

// ---------- the round's list step ("Liste") ----------

/** config/research.yaml lists: how far the list step reads. */
export type ListConfig = {
  /** Off: the round reads no list. */
  on: boolean;
  /** Lists read from the site's first page, at most. */
  lists: number;
  /** Pages read for all lists together, the first page included, at most. */
  pages: number;
  /** Waves of reading (each wave queues pages and waits for them), at most. */
  waves: number;
  /** A kept page is read back up to this many bytes. */
  pageBytes: number;
};

/** What the list step reads and writes; the round's tools give it, bound to the round's Brain. */
export type ListStepTools = {
  /** The steps of the round's root, in order (verb, target, state, message). */
  steps: { verb: string; target: string | null; state: string; message: unknown; at: Date }[];
  /** The address asked for, the address reached (after redirects) and the state of these page records. */
  pages(
    ids: string[],
  ): Promise<{ id: string; url: string | null; finalUrl: string | null; state: string }[]>;
  /** A fetched page as kept: undefined while not fetched yet, null when it cannot be read. */
  pageOf(id: string): Promise<PageRead | undefined>;
  /** Queues addresses; their record ids, new or known. */
  queue(urls: string[], passagesOnly: boolean): Promise<string[]>;
  /** Writes a list's rows as listed things; how many were new. */
  keepListed(
    listId: string,
    rows: { name: string; kind: string; sectionCode: string; typeKey: string | null }[],
  ): Promise<number>;
  step(input: {
    verb: string;
    target: string;
    kind: "note";
    state?: "ok" | "failed";
    message: unknown;
    error?: string | null;
  }): Promise<unknown>;
  now(): Date;
};

export type ListStepResult =
  | { kind: "wait"; handover: string }
  | {
      kind: "done";
      lists: { recordId: string; read: number; claimed: number | null; written: number }[];
    };

export const LIST_QUEUED = "round list queued";
export const LIST_DONE = "round list";

/**
 * The records the list step queued to be read into passages only (a list's pages, never the site's first page). A
 * pass never counts one of them as its read: the page is already known, so no Reader reads it in this round.
 */
export function listOnlyIds(steps: { verb: string; target: string | null; message: unknown }[]) {
  const out = new Set<string>();
  for (const s of steps) {
    if (s.verb !== "queued" || s.target !== LIST_QUEUED) continue;
    const ids = (s.message as { passages_only_ids?: unknown } | null)?.passages_only_ids;
    if (Array.isArray(ids)) for (const i of ids) if (typeof i === "string") out.add(i);
  }
  return out;
}

/** What a list's rows become: a project list gives projects (type proje), any other list places in the network area. */
export function listedAs(list: string): {
  kind: string;
  sectionCode: string;
  typeKey: string | null;
} {
  const path = pathWords(new URL(list).pathname).toLocaleLowerCase("tr-TR");
  if (/proje|project|referans/.test(path))
    return { kind: "project", sectionCode: "D", typeKey: "proje" };
  return { kind: "place", sectionCode: "N", typeKey: null };
}

/**
 * One take of the list step: reads what the earlier takes queued, queues the next wave, or writes the rows and ends.
 * `site` is the given site's host (a person gave it). `settleMs` is how long a wave is waited for. Steps hold record
 * ids and counts only, never an address or a row's words.
 */
export async function listStep(
  t: ListStepTools,
  site: string,
  config: ListConfig,
  settleMs: number,
): Promise<ListStepResult> {
  const waves: { ids: string[]; at: Date }[] = [];
  for (const s of t.steps) {
    if (s.target === LIST_DONE && s.verb === "ran") return { kind: "done", lists: [] };
    if (s.target === LIST_QUEUED && s.verb === "queued" && s.state === "ok") {
      const ids = (s.message as { record_ids?: unknown } | null)?.record_ids;
      if (Array.isArray(ids))
        waves.push({ ids: ids.filter((i): i is string => typeof i === "string"), at: s.at });
    }
  }
  const home = keptKey(`https://${site}`);
  if (home === null) return finish(t, []);
  const ids = [...new Set(waves.flatMap((w) => w.ids))];
  const known = await t.pages(ids);
  const idOf = new Map<string, string>();
  const reached = new Map<string, string>();
  for (const k of known) {
    if (k.url === null) continue;
    const asked = keptKey(k.url) ?? k.url;
    idOf.set(asked, k.id);
    const final = k.finalUrl === null ? null : keptKey(k.finalUrl);
    if (final !== null) reached.set(asked, final);
  }
  // Only the last wave is waited for: a page an earlier wave left unread does not hold up the next one.
  const last = waves.at(-1);
  const lastIds = new Set(last?.ids ?? []);
  const unread = known.filter((k) => lastIds.has(k.id) && k.state === "received").length;
  if (last && unread > 0 && t.now().getTime() - last.at.getTime() < settleMs) {
    return { kind: "wait", handover: `List: waiting for ${unread} pages.` };
  }
  const pages = new Map<string, PageRead>();
  for (const [url, id] of idOf) {
    const got = await t.pageOf(id);
    // A page still not fetched after the wait counts as not read.
    pages.set(url, got === undefined ? null : got);
  }
  const baseOf = (u: string) => reached.get(u) ?? u;

  const needed = new Set<string>();
  const walks: ListWalk[] = [];
  const homePage = pages.get(home);
  if (homePage === undefined) needed.add(home);
  else if (homePage !== null) {
    const lists = listPagesOf(parseHtml(homePage), baseOf(home), config.lists);
    for (const list of lists) {
      const room = Math.max(0, config.pages - pages.size - needed.size);
      const walk = walkList(list, pages, room, baseOf);
      walks.push(walk);
      for (const u of walk.needed) needed.add(u);
    }
  }
  if (needed.size > 0 && waves.length < config.waves) {
    const urls = [...needed];
    // The site's first page is read as any page of the round; a list's pages only into passages, with no Reader.
    const first = urls.filter((u) => u === home);
    const rest = urls.filter((u) => u !== home);
    const firstIds = first.length > 0 ? await t.queue(first, false) : [];
    const restIds = rest.length > 0 ? await t.queue(rest, true) : [];
    const fresh = [...firstIds, ...restIds].filter((id) => !ids.includes(id));
    if (fresh.length > 0) {
      await t.step({
        verb: "queued",
        target: LIST_QUEUED,
        kind: "note",
        message: {
          wave: waves.length + 1,
          record_ids: fresh,
          passages_only_ids: restIds.filter((id) => fresh.includes(id)),
        },
      });
      return { kind: "wait", handover: `List: ${fresh.length} pages queued.` };
    }
  }
  const out: { recordId: string; read: number; claimed: number | null; written: number }[] = [];
  for (const w of walks) {
    const id = idOf.get(w.list);
    if (id === undefined || w.rows.length === 0) continue;
    const as = listedAs(w.list);
    const written = await t.keepListed(
      id,
      w.rows.map((r) => ({ name: r.name, ...as })),
    );
    out.push({ recordId: id, read: w.rows.length, claimed: w.claimed, written });
  }
  return finish(t, out);
}

async function finish(
  t: ListStepTools,
  lists: { recordId: string; read: number; claimed: number | null; written: number }[],
): Promise<ListStepResult> {
  await t.step({
    verb: "ran",
    target: LIST_DONE,
    kind: "note",
    message: {
      lists: lists.map((l) => ({
        record_id: l.recordId,
        rows_read: l.read,
        rows_claimed: l.claimed,
        new_things: l.written,
        line: rowsLine(l.read, l.claimed),
      })),
    },
  });
  return { kind: "done", lists };
}
