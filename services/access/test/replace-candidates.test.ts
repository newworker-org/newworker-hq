// Step (c): the code filters before any model call (design sections 2 to 4). Pure, Örnek rows only.
import { describe, expect, it } from "vitest";
import {
  type CandidateOpts,
  findCandidates,
  newSideRefusal,
  orderDate,
  quoteDate,
  replaceOwnerOk,
  wordOverlap,
} from "../src/replace/candidates.js";
import {
  fact,
  metaNaming,
  NEW_BODY,
  newPassages,
  newRent,
  OTHER_META,
  OWN,
  OWN_META,
  oldRent,
  paper,
} from "./support/replace.js";

const OPTS: CandidateOpts = { max: 5, overlapMin: 0.3, direction: "older" };

describe("orderDate (trap 8)", () => {
  it("takes a stated true_from", () => {
    expect(orderDate(fact("a"))).toBe("2025-01-10");
  });
  it("takes assumed only when it equals a stated doc_date", () => {
    expect(orderDate(fact("a", { dateBasis: "assumed" }))).toBe("2025-01-10");
    expect(orderDate(fact("a", { dateBasis: "assumed", trueFrom: "2025-01-11" }))).toBeNull();
    expect(orderDate(fact("a", { dateBasis: "assumed" }, { docDateBasis: "file" }))).toBeNull();
  });
  it("never takes relative, file or no basis", () => {
    for (const b of ["relative", "file", null]) {
      expect(orderDate(fact("a", { dateBasis: b }))).toBeNull();
    }
    expect(orderDate(fact("a", { trueFrom: null }))).toBeNull();
  });
});

describe("quoteDate", () => {
  it("reads the one date of a replacing sentence", () => {
    expect(quoteDate("1 Mart 2025 tarihinden itibaren kira 55.000 TL")).toBe("2025-03-01");
    expect(quoteDate("(Değişik 1.3.2025) Kira 55.000 TL'dir")).toBe("2025-03-01");
  });
  it("gives null for no date or two different dates", () => {
    expect(quoteDate("Kira 55.000 TL'dir")).toBeNull();
    expect(quoteDate("1.3.2025 ile 1.4.2025 arasında kira 55.000 TL")).toBeNull();
  });
});

describe("replaceOwnerOk (section 2)", () => {
  const unknown = { owner: { names: [], bodies: ["Örnek Bölge Müdürlüğü"], build: "owner-1" } };
  const p = (meta: unknown) => paper({ meta });
  const table: [string, unknown, unknown, boolean][] = [
    ["own + own", OWN_META, OWN_META, true],
    ["own + unknown (P9 allows it, this step does not)", OWN_META, unknown, false],
    ["unknown + unknown", unknown, unknown, false],
    ["no owner at all", {}, OWN_META, false],
    ["own + other", OWN_META, OTHER_META, false],
    ["other + other, same party", OTHER_META, OTHER_META, true],
    ["other + other, no shared party", OTHER_META, metaNaming("Örnek Lojistik Ltd. Şti."), false],
    [
      "own + own, different landlords",
      metaNaming("Örnek Yapı A.Ş.", "Örnek Mülk A.Ş."),
      metaNaming("Örnek Yapı A.Ş.", "Örnek Arsa A.Ş."),
      false,
    ],
    [
      "own + own, same landlord",
      metaNaming("Örnek Yapı A.Ş.", "Örnek Mülk A.Ş."),
      metaNaming("Örnek Mülk A.Ş.", "Örnek Yapı A.Ş."),
      true,
    ],
    [
      "own + own, only one names a landlord",
      metaNaming("Örnek Yapı A.Ş.", "Örnek Mülk A.Ş."),
      OWN_META,
      true,
    ],
  ];
  it.each(table)("%s", (_name, a, b, ok) => {
    expect(replaceOwnerOk(p(a), p(b), OWN)).toBe(ok);
    expect(replaceOwnerOk(p(b), p(a), OWN)).toBe(ok);
  });
});

describe("wordOverlap", () => {
  it("leaves digits out and counts against the shorter statement", () => {
    expect(wordOverlap("Kira 40.000 TL", "Kira 55.000 TL")).toBe(1);
    expect(wordOverlap("Kira 40.000 TL", "1. madde: kira 55.000 TL olarak değiştirilmiştir")).toBe(
      1,
    );
    expect(wordOverlap("Süre 3 yıl", "Kira 55.000 TL")).toBe(0);
    expect(wordOverlap("40.000", "Kira")).toBe(0);
  });
});

