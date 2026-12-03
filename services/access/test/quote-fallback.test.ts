// A20f: the quote fallback in the answer step. Pure. Made-up "Örnek" text only, fake model blocks. Each test fails
// when its rule is taken out of src/work/cited-answer.ts.

import { describe, expect, it } from "vitest";
import {
  FALLBACK_MAX_CHARS,
  numbersInQuotes,
  type ReplyBlock,
  readCited,
} from "../src/work/cited-answer.js";
import { type Citation, type SentPassage, sendPassages, sourceOf } from "../src/work/passages.js";
import { readSearchConfig } from "../src/work/search-config.js";

const BODY =
  "Örnek A.Ş. faaliyet raporu hazırlandı. Şirketin 2024 yılı satış geliri 5 milyon TL olarak gerçekleşti. Depo Örnek Sokak'ta açıldı.";
const sent = (body = BODY): SentPassage[] =>
  sendPassages([
    {
      id: "pid-1",
      recordId: "rec",
      recordTitle: "Örnek rapor.pdf",
      recordDate: null,
      body,
      anchors: ["a1"],
      score: 1,
    },
  ]);
const cite = (p: SentPassage, from: number, to: number): Citation => ({
  type: "search_result_location",
  search_result_index: p.index,
  source: sourceOf(p),
  start_block_index: from,
  end_block_index: to,
  cited_text: p.blocks.slice(from, to).join(" "),
});
const text = (t: string, citations: Citation[] | null = null): ReplyBlock => ({
  type: "text",
  text: t,
  citations,
});

const [p] = sent() as [SentPassage];
const QUOTE = p.blocks[0] as string;
const NEAR = "Örnek A.Ş. 2024 cirosu 5 milyon TL oldu.";
const on = { countRule: false, quoteFallback: true };
const off = { countRule: false };

describe("the quote fallback, off", () => {
  it("gives exactly what main gives, on a refused sentence and on a passing one", () => {
    for (const reply of [
      [text(NEAR, [cite(p, 0, 1)])],
      [text("Şirketin 2024 yılı satış geliri 5 milyon TL olarak gerçekleşti.", [cite(p, 0, 1)])],
    ]) {
      const main = readCited(reply, [p], []);
      expect(readCited(reply, [p], [], off)).toEqual(main);
      expect(readCited(reply, [p], [], { ...off, quoteFallback: false })).toEqual(main);
      expect(main.counts).not.toHaveProperty("fallback");
      expect(main.counts).not.toHaveProperty("fallback_skipped");
    }
    expect(readCited([text(NEAR, [cite(p, 0, 1)])], [p], []).known).toEqual([]);
  });
  it("is on in config/search.yaml (kept by the judge of page 20h)", () => {
    expect(readSearchConfig().quoteFallback).toBe(true);
  });
});

describe("the quote fallback, on", () => {
  it("a word of the model's own beside a right number: refused as now, and the quote becomes Known", () => {
    const r = readCited([text(NEAR, [cite(p, 0, 1)])], [p], [], on);
    expect(r.refused).toHaveLength(1);
    expect(r.refused[0]?.sentence).toBe(NEAR);
    expect(r.refused[0]?.why).toMatch(/next to/);
    expect(r.known).toHaveLength(1);
    expect(r.known[0]?.sentence).toBe(QUOTE);
    expect(r.known[0]?.quotes).toEqual([expect.objectContaining({ passage: p, text: QUOTE })]);
    expect(r.counts.fallback).toBe(1);
    expect(r.counts.known).toBe(1);
  });
  it("a number not in the quote: no fallback, nothing Known", () => {
    const r = readCited(
      [text("Örnek A.Ş. 2024 cirosu 7 milyon TL oldu.", [cite(p, 0, 1)])],
      [p],
      [],
      on,
    );
    expect(r.known).toEqual([]);
    expect(r.refused).toHaveLength(1);
    expect(r.counts.fallback).toBe(0);
    expect(r.counts.fallback_skipped).toEqual({ other_refusal: 1 });
  });
  it("a question the passages do not answer is still refused: Known stays empty", () => {
    const say = readCited([text("Dosyalar bunu söylemiyor.")], [p], [], on);
    expect(say.known).toEqual([]);
    expect(say.counts.says_files_do_not_say).toBe(true);
    expect(say.counts.fallback).toBe(0);
    // A cited sentence whose number is in no quote, with a word of its own beside it.
    const wrong = readCited(
      [
        text("Örnek A.Ş. 2025 cirosu 9 milyon TL oldu.", [cite(p, 0, 1)]),
        text("Dosyalar başka bir şey söylemiyor."),
      ],
      [p],
      [],
      on,
    );
    expect(wrong.known).toEqual([]);
    expect(wrong.counts.known).toBe(0);
  });
  it("needs every number of the sentence in the quote with the same value", () => {
    expect(numbersInQuotes(NEAR, QUOTE)).toBe(true);
    expect(numbersInQuotes("2024 cirosu 5 bin TL", QUOTE)).toBe(false);
    expect(numbersInQuotes("2023 cirosu 5 milyon TL", QUOTE)).toBe(false);
    expect(numbersInQuotes("ciro yüksek", QUOTE)).toBe(false);
  });
  it("a quote over 600 characters is skipped and counted", () => {
    const long = `Şirketin 2024 yılı satış geliri 5 milyon TL olarak gerçekleşti ve ${"bu gelir Örnek bölgesinde düzenli biçimde arttı ve ".repeat(14)}sonra durdu.`;
    expect(long.length).toBeGreaterThan(FALLBACK_MAX_CHARS);
    const [q] = sent(long) as [SentPassage];
    expect(q.blocks).toHaveLength(1);
    const r = readCited([text(NEAR, [cite(q, 0, 1)])], [q], [], on);
    expect(r.known).toEqual([]);
    expect(r.refused).toHaveLength(1);
    expect(r.counts.fallback).toBe(0);
    expect(r.counts.fallback_skipped).toEqual({ too_long: 1 });
  });
  it("the step counts carry fallback as numbers, with no text of the reply", () => {
    const r = readCited([text(NEAR, [cite(p, 0, 1)])], [p], [], on);
    const shown = JSON.stringify(r.counts);
    expect(r.counts.fallback).toBe(1);
    expect(r.counts.fallback_skipped).toEqual({});
    for (const piece of ["Örnek", "cirosu", "satış", "milyon"]) expect(shown).not.toContain(piece);
  });
});

