// Text of a stranger can't stop the program. A regular expression that starts anew at every letter, or a list that is
// walked once for each of its lines, holds everything else up while it works, and no time limit of a page can cut it. So
// each piece of code that reads such text gets the ugliest input we know of, as large as we let one in. A page's own parser
// can't be made fast for all of them, so the reader also stops what takes too long (src/pages/within.ts). A PDF is opened by
// a program of its own, which has its time and its memory, and then its words go through our code like any other text.

import { describe, expect, it } from "vitest";
import { readPagesConfig } from "../../src/pages/config.js";
import { even } from "../../src/pages/even.js";
import { lookAt } from "../../src/pages/look.js";
import { hasIdentity, withoutNumbers } from "../../src/pages/numbers.js";
import { pdfReader } from "../../src/pages/pdf.js";
import { robotsClosedTo, robotsMaps, robotsPauseFor } from "../../src/pages/robots.js";
import { numbered, SHEET, sheetOf } from "../../src/pages/sheets.js";
import { forbidsIn, lineOf, lineWith, mapIn, termsLinksIn } from "../../src/pages/terms.js";
import type { Look } from "../../src/pages/types.js";
import { TooLong, within } from "../../src/pages/within.js";
import { bomb, fileOf, nested, round } from "./sample-pdf.js";

const PAGE = 5_242_880;
const ROBOTS = 524_288;
const { maxChars: TEXT, pdf: FILE } = readPagesConfig();
/** The words of a file may be longer than those of a page. */
const WORDS = FILE.charsMost;
const SECOND = 1000;
/** A whole page of this size is long work for its parser alone, and a busy machine takes three times as long as an idle one.
 * What grows faster than the page takes minutes here. */
const LONG = 15 * SECOND;
const AT = new URL("https://ornek.example/a");

const full = (unit: string, size: number, before = "") =>
  before + unit.repeat(Math.ceil((size - before.length) / unit.length));
/** Many pieces, no two alike. */
const each = (piece: (i: number) => string, size: number, before = "") => {
  const out = [before];
  for (let i = 0, n = before.length; n < size; i += 1) {
    const next = piece(i);
    out.push(next);
    n += next.length;
  }
  return out.join("");
};
/**
 * Runs it as long as the reader lets our work on one text run (config/pages.yaml). What takes longer is stopped, so a fault
 * here fails one test and doesn't hang them all.
 */
const ends = (work: () => unknown, ms = readPagesConfig().readMs) =>
  expect(() => within(ms, work)).not.toThrow();

const LOC = "<urlset><url><loc>https://ornek.example/";
describe("a site map", () => {
  it.each<[string, () => string]>([
    ["an address without an end, then spaces", () => full(" ", PAGE, "<urlset><loc>")],
    ["a short one of these", () => full(" ", 400, "<urlset><loc>")],
    ["addresses that never end", () => full("<loc> ", PAGE, "<urlset>")],
    ["packed words that never end", () => full("<loc><![CDATA[ ", PAGE, "<urlset>")],
    ["one address as long as the map", () => `${full("-1", PAGE, LOC)}x</loc>`],
    ["an address of dots", () => `${full(".a", PAGE, LOC)}</loc>`],
    ["only the beginning of a mark", () => full("<", PAGE)],
    [
      "as many goods as fit",
      () => each((i) => `<url><loc>https://ornek.example/yasal/u-${i}</loc></url>`, PAGE, LOC),
    ],
    [
      "as many maps as fit",
      () => each((i) => `<loc>https://ornek.example/page-${i}.xml</loc>`, PAGE, "<sitemapindex>"),
    ],
    ["addresses that are none", () => full("<loc>http:// ", PAGE, "<urlset>")],
  ])("%s", (_, text) => {
    const map = text();
    ends(() => mapIn(map));
  });

  it("is no map from more marks on than a map may have, whatever stands in them", () => {
    const of = (n: number) => mapIn(`<urlset>${"<loc> ".repeat(n)}`);
    expect(of(50_000)).toEqual({ kind: "pages", terms: [] });
    expect(of(50_001)).toBeNull();
  });
});

