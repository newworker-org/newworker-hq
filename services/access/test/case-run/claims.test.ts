// What a researcher hands in, piece by piece (src/case-run/claims.ts). Pure: the pages stand here.

import { describe, expect, it } from "vitest";
import { type ClaimsJob, claimsWork } from "../../src/case-run/claims.js";
import type { LeftOut, PageSeen, Said } from "../../src/case-run/talk.js";
import { claimsFaults, claimsFile } from "../../src/customer/forms.js";
import { version } from "../customer/sample.js";

const page = (n: number, more: Partial<PageSeen> = {}): PageSeen => ({
  ...{ n, id: `id-${n}`, address: `https://ornek-ambalaj.example/${n}`, opened: "content" },
  ...{ title: `Sayfa ${n}`, day: "2026-12-02", at: `2026-12-25T10:0${n}:00Z` },
  ...{ own: 900, ...more },
});
const WORDS: Record<string, string[]> = {
  "id-1": [
    "Hakkımızda",
    "Örnek Holding çatısı altında\n“cam kavanoz” – üretiyoruz.",
    "https://ornek-ambalaj.example/basin",
  ],
  "id-2": ["Haber", "Örnek Ambalaj, 1 Aralık itibarıyla fiyatlarını yüzde 12 artırdı."],
};
const PAGES = [
  page(1),
  page(2),
  page(3, { opened: "refused", title: null, day: null }),
  page(4, { opened: "shut", title: null }),
];
const clock = { now: () => new Date("2026-12-25T10:30:00Z") };

/** Claims the case has already, each by its number with its question. */
const before = (...these: (readonly [number, string])[]) =>
  new Map(
    these.map(([no, question]) => [no, { question, mark: "sourced", absent: false } as const]),
  );
/** A talk that hands in one piece after the other, as the loop does it. */
function talk(pages = PAGES, more: Partial<ClaimsJob> = {}) {
  const work = claimsWork({
    ...{ version: version(), stage: "card", depth: "quick", mode: "list", clock },
    ...{ case: "https://ornek-ambalaj.example", by: { agent: "researcher", model: "ornek-model" } },
    ...{ before: new Map(), has: new Set(), said: new Set(), absentNeeds: 600 },
    ...{ people: [], company: ["Örnek Ambalaj"] },
    words: async (p) => WORDS[p.id] ?? [],
    ...more,
  });
  const so = { took: [] as unknown[], refused: [] as string[], left: [] as LeftOut[], lookups: 5 };
  const orderedAt = "2026-12-25T10:00:00Z";
  const now = () => ({ ...so, orderedAt, pages: new Map(pages.map((p) => [p.n, p])) });
  return {
    still: () => work.still(now()),
    async hand(input: unknown) {
      const answer = await work.take(input, now());
      const said: Said = answer.said;
      if (said.took !== undefined) so.took.push(said.took);
      so.refused.push(...(said.refused ?? []));
      so.left.push(...(said.left ?? []));
      return { ...answer, text: said.text ?? "" };
    },
  };
}
const OWNER = {
  ...{ key: "a", question: "owner", mark: "sourced", page: 1, value: "Örnek Holding" },
  text: "Örnek Ambalaj cam kavanoz üretiyor ve Örnek Holding'e ait.",
  quote: 'Örnek Holding çatısı altında "cam kavanoz" - üretiyoruz.',
};
const RISE = {
  ...{ key: "b", question: "changed", mark: "sourced", page: 2 },
  ...{ event: "price_rise", happened_on: "2026-12-01", text: "Fiyatlarına yüzde 12 zam yaptı." },
  quote: "1 Aralık itibarıyla fiyatlarını yüzde 12 artırdı",
};
const BUYER = {
  ...{ key: "c", question: "buyer", mark: "unknown", looked_at: [1, 3] },
  ...{ text: "Satışı kimin yürüttüğü bulunamadı.", searched: ["örnek ambalaj satış müdürü"] },
};
const TROUBLE = {
  ...{ key: "d", question: "trouble", mark: "sourced", absent: true, value: "no" },
  ...{ text: "Bu sayfada iflas kaydı yok.", looked_at: [2] },
};
const ANSWERS = {
  signals: [
    { signal: "steady", answer: "full", claims: ["d"], why: "Evet: kayıt yok." },
    { signal: "recent_change", answer: "full", claims: ["b"], why: "Evet: zam yaptı." },
  ],
  stops: [
    { rule: "bankrupt", answer: "no", claims: ["d"], why: "Hayır: kayıt yok." },
    { rule: "nothing_new", answer: "no", claims: ["b"], why: "Hayır: zam yeni." },
  ],
};