describe("the quote fallback, an English quote and a Turkish sentence", () => {
  const [en] = sent(
    "Örnek Ltd revenue in 2024 was 5 million TRY, as the annual report of the company states.",
  ) as [SentPassage];
  const reply = [text("Örnek Ltd'nin 2024 yılı geliri 5 milyon TRY'dir.", [cite(en, 0, 1)])];

  it("on: the English quote becomes Known word for word", () => {
    const r = readCited(reply, [en], [], on);
    expect(r.refused).toHaveLength(1);
    expect(r.known.map((k) => k.sentence)).toEqual([en.blocks[0]]);
    expect(r.counts.fallback).toBe(1);
  });
  it("off: nothing is Known", () => {
    const r = readCited(reply, [en], [], off);
    expect(r.known).toEqual([]);
    expect(r.refused).toHaveLength(1);
  });
});

describe("the quote fallback, the review's guards", () => {
  const two = (a: string, b: string, aTitle = "Örnek rapor.pdf") =>
    sendPassages([
      {
        id: "pid-a",
        recordId: "ra",
        recordTitle: aTitle,
        recordDate: null,
        body: a,
        anchors: ["a1"],
        score: 1,
      },
      {
        id: "pid-b",
        recordId: "rb",
        recordTitle: "Örnek diğer.pdf",
        recordDate: null,
        body: b,
        anchors: ["b1"],
        score: 1,
      },
    ]) as [SentPassage, SentPassage];

  it("a reply that says the files do not say it gets no fallback: Known stays empty", () => {
    const r = readCited(
      [text("Dosyalar bunu söylemiyor."), text(NEAR, [cite(p, 0, 1)])],
      [p],
      [],
      on,
    );
    expect(r.known).toEqual([]);
    expect(r.refused).toHaveLength(1);
    expect(r.counts.fallback_skipped).toEqual({ says_files_do_not_say: 1 });
  });

  it("only a quote that holds a number of the sentence becomes Known", () => {
    const [a, b] = two(BODY, "Örnek Ticaret yeni deposunu Örnek Sokak üzerinde açtığını duyurdu.");
    const r = readCited([text(NEAR, [cite(a, 0, 1), cite(b, 0, 1)])], [a, b], [], on);
    expect(r.known.map((k) => k.quotes[0]?.passage.id)).toEqual(["pid-a"]);
    expect(r.counts.fallback).toBe(1);
    expect(r.counts.fallback_skipped).toEqual({ no_number_of_sentence: 1 });
  });

  it("a number found only in the passage's title, not in the quote, does not fall back", () => {
    const [a] = two(
      "Şirketin satış geliri 5 milyon TL olarak gerçekleşti ve hedefin üzerinde kaldı.",
      "Örnek Ticaret yeni deposunu açtı.",
      "Örnek A.Ş. 2024 raporu.pdf",
    );
    const r = readCited([text(NEAR, [cite(a, 0, 1)])], [a], [], on);
    expect(r.refused).toHaveLength(1);
    expect(r.known).toEqual([]);
    expect(r.counts.fallback_skipped).toEqual({ number_not_in_quote: 1 });
  });

  it("a quote already Known from an earlier block is not Known twice", () => {
    const r = readCited([text(NEAR, [cite(p, 0, 1)]), text(NEAR, [cite(p, 0, 1)])], [p], [], on);
    expect(r.known).toHaveLength(1);
    expect(r.refused).toHaveLength(2);
    expect(r.counts.fallback).toBe(1);
    expect(r.counts.fallback_skipped).toEqual({ already_known: 1 });
  });
});