describe("a robots.txt", () => {
  const names = ["newworker", "Claude-User"];
  it.each<[string, () => string]>([
    ["empty lines", () => full("\n", ROBOTS)],
    ["lines of one space", () => full("\n ", ROBOTS)],
    ["one line of spaces", () => full(" ", ROBOTS, "sitemap")],
    [
      "a pause for every robot, again and again",
      () => full("user-agent: *\ncrawl-delay: 1\n", ROBOTS),
    ],
    [
      "many names, then many pauses",
      () =>
        full(
          "crawl-delay: 1\n",
          ROBOTS,
          each((i) => `user-agent: a${i}\n`, ROBOTS / 2),
        ),
    ],
    ["many rules", () => full("disallow: /*a*b$\n", ROBOTS, "user-agent: *\n")],
    ["one rule of stars", () => full("*a", ROBOTS, "user-agent: *\ndisallow: /")],
  ])("%s", (_, text) => {
    const robots = text();
    ends(() => robotsClosedTo(robots, `/${"a".repeat(2000)}`, names));
    ends(() => robotsPauseFor(robots, names));
    ends(() => robotsMaps(robots));
  });
});

describe("a text without one full stop", () => {
  const words = [
    ...["izinsiz", "kopya", "ancak", "içerik", "bilgi", "kopyalan", "veriler toplan"],
    ...["ticari amaç", "yalnız", "without a,", "otomatik program yükle", "üyenin", "personal"],
  ];
  it.each([...words, words.join(" "), " ", "a", "\n ", "; ", "\ufdfa"])("“%s”", (word) => {
    const text = full(`${word} `, TEXT);
    ends(() => forbidsIn(text));
    ends(() => forbidsIn(text, text, true));
    ends(() => even(text));
  });
});

describe("the numbers in a file", () => {
  it.each<[string, () => string]>([
    ["digits and nothing else", () => full("1", WORDS)],
    ["digits in groups", () => full("123 ", WORDS)],
    ["stars", () => full("*", WORDS)],
    ["stars in groups", () => full("1** ", WORDS)],
    ["numbers that are covered in part", () => each((i) => `${i % 90}*******${i % 90} `, WORDS)],
    ["the word for such a number", () => full("kimlik no ", WORDS)],
    ["the word, and spaces", () => full(" ", WORDS, "T.C. Kimlik No")],
    ["whole numbers side by side", () => full("10000000146", WORDS)],
    ["telephones side by side", () => full("05321234567", WORDS)],
    ["an address that never ends", () => full("a.", WORDS, "ornek@")],
    ["signs of an address", () => full("@", WORDS)],
  ])("%s", (_, text) => {
    const words = text();
    ends(() => withoutNumbers(words));
    ends(() => hasIdentity(words));
  });
});

describe("the text of a file", () => {
  it.each([SHEET, `a${SHEET}`, ` ${SHEET}`, "a "])("%j", (unit) => {
    const text = full(unit, WORDS);
    ends(() => numbered(text));
    ends(() => sheetOf(text, "Örnek cümle burada durmaz."));
    ends(() => sheetOf(text, `${full(unit, WORDS / 2)}x`));
  });
});

describe("a PDF", () => {
  const { pdf } = readPagesConfig();
  const ms = 2 * SECOND;
  const text = (inside: string) => `BT /F1 12 Tf ${inside} ET`;
  const lines = (n: number, words: string) =>
    text(each((i) => `1 0 0 1 50 ${i % 2 ? 100 : 700} Tm (${words}) Tj `, n * 30));
  /** What our own code makes of a page has no part that grows faster than the page. */
  it("of 120,000 short lines is read in its time", async () => {
    const seen = await pdfReader(pdf)(fileOf([lines(120_000, "aaaa")]));
    expect("fault" in seen ? seen : seen.pages.map((p) => p.length)).toEqual([pdf.charsMost]);
  }, 30_000);

  // What we can't make fast is another program's work. It ends with its time, and ours goes on all the while.
  it.each<[string, () => Buffer | Promise<Buffer>]>([
    ["words that never end", () => fileOf([text("(a) Tj ".repeat(6_000_000))])],
    ["lines that never end", () => fileOf([lines(1_000_000, "a")])],
    ["spaces that unpack for ever", () => bomb(1)],
    ["pages inside pages", () => nested(50_000)],
    ["nothing but the beginning", () => Buffer.from(full("%PDF-1.7\n1 0 obj\n<<", PAGE))],
    ["a list of its parts that leads round", () => round()],
  ])(
    "with %s doesn't hold us up",
    async (_, make) => {
      const file = await make();
      let last = performance.now();
      let longest = 0;
      const beat = setInterval(() => {
        const now = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
      }, 20);
      const began = performance.now();
      await pdfReader({ ...pdf, ms })(file);
      clearInterval(beat);
      expect(performance.now() - began).toBeLessThan(ms + 5 * SECOND);
      expect(longest).toBeLessThan(SECOND);
    },
    60_000,
  );
});

