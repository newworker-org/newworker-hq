// The page reader of a customer's team: opens one public page with a plain request and says what stands there.
//
// The order, for every page: is it an address at all; may this site be opened (doors.ts); what does its robots.txt say
// (robots.ts), and the pause it asks for between two pages; then the page itself, and the same questions again for
// wherever it leads. It says who we are, signs in nowhere, keeps no cookie, and never tries another name or another way in
// after a refusal.
//
// There is no browser in it, so nothing on a page runs. A page that only a script would fill says "needs_browser", and one
// on which a box still waits for its script says "part": there may be more, and we could not see it.
//
// What is read is data. Nothing here looks at what the words say. Node only.

import { setTimeout as sleep } from "node:timers/promises";
import { textOf } from "../identity/fetch-site.js";
import { checkAddress, onNeverList } from "../search/address.js";
import type { PagesConfig } from "./config.js";
import { bareHost, type Doors, doorOf } from "./doors.js";
import { type Got, get, type Line, NotPublic } from "./get.js";
import { type Icon, readIcon } from "./icon.js";
import { lookAt } from "./look.js";
import { withoutNumbers } from "./numbers.js";
import { type Pdf, pdfReader } from "./pdf.js";
import { robotsClosedTo, robotsMaps, robotsPauseFor } from "./robots.js";
import { isSilent, SHEET } from "./sheets.js";
import { readTerms } from "./site-terms.js";
import type { Asked, Look, TermsSeen } from "./types.js";
import { TooLong, within } from "./within.js";

/** Reads one page. Never throws: a page that can't be read says why. */
export type PageReader = {
  open(address: string, doors: Doors, stopped?: AbortSignal): Promise<Look>;
  /** What the site of this address says of its terms: its home page, its site map and its pages of terms. */
  terms(address: string, doors: Doors, stopped?: AbortSignal): Promise<TermsSeen>;
  /** The logo a company's own site gives for itself (icon.ts). Null: none we may use. */
  icon?(address: string, doors: Doors, stopped?: AbortSignal): Promise<Icon | null>;
};

/** What an address gave. "file": it is a PDF, and these are its words. Null: one that can't be read. */
export type Came = Got & { file?: Pdf | null };
/** What came of an address, and where it stands. An address in its place: the page sends its reader on. */
export type See<T> = (
  got: Came,
  url: URL,
  there: Asked & { final: string; status: number },
) => T | URL;
/** Nothing of it was seen. */
export type NoLook = Extract<Look, { opened: "shut" | "refused" | "failed" }>;
export type Bring = <T>(
  address: string,
  doors: Doors,
  see: See<T>,
  stopped?: AbortSignal,
) => Promise<T | NoLook>;

/** Runs a wait that doesn't count against the time of a page. */
type Aside = <T>(wait: Promise<T>) => Promise<T>;
/** A time limit that stands still during such a wait. */
function limitOf(ms: number, over: () => void): { aside: Aside; end(): void } {
  let left = ms;
  let began = performance.now();
  let timer = setTimeout(over, left);
  return {
    async aside(wait) {
      clearTimeout(timer);
      left -= performance.now() - began;
      try {
        return await wait;
      } finally {
        began = performance.now();
        timer = setTimeout(over, Math.max(0, left));
      }
    },
    end: () => clearTimeout(timer),
  };
}

type Bytes = (headers: Got["headers"]) => number;

/** A wall that asks for a person, whatever status it comes with. */
const WALL =
  /^(just a moment|attention required|access denied|request rejected|are you a robot|bir dakika lütfen|güvenlik doğrulaması)/i;
const HOPS_MOST = 5;
const ROBOTS_BYTES = 524_288;

/** What says of itself that it is a PDF, however it was sent. */
const isPdf = (got: Got) =>
  got.body.subarray(0, 5).equals(Buffer.from("%PDF-")) ||
  (!/html/i.test(got.headers["content-type"] ?? "") &&
    got.body.subarray(0, 1024).includes("%PDF-"));
