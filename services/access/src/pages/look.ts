// What stands on a page, read out of its HTML. Nothing on the page runs: what only a script would write is not seen.
// Pure: no network. The words are data.

import { parse, type DefaultTreeAdapterTypes as Tree } from "parse5";
import { isHome } from "../customer/site.js";
import { bareHost } from "./doors.js";
import { says } from "./file-name.js";
import type { Link, Seen } from "./types.js";

/**
 * `scripts`: something on it runs, so there may be more than we see. `waits`: a box of the page itself still waits for its
 * script. `own`: how much of its text is the page itself, and not its menu or foot. `leads`: it sends its reader on by itself.
 */
export type Page = Seen & { scripts: boolean; waits: boolean; own: number; leads: string | null };

const HIDDEN = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "iframe",
  "video",
  "audio",
]);
/** Each begins a line of its own. */
const BLOCK =
  /^(address|article|aside|blockquote|br|dd|details|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|option|p|pre|section|summary|table|td|th|title|tr|ul)$/;
const CHANNEL =
  /^https?:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|facebook\.com|linkedin\.com|twitter\.com|x\.com)\//i;
const FILM =
  /^https?:\/\/([a-z0-9-]+\.)*(youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com|dailymotion\.com)\//i;
/** The address of a film in the page's code, between two quotation marks. */
const FILM_IN_CODE =
  /["']((?:https?:)?\/[^"'()<>\s\\]{1,400}?\.(?:mp4|webm|mov|m3u8)(?!\w)(?:\?[^"'()<>\s\\]{0,200})?|https?:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/embed|player\.vimeo\.com\/video)\/[\w-]{1,40})[^"'()<>\s]{0,200}["']/gi;
const MOST = { menu: 120, channels: 12, films: 12, links: 120, pictures: 20 };
/**
 * What stands beside a link is looked for so many boxes up, and is so many letters long at most. The same words beside
 * more links than these are a heading above them all.
 */
const ROW = { up: 6, letters: 160, links: 4 };
const YEAR = /(?<!\d)(19|20)\d\d(?!\d)/;
/** What stands in one of these is the text of the page, and not what stands beside it. */
const TEXT = /^(main|article|p|h[1-6])$/;

/**
 * Whether the page keeps an element from its visitors. Not hidden is what stands behind a tab or is found by a search
 * on the page, and what React sends late: a box "S:1" that its script puts in place as soon as the page is there.
 */
function isHidden(has: Record<string, string | undefined>): boolean {
  if (/display\s*:\s*none/i.test(has.style ?? "")) return true;
  if (has.hidden === undefined) return false;
  const opens = has.role === "tabpanel" || has.hidden.toLowerCase() === "until-found";
  return !opens && !/S:[0-9a-f]+$/.test(has.id ?? "");
}

/**
 * Whether a picture is small, or no picture at all: a sign, a drawn line, a grey box that waits for the real one. One that
 * doesn't say how large it is counts as large, so nobody believes there was nothing to see.
 */
function isSmall(has: Record<string, string | undefined>): boolean {
  const from = has["data-src"] ?? has["data-original"] ?? has.src ?? "";
  if (/^data:/i.test(from) && !has.srcset && !has["data-srcset"]) return true;
  if (/\.(svg|gif)([?#]|$)/i.test(from)) return true;
  return Number.parseInt(has.width ?? "", 10) < 300 || Number.parseInt(has.height ?? "", 10) < 150;
}
/** The address of a picture that a style puts behind an element. */
const BEHIND = /^\s*background(?:-image)?\s*:/i;
const isBehind = (style: string) =>
  style
    .split(";")
    .flatMap((rule) => (BEHIND.test(rule) ? rule.split(/url\(/i).slice(1) : []))
    .map((rest) => rest.slice(0, 2_100).split(")", 1)[0]?.trim() ?? "")
    .some((address) => !/^['"]?data:/i.test(address) && !/\.(svg|gif)\b/i.test(address));

/** What stands where a script has not been: a name in braces, a line that says it is loading, an empty grey row. */
const BRACES = /\{\{[^{}]{1,60}\}\}/;
const LOADING = /^\s*(yükleniyor|loading)[\s.…]*$/i;
const GREY = /(^|[\s_-])(skeleton|shimmer)([\s_-]|$)/i;
const PROGRAM = /^(root|app|__next|__nuxt)$/;
/** Where only a button will come, nothing is missing. */
const BUTTON = /(^|[\s_-])(btn|button|cart|basket)([\s_-]|$)/i;
/** A box with one of these waits while it is empty. "loader" is no sign: complete pages keep such boxes too. */
const isWaiting = (has: Record<string, string | undefined>) =>
  has["aria-busy"] === "true" ||
  (GREY.test(has.class ?? "") && !BUTTON.test(has.class ?? "")) ||
  PROGRAM.test(has.id ?? "");

const one = (words: string) => words.replace(/\s+/g, " ").trim();
const SHOWS = /^(img|picture|video|iframe|canvas|input)$/;

const isElement = (n: Tree.Node | null | undefined): n is Tree.Element => !!n && "tagName" in n;
const attribute = (n: Tree.Element, name: string) => n.attrs.find((a) => a.name === name)?.value;

/** How many things inside an element are looked at for its first words. */
const THINGS_MOST = 2_000;
/**
 * The words inside an element: all of them, or as many as say its first `most` letters. Boxes inside boxes would each be
 * read to the end again, so a name is looked for in the first things only. Without recursion: a page may be nested very deep.
 */
export function wordsIn(
  from: Tree.ParentNode,
  o: {
    most?: number;
    picture?: string | ((picture: Tree.Element) => string);
    skips?: (tag: string) => boolean;
  } = {},
): string {
  const { picture = "" } = o;
  const shown = (n: Tree.Element) => (typeof picture === "string" ? picture : picture(n));
  const stack: Tree.Node[] = [from];
  let out = "";
  let letters = 0;
  let things = 0;
  for (let n = stack.pop(); n; n = stack.pop()) {
    things += 1;
    if (o.most !== undefined && (letters > o.most || things > THINGS_MOST)) break;
    const words = "value" in n ? n.value : isElement(n) && SHOWS.test(n.tagName) ? shown(n) : "";
    if (words) {
      out += ` ${words}`;
      if (o.most !== undefined) letters += one(words).length;
    }
    if ("childNodes" in n && !(isElement(n) && n !== from && o.skips?.(n.tagName)))
      for (const child of n.childNodes.toReversed()) stack.push(child);
  }
  return one(out);
}

/** Every element with one of these somewhere inside. Found in one walk, however many boxes ask. */
function around(root: Tree.ParentNode, tags: RegExp): ReadonlySet<Tree.Node> {
  const all = new Set<Tree.Node>();
  const stack: Tree.Node[] = [root];
  for (let n = stack.pop(); n; n = stack.pop()) {
    if (isElement(n) && tags.test(n.tagName))
      for (let up = n.parentNode; up && !all.has(up); up = isElement(up) ? up.parentNode : null)
        all.add(up);
    if ("childNodes" in n) for (const child of n.childNodes) stack.push(child);
  }
  return all;
}

/**
 * React sends a page in pieces: <!--$?--><template id="B:1"></template>what stands there meanwhile<!--/$-->, and later
 * the piece itself in a box "S:1". Once that box is here, what stood there meanwhile is gone.
 */
function placed(nodes: Tree.ChildNode[], came: ReadonlySet<string>): Tree.ChildNode[] {
  const out: Tree.ChildNode[] = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i] as Tree.ChildNode;
    out.push(n);
    const late =
      isElement(n) && n.tagName === "template" && attribute(n, "id")?.match(/^(.*)B:(.+)$/);
    if (!late || !came.has(`${late[1]}S:${late[2]}`)) continue;
    out.pop();
    for (let open = 1; open > 0 && i + 1 < nodes.length; i += 1) {
      const next = nodes[i + 1] as Tree.ChildNode;
      const mark = next.nodeName === "#comment" ? (next as Tree.CommentNode).data : "";
      if (/^\$[?!~]?$/.test(mark)) open += 1;
      if (mark === "/$") open -= 1;
    }
  }
  return out;
}

export function lookAt(html: string, at: URL): Page {
  const seen: Page = {
    ...{ title: "", date: null, changed: null, text: "", menu: [], channels: [], films: [] },
    ...{ unseen: [], links: [], pictures: { silent: 0, said: [] } },
    ...{ scripts: false, waits: false, own: 0, leads: null },
  };
  const metas = new Map<string, string>();
  const menu = new Map<string, string>();
  const channels = new Set<string>();
  const films = new Map<string, string>();
  /** `own`: the words stand in the link itself, and say something. Then nobody needs what stands beside it. */
  const links = new Map<
    string,
    { words: string; own: boolean; row: string | undefined; inText: boolean }
  >();
  const said = new Set<string>();
  const came = new Set(
    [...html.matchAll(/\bid="([^"]{0,40}S:[0-9a-f]+)"/g)].map((m) => m[1] ?? ""),
  );
  let data = "";
  let text = "";
  let heading = "";
  let base = at;
  const address = (raw: string | undefined): URL | null => {
    const url = raw === undefined ? null : URL.parse(raw.trim(), base.href);
    return url && /^https?:$/.test(url.protocol) ? url : null;
  };

  const skips = (tag: string) => HIDDEN.has(tag);
  const wordsOf = (from: Tree.ParentNode, most?: number) => wordsIn(from, { most, skips });

  // Links side by side stand in the same boxes, and each box is read once.
  const boxes = new Map<Tree.ParentNode, string>();
  /** What stands beside a link: its row in a table, or the closest box that says more than the link. A long one is no row. */
  const rowOf = (link: Tree.Element, own: string): string | undefined => {
    const up: Tree.Element[] = [];
    for (let n = link.parentNode; isElement(n) && up.length < ROW.up; n = n.parentNode) {
      if (/^(main|body)$/.test(n.tagName)) break;
      up.push(n);
    }
    // A cell of a table says less than its row.
    const row = up.findIndex((n) => n.tagName === "tr");
    for (const box of row > 0 ? up.slice(row) : up) {
      const words = boxes.get(box) ?? wordsOf(box, ROW.letters);
      boxes.set(box, words);
      if (words.length > ROW.letters) return undefined;
      const rest = words.startsWith(own)
        ? words.slice(own.length)
        : words.endsWith(own)
          ? words.slice(0, words.length - own.length)
          : words;
      if (says(rest) || YEAR.test(rest)) return one(rest);
    }
    return undefined;
  };
  /** What a link without words is called: by its label, its title, or the picture it is. */
  const labelOf = (link: Tree.Element, has: Record<string, string | undefined>): string =>
    [has["aria-label"], has.title].map((label) => one(label ?? "")).find((label) => label !== "") ??
    wordsIn(link, { most: 200, skips, picture: (n) => attribute(n, "alt") ?? "" });

  /** `beside`: a link stands right before it. */
  type Step =
    | {
        node: Tree.Node;
        inMenu: boolean;
        /** In the head, the menu or the foot of the site: what waits there is not the page. */
        inFrame: boolean;
        inPage: boolean;
        inMain: boolean;
        inText: boolean;
        beside: boolean;
      }
    | "line";
  const nowhere = { inMenu: false, inFrame: false, inPage: false, inMain: false, inText: false };
  const own = { inMain: 0, around: 0 };
  let hasMain = false;
  const page = parse(html);
  const wraps = around(page, /^(main|article|h1)$/);
  const stack: Step[] = [{ node: page, ...nowhere, beside: false }];
  for (let step = stack.pop(); step; step = stack.pop()) {
    if (step === "line") {
      text += "\n";
      continue;
    }
    const { node } = step;
    if ("value" in node) {
      seen.waits ||= !step.inFrame && (BRACES.test(node.value) || LOADING.test(node.value));
      if (!step.inMenu) own[step.inMain ? "inMain" : "around"] += one(node.value).length;
      text += node.value.replace(/\s+/g, " ");
      continue;
    }
    if (!("childNodes" in node)) continue;
    let { inMenu, inFrame, inPage, inMain, inText } = step;
    if (isElement(node)) {
      const tag = node.tagName;
      const has = Object.fromEntries(node.attrs.map((a) => [a.name, a.value]));
      if (tag === "script") {
        if (has.type === "application/ld+json") data += `${wordsOf(node)}\n`;
        else seen.scripts = true;
      } else if (tag === "base") base = address(has.href) ?? base;
      else if (tag === "title") {
        seen.title ||= wordsOf(node, 300).slice(0, 300);
        continue;
      } else if (tag === "meta") {
        const name = has.property ?? has.name ?? has.itemprop;
        if (name && has.content && !metas.has(name)) metas.set(name, has.content);
        if (/^refresh$/i.test(has["http-equiv"] ?? "")) {
          const to = /^\s*\d+(?:\.\d+)?\s*[;,]\s*(?:url\s*=\s*)?["']?([^"']+)/i.exec(
            has.content ?? "",
          );
          seen.leads = address(to?.[1])?.href ?? null;
        }
      } else if (/^(video|iframe)$/.test(tag)) {
        const sources = node.childNodes.filter(isElement).filter((n) => n.tagName === "source");
        const own = [node, ...sources].flatMap(
          (n) => n.attrs.find((a) => a.name === "src" || a.name === "data-src")?.value ?? [],
        );
        const film = address(own[0]);
        if (film && (tag === "video" || FILM.test(film.href)) && !films.has(film.href))
          films.set(film.href, heading);
      }
      // A piece that is made in the browser, or that never came: placed() took out the ones that did.
      if (tag === "template" && !inFrame)
        seen.waits ||=
          /^BAILOUT_TO_CLIENT/.test(has["data-dgst"] ?? "") ||
          /^(.*)B:[0-9a-f]+$/.test(has.id ?? "");
      if (HIDDEN.has(tag) || isHidden(has)) continue;
      const isPage = /^(main|article)$/.test(tag);
      // An article has a head of its own, and a box that is called a menu may hold the whole page.
      if (isPage) inMenu = inFrame = false;
      inPage ||= isPage;
      inMain ||= tag === "main";
      hasMain ||= inMain;
      const isCalled = (name: RegExp) => name.test(has.class ?? "") && !wraps.has(node);
      inFrame ||=
        tag === "nav" || (/^(header|footer)$/.test(tag) && !inPage) || isCalled(/nav-?bar/i);
      inMenu ||= inFrame || isCalled(/menu|footer/i);
      seen.waits ||=
        !inFrame && isWaiting(has) && wordsIn(node, { most: 0, picture: "picture", skips }) === "";
      if (/^h[1-6]$/.test(tag)) heading = wordsOf(node, 90).slice(0, 90);
      inText ||= TEXT.test(tag);
      if (tag === "img" && !inMenu && !isSmall(has)) {
        const words = one(has.alt ?? "")
          .replace(/^\[object \w+\]$/, "")
          .slice(0, 200);
        if (words) said.add(words);
        else seen.pictures.silent += 1;
      }
      if (isBehind(has.style ?? "")) seen.pictures.silent += 1;
      const to = tag === "a" ? address(has.href) : null;
      if (to) {
        if (CHANNEL.test(to.href) && !/share|intent/i.test(to.href)) channels.add(to.href);
        to.hash = "";
        const mine = wordsOf(node, 200);
        const words = mine || labelOf(node, has);
        const stays = bareHost(to.hostname) === bareHost(at.hostname) && to.href !== at.href;
        if (inMenu && stays && words && !menu.has(to.href)) menu.set(to.href, words.slice(0, 60));
        if (!inMenu && to.href !== at.href && !CHANNEL.test(to.href)) {
          const there = links.get(to.href);
          const own = says(mine);
          const row = own ? undefined : (there?.row ?? rowOf(node, mine));
          // Of two links to one place, a picture and its headline, the headline names it. Of two headlines the longer one.
          const isBetter =
            !there || (own === there.own ? words.length > there.words.length : own && !there.own);
          // An icon beside which nothing stands is told if it stays on the site. One that only leads home is a logo.
          if (there || words || ((row || stays) && !isHome(to)))
            links.set(to.href, {
              ...{ words: isBetter ? words.slice(0, 100) : there.words, row },
              ...{ own: own || there?.own === true, inText: inText || there?.inText === true },
            });
        }
        // Two links side by side are two words, also where nothing stands between them.
        if (step.beside) text += " ";
      }
      if (BLOCK.test(tag)) {
        text += "\n";
        stack.push("line");
      }
    }
    const isLink = (n: Tree.Node | undefined) => isElement(n) && n.tagName === "a";
    const steps = placed(node.childNodes, came).map((child, i, all) => ({
      ...{ node: child, inMenu, inFrame, inPage, inMain, inText, beside: isLink(all[i - 1]) },
    }));
    // One by one: a page may hold more of them side by side than one call can take.
    for (const next of steps.toReversed()) stack.push(next);
  }

  const inData = (key: string) =>
    new RegExp(`"${key}"\\s*:\\s*"([^"]{4,40})"`).exec(data)?.[1] ?? null;
  const listed = (from: Iterable<[string, string]>, most: number) =>
    [...from].slice(0, most).map(([to, words]) => ({ words, address: to }));
  // In code an address may be written "https:\/\/", also twice over.
  const plain = html.replace(/\\+(["'/]?)/g, (all, next) => next || all);
  const inCode = [...plain.matchAll(FILM_IN_CODE)].flatMap((m) => address(m[1])?.href ?? []);
  const inside = [...links]
    .filter(([to]) => !menu.has(to))
    .map(([address, l]) => ({ address, ...l }));
  const beside = new Map<string | undefined, number>();
  for (const { row } of inside) beside.set(row, (beside.get(row) ?? 0) + 1);
  // Those in the text first, and last those of which there is nothing but the address.
  const inOrder: Link[][] = [[], [], []];
  for (const { address, words, own, row, inText } of inside) {
    const isRow = row && !own && !words.includes(row) && (beside.get(row) ?? 0) <= ROW.links;
    const rank = !words && !isRow ? 2 : inText ? 0 : 1;
    inOrder[rank]?.push({ words, ...(isRow && { row }), address });
  }
  const told = inOrder.flat();
  const date =
    metas.get("article:published_time") ??
    metas.get("datePublished") ??
    inData("datePublished") ??
    metas.get("date") ??
    null;
  const changed = metas.get("article:modified_time") ?? inData("dateModified");
  return {
    ...seen,
    // A home page's code says when the site was set up, or when anybody last touched it. That is no day of its words.
    ...(isHome(at) ? {} : { date, changed }),
    own: hasMain ? own.inMain : own.inMain + own.around,
    text: text
      .split("\n")
      .map(one)
      .filter((l) => l !== "")
      .join("\n"),
    ...{ menu: listed(menu, MOST.menu), films: listed(films, MOST.films) },
    unseen: [...new Set(inCode)].filter((film) => !films.has(film)).slice(0, MOST.films),
    links: told.slice(0, MOST.links),
    ...(told.length > MOST.links && { linksLeft: told.length - MOST.links }),
    pictures: { ...seen.pictures, said: [...said].slice(0, MOST.pictures) },
    channels: [...channels].slice(0, MOST.channels),
  };
}