describe("a piece of a researcher's work", () => {
  it("of a file names the page of the file on which its quote stands", async () => {
    const at = "https://ornek-ambalaj.example/basin/bulten.pdf";
    const file = page(1, { address: at });
    const words = async () => [
      "Basın bülteni\fÖrnek Holding çatısı\faltında üretiyoruz.",
      "bulten",
    ];
    const of = async (quote: string) => {
      const { said, text } = await talk([file], { words }).hand({ claims: [{ ...OWNER, quote }] });
      const took = said.took as { claims: { source: { address: string } }[] } | undefined;
      return took?.claims[0]?.source.address ?? text;
    };
    expect(await of("altında üretiyoruz")).toBe(`${at}#page=3`);
    expect(await of("Örnek Holding çatısı altında")).toBe(`${at}#page=2`);
    expect(await of("Örnek Holding'in altında")).toMatch(/does not say this/);
  });

  it("takes a claim by the number of its page: address, title, day and hour are the page's", async () => {
    const t = talk();
    const { said, text } = await t.hand({ claims: [OWNER, BUYER] });
    expect(text).toMatch(/^Taken: a, c\./);
    const { claims } = said.took as { claims: unknown[] };
    expect(claims[0]).toMatchObject({
      source: { address: "https://ornek-ambalaj.example/1", title: "Sayfa 1", date: "2026-12-02" },
      ...{ read_at: "2026-12-25T10:01:00Z", quote: OWNER.quote },
    });
    expect(claims[0]).not.toHaveProperty("page");
    expect(claims[1]).toMatchObject({
      looked_at: [
        { address: "https://ornek-ambalaj.example/1", opened: "content" },
        { address: "https://ornek-ambalaj.example/3", opened: "refused" },
      ],
      read_at: "2026-12-25T10:03:00Z",
    });
  });

  it.each<[string, object, RegExp]>([
    [
      "words that don't stand on the page",
      { quote: "Örnek Holding şemsiyesi altında" },
      /page 1 does not say this/,
    ],
    ["a page it never opened", { page: 9 }, /there is no page 9/],
    ["a page that refused", { page: 3 }, /page 3 did not open/],
    ["no page at all", { page: undefined }, /needs page and quote/],
    ["a question that is none", { question: "x" }, /no question "x"/],
    ["an event without a day", { event: "price_rise" }, /an event needs its day/],
    ["a field nobody knows", { colour: "blue" }, /colour/],
    [
      "nothing seen where a page did not open",
      { absent: true, quote: undefined, looked_at: [1, 3] },
      /unknown, not absent/,
    ],
  ])("refuses %s, says why, and takes the rest", async (_, change, why) => {
    const { said, text } = await talk().hand({ claims: [{ ...OWNER, ...change }, RISE] });
    expect(text).toMatch(why);
    expect(text).toMatch(/^Taken: b\./);
    expect(said.refused).toEqual(["claim a"]);
  });
  it("finds a link's address on the page, and doesn't mind other quotation marks, dashes and line breaks", async () => {
    const link = { ...OWNER, key: "l", quote: "https://ornek-ambalaj.example/basin" };
    expect((await talk().hand({ claims: [OWNER, link] })).said.refused).toBeUndefined();
  });
  it("says a day of the page only when it has one, and names a page without a title by its site", async () => {
    const bare = [page(1, { title: null, day: null })];
    const { said } = await talk(bare).hand({ claims: [OWNER] });
    expect(said.took).toMatchObject({
      claims: [{ source: { title: "ornek-ambalaj.example", date: null } }],
    });
  });

  it("leaves a claim out that was refused twice, and says that it won't look at it again", async () => {
    const t = talk();
    const bad = { ...OWNER, quote: "yok böyle bir söz" };
    await t.hand({ claims: [bad] });
    expect((await t.hand({ claims: [bad] })).text).toMatch(/a: .*Refused twice, so it is left out/);
    expect((await t.hand({ claims: [OWNER] })).text).toMatch(/a: it was refused twice/);
  });

  it("takes an answer only on claims that were taken", async () => {
    const t = talk();
    expect((await t.hand(ANSWERS)).text).toMatch(/signal steady: there is no claim "d"/);
    expect((await t.hand({ claims: [RISE, TROUBLE], ...ANSWERS })).text).toMatch(
      /^Taken: b, d, signal steady, signal recent_change, stop bankrupt, stop nothing_new\./,
    );
  });
  it("refuses a tie to a claim that isn't there, and takes one to a claim of the case by its number", async () => {
    const guess = {
      key: "g",
      question: "owner",
      mark: "guess",
      text: "Belki.",
      basis: "Öyle duruyor.",
    };
    const ties = [
      { from: "g", to: "a", kind: "rests_on" },
      { from: "g", to: "z", kind: "rests_on" },
      { from: "g", to: 4, kind: "corrects" },
    ];
    const t = talk(PAGES, { before: before([4, "owner"]) });
    const { said, text } = await t.hand({ claims: [OWNER, guess], ties });
    expect(text).toMatch(/there is no claim "z"/);
    expect((said.took as { ties: unknown[] }).ties).toEqual([ties[0], ties[2]]);
  });
  it("doesn't believe a page with a few words of its own that something is missing, and still quotes it", async () => {
    const t = talk([page(1, { own: 599 }), page(2, { own: 600 })]);
    const nothing = { ...TROUBLE, looked_at: [1, 2] };
    const { said, text } = await t.hand({ claims: [OWNER, nothing] });
    expect(text).toMatch(/^Taken: a\./);
    expect(text).toMatch(/d: page 1 has only 599 letters of its own.*Write unknown, not absent/);
    expect(said.refused).toEqual(["claim d"]);
    expect((await t.hand({ claims: [TROUBLE] })).text).toMatch(/^Taken: d\./);
  });
  it("takes no identity number, also not a part of one, wherever it was read", async () => {
    for (const text of ["Sahibi Örnek Kişi, 12*******46.", "Sahibi Örnek Kişi (10000000146)."]) {
      const { said, text: told } = await talk().hand({ claims: [{ ...OWNER, text }] });
      expect(said.took).toBeUndefined();
      expect(told).toMatch(/a: leave the identity number out/);
    }
  });

  it("says it when it can't read a piece at all", async () => {
    const { said, text } = await talk().hand({ claims: "a, b" });
    expect(text).toMatch(/^Nothing was taken\./);
    expect(said.failed).toBe(true);
  });
});