describe("all the terms of a site", () => {
  const look = (path: string, text: string): Look => ({
    ...{ address: `https://ornek.example/${path}`, final: `https://ornek.example/${path}` },
    ...{ at: "2026-12-25T06:00:00Z", status: 200, opened: "content", title: "Örnek", text },
    ...{ date: null, changed: null, menu: [], channels: [], films: [], unseen: [], links: [] },
    ...{ own: text.length, pictures: { silent: 0, said: [] } },
  });
  const terms = (word: string) => {
    const page = (path: string) => look(path, full(`${word} `, TEXT));
    const pages = ["yasal", "kosullar", "uyelik", "telif"].map(page);
    return { home: page(""), map: "read" as const, pages, privacy: page("gizlilik") };
  };

  it("are read by code, each page as long as we let one in", () => {
    const seen = terms("izinsiz kopya ancak içerik bilgi");
    ends(() => lineOf(seen, 100_000));
  });

  it("are held against everything a model can name in one answer", () => {
    const seen = terms("Bu sitede her şey açıktır.");
    const said = Array.from({ length: 600 }, (_, i) => ({
      ...{ kind: "copying" as const, sentence: `Örnek cümle ${i} burada durmaz.` },
    }));
    ends(() => lineWith(seen, said));
  });
});

describe("a page", () => {
  it.each<[string, () => string]>([
    // 330,000 of them. One call of push() takes about 120,000.
    ["more things side by side than one call can take", () => full("<li>", PAGE / 4)],
    ["links and nothing else", () => each((i) => `<a href="/yasal-${i}">yasal</a>`, PAGE)],
    ["links inside links", () => full('<a href="/yasal"><object>', PAGE / 20)],
    ["menus inside menus", () => full('<div class="menu">', PAGE / 20)],
    ["boxes that wait inside boxes that wait", () => full('<div class="skeleton">', PAGE / 20)],
    ["headlines inside headlines", () => full("<h1><div>", PAGE / 20)],
    ["one link as long as the page", () => `${full("-1", PAGE, '<a href="/')}x">yasal</a>`],
    ["backslashes", () => full("\\", PAGE)],
    ["a style that never ends", () => `${full("background:", PAGE, '<div style="')}">`],
    [
      "a picture behind it that never ends",
      () => `${full(" ", PAGE, '<div style="background:url(')}">`,
    ],
    ["words in braces that never end", () => full("{{a", PAGE)],
    ["spaces", () => `${full(" ", PAGE)}x`],
    ["the address of a film that never ends", () => full('"/a', PAGE)],
  ])(
    "%s",
    (_, text) => {
      const html = text();
      ends(() => lookAt(html, AT), LONG);
      ends(() => termsLinksIn(html, AT), LONG);
    },
    60_000,
  );
});

describe("what we can't make fast", () => {
  it("is stopped: a page whose own parser takes too long", () => {
    const html = each((i) => `<p><font a=${i}>`, PAGE);
    const began = performance.now();
    expect(() => within(SECOND, () => lookAt(html, AT))).toThrow(TooLong);
    expect(performance.now() - began).toBeLessThan(5 * SECOND);
  });

  it("gives back what comes in time, and passes on a fault as it is", () => {
    expect(within(SECOND, () => 7)).toBe(7);
    const fault = new RangeError("too many");
    expect(() =>
      within(SECOND, () => {
        throw fault;
      }),
    ).toThrow(fault);
  });
});