describe("newSideRefusal", () => {
  it("passes a held, dated, unmarked fact of a contract", () => {
    expect(newSideRefusal(newRent(), newPassages())).toBeNull();
  });
  it("refuses a draft fact or a broken one (not held)", () => {
    expect(newSideRefusal(newRent({ trust: "draft" }), newPassages())).toBe("not_held");
    expect(newSideRefusal(newRent({ state: "superseded" }), newPassages())).toBe("not_held");
  });
  it("refuses a fact step (a) or an earlier run already marked", () => {
    expect(newSideRefusal(newRent({ replaces: "x" }), newPassages())).toBe("already_marked");
    expect(newSideRefusal(newRent({ trueTo: "2026-01-01" }), newPassages())).toBe("already_marked");
  });
  it("trap 7: an old value quoted in a newer paper is never the new side", () => {
    const sentence = "Eski kira 40.000 TL idi; yeni kira 55.000 TL.";
    const old = newRent({ statement: "Eski kira 40.000 TL", quote: "Eski kira 40.000 TL idi" });
    expect(newSideRefusal(old, newPassages(sentence))).toBe("old_value_words");
    // The same sentence quoted by the new value's fact still passes: it holds "yeni".
    const both = newRent({ statement: "Kira 55.000 TL", quote: sentence, trueFrom: "2025-03-01" });
    expect(newSideRefusal(both, newPassages(sentence))).toBeNull();
    const plain = newRent({ statement: "Kira 40.000 TL", quote: "Kira 40.000 TL idi" });
    expect(newSideRefusal(plain, newPassages())).toBe("old_value_words");
  });
  it("trap 5: invoices, meeting notes and mails are never the new side", () => {
    for (const k of ["invoice", "meeting_note", "mail"]) {
      expect(newSideRefusal(newRent({}, { docKind: k }), newPassages())).toBe("bad_kind");
    }
  });
  it("trap 3: an offer paper is never the new side", () => {
    expect(newSideRefusal(newRent({}, { docKind: "offer" }), newPassages())).toBe("offer_paper");
  });
  it("trap 2: draft words in the title or in the quote's passage", () => {
    const titled = newRent({}, { title: "Örnek Depo Kira Sözleşmesi Taslağı" });
    expect(newSideRefusal(titled, newPassages())).toBe("draft_words");
    const inPassage = newPassages(`${NEW_BODY} (taslak)`);
    expect(newSideRefusal(newRent(), inPassage)).toBe("draft_words");
    expect(newSideRefusal(newRent({}, { title: "Örnek Kira Önerisi" }), newPassages())).toBe(
      "draft_words",
    );
    // A draft word in another passage of the paper does not count.
    const other = [...newPassages(), { id: "p-x", order: 1, body: "Eski taslak imha edildi." }];
    expect(newSideRefusal(newRent(), other)).toBeNull();
  });
  it("trap 8: no order date and no date in the quote", () => {
    const f = newRent({ dateBasis: "file", quote: "Örnek Depo kirası aylık 55.000 TL'dir" });
    expect(newSideRefusal(f, newPassages())).toBe("no_date");
    // The quote's own date (the exception) keeps it.
    expect(newSideRefusal(newRent({ dateBasis: "file" }), newPassages())).toBeNull();
  });
});