describe("the whole of it", () => {
  const NAME = "Örnek Kişioğlu";
  const HEAD = {
    ...{ key: "c", question: "buyer", mark: "sourced", about_person: "p1", page: 5, value: NAME },
    ...{ text: `Satışı ${NAME} yürütüyor.`, quote: "Satış müdürü oldu" },
  };
  const SAYS = [...PAGES, page(5, { title: `${NAME} göreve başladı` })];
  const words = async (p: PageSeen) =>
    p.id === "id-5" ? ["Satış müdürü oldu", "Yeni tesis açıldı"] : (WORDS[p.id] ?? []);
  const NEWS = {
    ...{ key: "n", question: "owner", mark: "sourced", page: 5 },
    ...{ text: "Yeni bir tesis açtı.", quote: "Yeni tesis açıldı" },
  };
  const labels = ({ file }: { file?: unknown }) =>
    Object.fromEntries(claimsFile.parse(file).claims.map((c) => [c.key, c.about_person ?? null]));

  it("gives a claim with a person's name their label, whichever of the two came first", async () => {
    const t = talk(SAYS, { words });
    expect((await t.hand({ claims: [NEWS, RISE] })).said.refused).toBeUndefined();
    const answer = await t.hand({ claims: [HEAD, TROUBLE], ...ANSWERS, done: true });
    expect(labels(answer)).toEqual({ n: "p1", b: null, c: "p1", d: null });
    expect(claimsFaults(claimsFile.parse(answer.file), version(), new Set())).toEqual([]);
  });

  it("knows the people the case named before, and never takes the brand's own name for one", async () => {
    const people = [{ label: "p4", name: NAME }];
    const all = { claims: [NEWS, RISE, BUYER, TROUBLE], ...ANSWERS, done: true };
    expect(labels(await talk(SAYS, { words, people }).hand(all))).toMatchObject({ n: "p4" });
    const company = [NAME];
    expect(labels(await talk(SAYS, { words, people, company }).hand(all))).toMatchObject({
      n: null,
    });
  });

  const all = { claims: [OWNER, RISE, BUYER, TROUBLE], ...ANSWERS };

  it("a page that gives orders is reported by its number, and kept by its address", async () => {
    const t = talk();
    const { said, text } = await t.hand({ claims: [OWNER], gave_orders: [1, 9] });
    expect(said.gaveOrders).toEqual(["https://ornek-ambalaj.example/1"]);
    expect(text).toContain("- gave_orders: there is no page 9 in this talk");
    expect(said.refused).toBeUndefined();
  });

  it("becomes a claims/1 file that holds", async () => {
    const t = talk();
    const { file, said } = await t.hand({ ...all, done: true, note: "Sayfa 3 bizi almadı." });
    expect(said.note).toBe("Sayfa 3 bizi almadı.");
    const read = claimsFile.parse(file);
    expect(claimsFaults(read, version(), new Set())).toEqual([]);
    expect(read).toMatchObject({
      ...{ case: "https://ornek-ambalaj.example", stage: "card", depth: "quick" },
      ...{ by: { agent: "researcher", model: "ornek-model" } },
      work: {
        started_at: "2026-12-25T10:00:00Z",
        ended_at: "2026-12-25T10:30:00.000Z",
        lookups: 5,
      },
    });
    expect(read.claims.map((c) => c.key)).toEqual(["a", "b", "c", "d"]);
  });
  it("holds a claim handed in again once, as it was said last", async () => {
    const t = talk();
    await t.hand(all);
    await t.hand({ claims: [{ ...OWNER, value: "Örnek Grup" }] });
    const read = claimsFile.parse((await t.hand({ done: true })).file);
    expect(read.claims.filter((c) => c.key === "a")).toMatchObject([{ value: "Örnek Grup" }]);
    expect(read.signals).toHaveLength(2);
  });
  it("says once what is still open, then fills it with an unknown that says nobody looked", async () => {
    const t = talk();
    await t.hand({ claims: [RISE] });
    expect(t.still()).toBe("Must questions without a claim: owner, buyer, trouble.");
    const first = await t.hand({ done: true });
    expect(first.file).toBeUndefined();
    expect(first.text).toMatch(/owner, buyer, trouble/);
    expect(first.text).toMatch(/signal steady/);
    const read = claimsFile.parse((await t.hand({ done: true })).file);
    expect(claimsFaults(read, version(), new Set())).toEqual([]);
    expect(read.claims.find((c) => c.question === "owner")).toMatchObject({
      ...{ mark: "unknown", text: "Bu soruya bakılmadı." },
      looked_at: [{ address: "https://ornek-ambalaj.example/4", opened: "refused" }],
    });
  });
  it("turns the question of a claim it left out into an unknown that says why", async () => {
    const t = talk();
    const bad = { ...OWNER, quote: "yok böyle bir söz" };
    await t.hand({ ...all, claims: [bad, RISE, BUYER, TROUBLE] });
    await t.hand({ claims: [bad] });
    await t.hand({ done: true });
    const read = claimsFile.parse((await t.hand({ done: true })).file);
    expect(read.claims.find((c) => c.question === "owner")).toMatchObject({
      ...{ mark: "unknown", text: "Bulduğumuz cevabı sayfasında doğrulayamadık." },
      looked_at: [{ address: "https://ornek-ambalaj.example/1", opened: "content" }],
    });
  });
  it("asks nothing that the case has an answer to already", async () => {
    const questions = ["owner", "buyer", "trouble", "changed"];
    const t = talk(PAGES, {
      ...{
        before: before(...questions.map((q, i) => [i + 1, q] as const)),
        has: new Set(questions),
      },
      said: new Set(["steady", "bankrupt", "nothing_new"]),
    });
    expect(t.still()).toBe("Every must question has a claim.");
    expect((await t.hand({ done: true })).text).toMatch(
      /nothing was said to signal recent_change\./,
    );
    // It looked again and has nothing to add. The case keeps what it has.
    expect((await t.hand({ done: true })).file).toMatchObject({ claims: [], ties: [] });
  });
  it("asks in a repair for what fell and nothing else, and says of what stays open that it wasn't proven", async () => {
    const t = talk(PAGES, {
      before: before([1, "owner"], [2, "trouble"], [3, "changed"]),
      said: new Set(["steady", "recent_change", "bankrupt", "nothing_new"]),
      only: { questions: new Set(["trouble"]), answers: new Set(["steady", "bankrupt"]) },
    });
    expect(t.still()).toBe("Must questions without a claim: trouble.");
    expect((await t.hand({ done: true })).text).toMatch(
      /nothing was said to question trouble, signal steady, stop bankrupt\./,
    );
    const read = claimsFile.parse((await t.hand({ done: true })).file);
    expect(read.claims).toMatchObject([
      {
        question: "trouble",
        mark: "unknown",
        text: "Bulduğumuz cevabı sayfasında doğrulayamadık.",
      },
    ]);
  });
  it("is no file when no page was opened", async () => {
    const t = talk([]);
    await t.hand({ done: true });
    const { file, text } = await t.hand({ done: true });
    expect(file).toBeUndefined();
    expect(text).toMatch(/no page/i);
  });
});