/** The last piece of an address, as a name for the file that stands there. */
function fileName(url: URL): string {
  const last = url.pathname.split("/").at(-1) ?? "";
  try {
    return decodeURIComponent(last) || url.hostname;
  } catch {
    return last;
  }
}

export function pageReader({ config, ...line }: { config: PagesConfig } & Line): PageReader {
  /** A site's robots.txt, null when nobody could read it, and until when it holds. */
  const rules = new Map<string, { text: Promise<string | null>; until: number }>();
  /** When a host may be asked again. */
  const next = new Map<string, number>();
  /** When a page of a site was asked for last. */
  const lastPage = new Map<string, number>();
  const pdf = pdfReader(config.pdf);
  let free = config.pagesAtOnce;
  const waiting: (() => void)[] = [];

  /** How much is taken of a page, and of a file that says it is a PDF. */
  const mostOf: Bytes = (headers) =>
    /pdf/i.test(headers["content-type"] ?? "") ? config.pdf.maxBytes : config.maxBytes;

  function readable(raw: string): URL | null {
    if (!checkAddress(raw, []).ok) return null;
    const url = new URL(raw.trim());
    url.hash = "";
    const isName = /\.[a-z][a-z0-9-]*$/i.test(url.hostname.replace(/\.$/, ""));
    return url.port === "" && isName ? url : null;
  }

  async function ask(url: URL, maxBytes: Bytes, signal: AbortSignal): Promise<Got> {
    const now = Date.now();
    const from = Math.max(now, next.get(url.hostname) ?? 0);
    next.set(url.hostname, from + config.hostPauseMs);
    if (from > now) await new Promise((go) => setTimeout(go, from - now));
    signal.throwIfAborted();
    const headers = {
      ...{ "user-agent": config.userAgent, "accept-language": "tr,en;q=0.7" },
      accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,text/plain;q=0.8",
    };
    return get(url, { ...line, headers, maxBytes, signal });
  }

  /** The text of its robots.txt. Null: it can't be read, so we stay out (RFC 9309, 2.3.1). */
  async function robotsOf(site: URL, signal: AbortSignal): Promise<string | null> {
    let url: URL | null = new URL("/robots.txt", site);
    for (let hop = 0; url !== null && hop <= HOPS_MOST; hop += 1) {
      const got: Got = await ask(url, () => ROBOTS_BYTES, signal);
      const { status, headers } = got;
      if (status >= 200 && status < 300) return got.body.toString("utf8");
      if (status >= 300 && status < 400 && headers.location)
        url = readable(URL.parse(headers.location, url.href)?.href ?? "");
      // No such file: nothing is closed. Any other trouble: we don't know.
      else return status >= 400 && status < 500 && status !== 429 ? "" : null;
    }
    return null;
  }

  /** The rules of a site, asked for once however many of its pages are opened at the same moment. */
  async function rulesOf(url: URL, signal: AbortSignal): Promise<string | null> {
    for (;;) {
      const known = rules.get(url.origin);
      if (known === undefined || known.until <= Date.now()) break;
      try {
        return await known.text;
      } catch (cause) {
        // Another page's asking ended with that page. This one asks for itself.
        if (signal.aborted || cause instanceof NotPublic) throw cause;
        if (rules.get(url.origin) === known) rules.delete(url.origin);
      }
    }
    const text = robotsOf(url, signal).catch((cause) => {
      if (signal.aborted || cause instanceof NotPublic) throw cause;
      return null;
    });
    const mine = { text, until: Date.now() + config.robotsKeepMs };
    rules.set(url.origin, mine);
    // One that couldn't be read is asked for again the next time.
    const forget = () => rules.get(url.origin) === mine && rules.delete(url.origin);
    text.then((words) => words === null && forget(), forget);
    return text;
  }

  /** Why its robots.txt keeps us out, or the pause it asks for. */
  async function robots(
    url: URL,
    signal: AbortSignal,
  ): Promise<{ shut: "robots" | "robots_unread" | "pause" } | { shut: null; pauseMs: number }> {
    const text = await rulesOf(url, signal);
    if (text === null) return { shut: "robots_unread" };
    const rule = within(config.readMs, () => ({
      isShut: robotsClosedTo(text, url.pathname + url.search, config.robotsNames) !== null,
      pauseMs: robotsPauseFor(text, config.robotsNames) * 1000,
    }));
    if (rule.isShut) return { shut: "robots" };
    const { pauseMs } = rule;
    return pauseMs > config.sitePauseMostMs ? { shut: "pause" } : { shut: null, pauseMs };
  }

  /** Waits until a page of this site may be asked for, and takes the moment. Two that wait go one after the other. */
  async function turn(url: URL, pauseMs: number, signal: AbortSignal): Promise<void> {
    const site = bareHost(url.hostname);
    for (;;) {
      const now = Date.now();
      const left = (lastPage.get(site) ?? 0) + pauseMs - now;
      if (left <= 0) {
        lastPage.set(site, Math.max(now, next.get(url.hostname) ?? 0));
        return;
      }
      await sleep(left, undefined, { signal });
    }
  }

  /**
   * Brings one address, by all the rules and wherever it leads, and gives what came to "see". That may name an address the
   * page sends its reader on to.
   */
  async function through<T>(
    first: URL,
    doors: Doors,
    see: See<T>,
    asked: Asked,
    signal: AbortSignal,
    aside: Aside,
  ): Promise<T | NoLook> {
    let url = first;
    /** The sites this page led through. A page that leads on within its site is one page of it. */
    const been = new Set<string>();
    for (let hop = 0; hop <= HOPS_MOST; hop += 1) {
      const final = url.href;
      const shut = (why: Extract<Look, { opened: "shut" }>["why"]): NoLook => ({
        ...{ ...asked, opened: "shut", why },
        ...(url === first ? {} : { final }),
      });
      const door = onNeverList(url.hostname, config.neverHosts)
        ? "closed"
        : doorOf(url.hostname, doors);
      if (door === "closed" || door === "ask") return shut(door);
      if (door === "unread" && doors.first === null) return shut("terms");
      let got: Got;
      try {
        const rule = await robots(url, signal);
        if (rule.shut !== null) return shut(rule.shut);
        const site = bareHost(url.hostname);
        await aside(turn(url, been.has(site) ? 0 : rule.pauseMs, signal));
        been.add(site);
        if (door === "unread" && !(await doors.first?.(site))) return shut("terms");
        got = await ask(url, mostOf, signal);
      } catch (cause) {
        if (cause instanceof NotPublic) return shut("address");
        throw cause;
      }

      const { status, headers } = got;
      const there = { ...asked, final, status };
      const to = status >= 300 && status < 400 ? headers.location : undefined;
      if (to !== undefined) {
        const led = readable(URL.parse(to, url.href)?.href ?? "");
        if (led === null) return { ...asked, opened: "shut", why: "address", final: to };
        url = led;
        continue;
      }
      if (status >= 400 || headers["cf-mitigated"] !== undefined)
        return { ...there, opened: "refused" };
      const file = status < 300 && isPdf(got) ? await aside(pdf(got.body, signal)) : undefined;
      if (file && "fault" in file && file.fault === "time") throw new TooLong();
      const came: Came = file ? { ...got, file: "fault" in file ? null : file } : got;
      const seen = within(config.readMs, () => see(came, url, there));
      const led = seen instanceof URL ? readable(seen.href) : null;
      if (led === null) return seen as T;
      url = led;
    }
    throw new Error("it leads round in a circle");
  }

  /** What a file says: words, and nothing that leads on. The numbers of people in it stay out. */
  function fileSeen(
    { cut, file }: Came & { file: Pdf },
    url: URL,
    there: Parameters<See<Look>>[2],
  ): Look {
    const pages = file.pages.map(withoutNumbers);
    const text = pages.join(SHEET);
    const own = pages.reduce((n, words) => n + words.length, 0);
    if (own < config.minChars) return { ...there, opened: "empty", why: "picture" };
    const silent = pages.filter(isSilent).length;
    const title = withoutNumbers(file.title ?? fileName(url));
    const all = {
      ...{ ...there, title, date: null, changed: file.changed },
      ...{ text: text.slice(0, config.pdf.charsMost), own, pictures: { silent, said: [] } },
      ...{ menu: [], channels: [], films: [], unseen: [], links: [] },
      file: true as const,
    };
    const isHalf = cut || file.pages.length < file.of || text.length > config.pdf.charsMost;
    if (isHalf) return { ...all, opened: "part", why: "cut" };
    return silent > 0 ? { ...all, opened: "part", why: "picture" } : { ...all, opened: "content" };
  }

  /** What stands on a page, or the address it sends its reader on to by itself. */
  const page: See<Look> = (got, url, there) => {
    if (got.file) return fileSeen({ ...got, file: got.file }, url, there);
    if (got.file === null) return { ...there, opened: "empty", why: "not_a_page" };
    const type = got.headers["content-type"] ?? "text/html";
    if (!/html|^text\/plain/i.test(type)) return { ...there, opened: "empty", why: "not_a_page" };
    const { scripts, leads, waits, ...seen } = lookAt(textOf(got.body, type), url);
    if (WALL.test(seen.title)) return { ...there, opened: "refused" };
    if (seen.text.length < config.minChars) {
      const led = leads === null ? null : readable(leads);
      if (led !== null && led.href !== url.href) return led;
      return { ...there, opened: "empty", why: scripts ? "needs_browser" : "no_words" };
    }
    const all = { ...there, ...seen, text: seen.text.slice(0, config.maxChars) };
    if (got.cut || seen.text.length > config.maxChars)
      return { ...all, opened: "part", why: "cut" };
    // Only the menu and the foot came: what the page is about, a script would write.
    const isBare = scripts && seen.own < config.minChars;
    return waits || isBare
      ? { ...all, opened: "part", why: "script" }
      : { ...all, opened: "content" };
  };

  const bring: Bring = async (raw, doors, see, stopped) => {
    const asked: Asked = { address: raw, at: new Date().toISOString() };
    const url = readable(raw);
    if (url === null) return { ...asked, opened: "shut", why: "address" };
    asked.address = url.href;
    if (free > 0) free -= 1;
    else await new Promise<void>((go) => waiting.push(go));
    const late = new AbortController();
    const limit = limitOf(config.pageMs, () => late.abort());
    const signal = stopped ? AbortSignal.any([late.signal, stopped]) : late.signal;
    const over = new Promise<never>((_, end) => {
      if (signal.aborted) end(signal.reason);
      signal.addEventListener("abort", () => end(signal.reason), { once: true });
    });
    over.catch(() => {});
    try {
      signal.throwIfAborted();
      const work = through(url, doors, see, asked, signal, limit.aside);
      work.catch(() => {});
      // A name that is looked up can't be stopped, so the page doesn't wait for it.
      return await Promise.race([work, over]);
    } catch (cause) {
      const isLate = late.signal.aborted || cause instanceof TooLong;
      const why = stopped?.aborted ? "stopped" : isLate ? "time" : "network";
      return { ...asked, opened: "failed", why };
    } finally {
      limit.end();
      const go = waiting.shift();
      if (go) go();
      else free += 1;
    }
  };

  return {
    open: (address, doors, stopped) => bring(address, doors, page, stopped),
    icon: (address, doors, stopped) => readIcon(bring, address, doors, stopped),
    terms: (address, doors, stopped) =>
      readTerms(
        { bring, page, mapsOf: async (site) => robotsMaps((await rules.get(site)?.text) ?? "") },
        address,
        doors,
        stopped,
      ),
  };
}