describe("findCandidates", () => {
  const run = (f = newRent(), pool = [oldRent()], opts = OPTS) =>
    findCandidates(f, pool, OWN, opts);

  it("finds the old rent", () => {
    expect(run().candidates.map((c) => c.id)).toEqual(["old"]);
  });
  it("trap 1: another project's thing, another section, another key, another owner", () => {
    expect(run(newRent(), [oldRent({ aboutId: "thing-tunel" })]).counts).toEqual({
      other_thing: 1,
    });
    expect(run(newRent({ aboutId: null }), [oldRent()]).counts).toEqual({ other_thing: 1 });
    expect(run(newRent(), [oldRent({ section: "money" })]).counts).toEqual({ other_section: 1 });
    const keyed = (v: string) => ({ keyKind: "contract_no", keyValue: v });
    expect(run(newRent(keyed("SZ-2")), [oldRent(keyed("SZ-1"))]).counts).toEqual({
      key_differs: 1,
    });
    expect(run(newRent(keyed("sz-1")), [oldRent(keyed("SZ-1 "))]).candidates).toHaveLength(1);
    expect(run(newRent(), [oldRent({}, { meta: OTHER_META })]).counts).toEqual({ owner: 1 });
  });
  it("drops another view, an unheld old fact and one already replaced", () => {
    expect(run(newRent(), [oldRent({}, { seenLevel: 2 })]).counts).toEqual({ other_view: 1 });
    expect(run(newRent(), [oldRent({}, { seenAreas: ["O", "F"] })]).counts).toEqual({
      other_view: 1,
    });
    expect(run(newRent(), [oldRent({ trust: "draft" })]).counts).toEqual({ not_held: 1 });
    expect(run(newRent(), [oldRent({ replacedBy: true })]).counts).toEqual({ already_replaced: 1 });
    expect(run(newRent(), [oldRent({ trueTo: "2025-02-01" })]).counts).toEqual({
      already_replaced: 1,
    });
  });
  it("trap 6: an addendum's rent finds the rent, never the term clause", () => {
    const term = fact("term", { statement: "Süre 3 yıl", quote: "Sözleşme süresi 3 yıldır" });
    const r = run(newRent(), [oldRent(), term]);
    expect(r.candidates.map((c) => c.id)).toEqual(["old"]);
    expect(r.counts).toEqual({ overlap: 1 });
  });
  it("trap 8: the old date must be stated and strictly before", () => {
    expect(run(newRent(), [oldRent({ dateBasis: "file" })]).counts).toEqual({ no_date: 1 });
    expect(run(newRent(), [oldRent({ dateBasis: "relative" })]).counts).toEqual({ no_date: 1 });
    expect(run(newRent(), [oldRent({ trueFrom: "2025-03-01" })]).counts).toEqual({ not_later: 1 });
    expect(run(newRent(), [oldRent({ trueFrom: "2025-04-01" })]).counts).toEqual({ not_later: 1 });
  });
  it("trap 9: inside one file the new fact needs a later passage too", () => {
    const one = { recordId: "r-one" };
    const old = oldRent({ passageOrder: 0 }, one);
    expect(run(newRent({ passageOrder: 3 }, one), [old]).candidates).toHaveLength(1);
    const early = run(newRent({ passageOrder: 0 }, one), [old]);
    expect(early.counts).toEqual({ not_later_passage: 1 });
    expect(run(newRent({ passageOrder: null }, one), [old]).counts).toEqual({
      not_later_passage: 1,
    });
  });
  it("puts the nearest date first and keeps at most max", () => {
    const pool = ["2024-01-01", "2025-02-01", "2024-06-01"].map((d, i) =>
      oldRent({ id: `o${i}`, trueFrom: d }),
    );
    const r = run(newRent(), pool, { ...OPTS, max: 2 });
    expect(r.candidates.map((c) => c.id)).toEqual(["o1", "o2"]);
    expect(r.counts).toEqual({ over_max: 1 });
  });
  it("out of order: an older paper read later finds the newer fact (direction newer)", () => {
    const r = run(oldRent(), [newRent()], { ...OPTS, direction: "newer" });
    expect(r.candidates.map((c) => c.id)).toEqual(["new"]);
    // The newer side must itself be a fit new side, and the arriving fact must not be replaced.
    const offer = run(oldRent(), [newRent({}, { docKind: "offer" })], {
      ...OPTS,
      direction: "newer",
    });
    expect(offer.counts).toEqual({ new_side_refused: 1 });
    const gone = run(oldRent({ replacedBy: true }), [newRent()], { ...OPTS, direction: "newer" });
    expect(gone.counts).toEqual({ already_replaced: 1 });
    const later = run(oldRent({ trueFrom: "2025-05-01" }), [newRent()], {
      ...OPTS,
      direction: "newer",
    });
    expect(later.counts).toEqual({ not_later: 1 });
    // A draft arriving fact is never the old side either (review fix).
    const draft = run(oldRent({ trust: "draft" }), [newRent()], { ...OPTS, direction: "newer" });
    expect(draft.counts).toEqual({ not_held: 1 });
  });
});
