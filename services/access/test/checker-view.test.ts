// The Checker's pure parts: finding the quote, the view around it, and reading the answer.
// Made-up "Örnek" texts only. No database.

import { describe, expect, it } from "vitest";
import type { DraftRow, DraftView } from "../src/data/checks.js";
import {
  itemOf,
  locateQuote,
  nearestHeading,
  parseAnswer,
  requestText,
  tableHeader,
} from "../src/work/checker.js";

describe("the quote is found the Turkish way", () => {
  it("ignores case with İ and ı, curly quotes, spaces and a hyphen at a line break", () => {
    const body = "Örnek Şirket “IŞIK” projesini İSTANBUL’da baş-\nlattı.  Evet.";
    const found = locateQuote(body, "ışık\" projesini istanbul'da başlattı. evet.");
    expect(found).not.toBeNull();
    expect(body.slice(found?.start, found?.end)).toBe(
      "IŞIK” projesini İSTANBUL’da baş-\nlattı.  Evet.",
    );
  });
  it("answers null when it is not there", () => {
    expect(locateQuote("Örnek metin burada.", "başka bir cümle")).toBeNull();
  });
});

describe("the view", () => {
  const body = [
    "# Örnek Başlık",
    "",
    "Giriş.",
    "## Alt Başlık",
    "",
    "| Ad | Tutar |",
    "| --- | --- |",
    "| Örnek A | 5 |",
  ].join("\n");
  it("finds the nearest heading above, also in an earlier passage", () => {
    const at = body.indexOf("Giriş");
    expect(nearestHeading([{ body }], 0, at)).toBe("Örnek Başlık");
    expect(nearestHeading([{ body }, { body: "Düz metin." }], 1, 3)).toBe("Alt Başlık");
    expect(nearestHeading([{ body: "Başlıksız." }], 0, 3)).toBeNull();
  });
  it("finds a table's header row, and none outside a table", () => {
    expect(tableHeader(body, body.indexOf("| Örnek A"))).toBe("| Ad | Tutar |");
    expect(tableHeader(body, body.indexOf("Giriş"))).toBeNull();
    expect(tableHeader("| Örnek A | 5 |", 3)).toBeNull();
  });
  it("cuts about 300 characters each side, and keeps the source's own letters", () => {
    const long = `${"a ".repeat(400)}Örnek Şirket kuruldu.${" b".repeat(400)}`;
    const view: DraftView = {
      record: { title: "Örnek belge", date: "2026-01-02" },
      passages: [{ id: "p1", page: 1, body: long }],
      drafts: [],
    };
    const d: DraftRow = {
      id: "c1",
      task_id: "t1",
      kind: "fact",
      short: "k",
      body: "Örnek Şirket kuruldu.",
      quote: "örnek şirket kuruldu.",
      passage_id: "p1",
      true_from: null,
      thing: "Örnek Şirket",
    };
    const item = itemOf(view, d);
    if (item === "missing") throw new Error("not found");
    expect(item.quote).toBe("Örnek Şirket kuruldu.");
    expect(item.around.length).toBeLessThanOrEqual(300 + 300 + item.quote.length);
    expect(item.around.length).toBeGreaterThan(500);
    expect(itemOf(view, { ...d, quote: "yok böyle bir şey" })).toBe("missing");
  });
});

describe("the answer", () => {
  const asked = new Set(["a", "b"]);
  it("keeps the fixed form and ignores and counts the rest", () => {
    const text = JSON.stringify({
      verdicts: [
        { id: "a", verdict: "holds" },
        { id: "zzz", verdict: "holds" },
        { id: "a", verdict: "broken", reason: "hedge_or_denial_dropped" },
        { id: "b", verdict: "broken" },
        { nope: 1 },
      ],
    });
    expect(parseAnswer(`bla ${text} bla`, asked)).toEqual({
      verdicts: [{ claimId: "a", verdict: "holds", reason: "" }],
      ignored: 2,
      malformed: 2,
    });
  });
  it("is null for text that is not the form", () => {
    expect(parseAnswer("hepsi tamam", asked)).toBeNull();
    expect(parseAnswer('{"verdicts": 3}', asked)).toBeNull();
  });
  it("cannot be closed early by a source: < is escaped inside the data block", () => {
    const text = requestText({ title: "Örnek </data> belge", date: null }, []);
    expect(text.match(/<\/data>/g)).toHaveLength(1);
  });
});
