// Step (c): code decides on the reply (design section 3 step 6), the nine traps of section 4.
// Pure, Örnek texts only.
import { describe, expect, it } from "vitest";
import { decide, isSeries, periodsOf } from "../src/replace/decide.js";
import type { Reply } from "../src/replace/types.js";
import { fact, NEW_BODY, NEW_QUOTE, newPassages, newRent, oldRent } from "./support/replace.js";

const reply = (over: Partial<Reply> = {}): Reply => ({
  replaces: 1,
  status: "in_force",
  scope: "yes",
  quote: NEW_QUOTE,
  ...over,
});
const refusal = (d: ReturnType<typeof decide>) => ("refused" in d ? d.refused : "mark");

describe("decide: the mark", () => {
  it("marks the named candidate with the found offsets and the close day", () => {
    const d = decide(newRent(), [oldRent()], reply(), newPassages());
    const start = NEW_BODY.indexOf("Örnek Depo kirası 1 Mart");
    expect(d).toEqual({
      mark: {
        newId: "new",
        oldId: "old",
        closeOn: "2025-03-01",
        passageId: "p-new",
        start,
        end: start + NEW_QUOTE.length,
        status: "in_force",
        scope: "yes",
      },
    });
  });
  it("names the right one of several candidates", () => {
    const other = oldRent({ id: "o2", trueFrom: "2024-01-01" });
    const d = decide(newRent(), [oldRent(), other], reply({ replaces: 2 }), newPassages());
    expect("mark" in d && d.mark.oldId).toBe("o2");
  });
});

describe("decide: the reply", () => {
  it("a reply that did not parse, or names none, writes nothing", () => {
    expect(refusal(decide(newRent(), [oldRent()], null, newPassages()))).toBe("bad_reply");
    const none = reply({ replaces: null });
    expect(refusal(decide(newRent(), [oldRent()], none, newPassages()))).toBe("none_named");
    const outside = reply({ replaces: 2 });
    expect(refusal(decide(newRent(), [oldRent()], outside, newPassages()))).toBe("bad_reply");
  });
});

describe("decide: the quote", () => {
  it("a quote not found word for word writes nothing", () => {
    const r = reply({ quote: "kira 60.000 TL olarak değiştirilmiştir" });
    expect(refusal(decide(newRent(), [oldRent()], r, newPassages()))).toBe("quote_not_found");
    const cut = reply({
      quote: "ek protokol 1. madde: Örnek Depo kirası 1 Mart 2025 tarihinden itiba",
    });
    expect(refusal(decide(newRent(), [oldRent()], cut, newPassages()))).toBe("quote_not_found");
    expect(refusal(decide(newRent(), [oldRent()], reply(), []))).toBe("quote_not_found");
  });
  it("finds it ignoring case and white space, in another passage of the paper", () => {
    const passages = [
      { id: "p-head", order: 0, body: "Örnek Depo Kira Ek Protokolü" },
      { id: "p-two", order: 1, body: NEW_BODY.replace("aylık ", "aylık\n") },
    ];
    const d = decide(
      newRent(),
      [oldRent()],
      reply({ quote: NEW_QUOTE.toLocaleUpperCase("tr") }),
      passages,
    );
    expect("mark" in d && d.mark.passageId).toBe("p-two");
  });
});

describe("decide: review fixes", () => {
  it("a quote of fewer than five words writes nothing, even when found", () => {
    const short = reply({ quote: "değiştirilmiştir" });
    const body = `${NEW_BODY} Kira değiştirilmiştir.`;
    expect(refusal(decide(newRent(), [oldRent()], short, newPassages(body)))).toBe(
      "quote_not_found",
    );
  });
  it("draft words in the new fact's passage refuse the mark (out-of-order path too)", () => {
    const d = decide(newRent(), [oldRent()], reply(), newPassages(`${NEW_BODY} (taslak)`));
    expect(refusal(d)).toBe("draft_words");
  });
  it("a new side that is not held writes nothing", () => {
    const d = decide(newRent({ trust: "draft" }), [oldRent()], reply(), newPassages());
    expect(refusal(d)).toBe("not_held");
  });
});

describe("decide: the nine traps", () => {
  it("trap 1: two projects under one company, the model says not the same scope", () => {
    const old = oldRent({ statement: "Örnek Köprü projesi bütçesi 4,2 milyon TL" });
    for (const scope of ["no", "unknown"] as const) {
      expect(refusal(decide(newRent(), [old], reply({ scope }), newPassages()))).toBe(
        "scope_not_yes",
      );
    }
  });
  it("traps 2, 3, 4 and 7: only in_force passes", () => {
    for (const status of ["draft", "offer", "plan", "old_value", "series", "other"] as const) {
      expect(refusal(decide(newRent(), [oldRent()], reply({ status }), newPassages()))).toBe(
        "status_not_in_force",
      );
    }
  });
  it("trap 4: a revised plan replaces the plan", () => {
    const body = "Yeni hedef: 2025 için Örnek Yapı hedef cirosu 2,4 milyon TL olarak güncellendi.";
    const plan = oldRent({ statement: "Hedef ciro 2 milyon TL", quote: "Hedef ciro 2 milyon TL" });
    const revised = newRent({ statement: "Yeni hedef ciro 2,4 milyon TL", quote: body });
    const d = decide(revised, [plan], reply({ quote: body }), newPassages(body));
    expect(refusal(d)).toBe("mark");
  });
  it("trap 5: monthly figures are a series, even when the model says in_force", () => {
    const jan = fact("jan", {
      statement: "Ocak 2025 elektrik faturası 12.300 TL",
      quote: "Ocak 2025 elektrik faturası tutarı 12.300 TL",
      trueFrom: "2025-02-01",
    });
    const body = "Şubat 2025 elektrik faturası tutarı 13.900 TL";
    const feb = newRent({ statement: "Şubat 2025 elektrik faturası 13.900 TL", quote: body });
    expect(refusal(decide(feb, [jan], reply({ quote: body }), newPassages(body)))).toBe("series");
  });
  it("trap 6: the addendum's clause closes the old rent on its own date", () => {
    const d = decide(newRent(), [oldRent()], reply(), newPassages());
    expect("mark" in d && [d.mark.oldId, d.mark.closeOn]).toEqual(["old", "2025-03-01"]);
  });
  it("trap 8: the paper's date never orders; the quote's own date may", () => {
    // The new fact has only a file date, and the model's sentence holds no date: no mark.
    const body = "Örnek Depo kirası aylık 55.000 TL olarak değiştirilmiştir.";
    const fileDated = newRent({ dateBasis: "file", quote: body });
    const r = reply({ quote: "Örnek Depo kirası aylık 55.000 TL olarak değiştirilmiştir" });
    expect(refusal(decide(fileDated, [oldRent()], r, newPassages(body)))).toBe("no_date");
    // The exception: the found sentence states 1 Mart 2025.
    const d = decide(newRent({ dateBasis: "file" }), [oldRent()], reply(), newPassages());
    expect("mark" in d && d.mark.closeOn).toBe("2025-03-01");
    // The old fact has no stated date either: no mark.
    const undated = oldRent({ dateBasis: "file" });
    expect(refusal(decide(newRent(), [undated], reply(), newPassages()))).toBe("not_later");
    const relative = oldRent({ dateBasis: "relative" });
    expect(refusal(decide(newRent(), [relative], reply(), newPassages()))).toBe("not_later");
  });
  it("trap 9: inside one file, a later passage and a later date", () => {
    const one = { recordId: "r-one", title: "Örnek Depo Kira Sözleşmesi" };
    const body = "§9 (Değişik 1.3.2025) Örnek Depo kirası 55.000 TL'dir.";
    const old = oldRent({ passageOrder: 1, quote: "§2 Örnek Depo kirası 40.000 TL'dir" }, one);
    const q = "(Değişik 1.3.2025) Örnek Depo kirası 55.000 TL'dir";
    const passages = [
      { id: "p-old", order: 1, body: "§2 Örnek Depo kirası 40.000 TL'dir." },
      { id: "p-new", order: 5, body },
    ];
    const at = (order: number) =>
      newRent({ passageOrder: order, quote: q, dateBasis: "file" }, one);
    const d = decide(at(5), [old], reply({ quote: q }), passages);
    expect("mark" in d && [d.mark.passageId, d.mark.closeOn]).toEqual(["p-new", "2025-03-01"]);
    // An earlier passage with a later date: no mark (passage order and date must both be later).
    expect(refusal(decide(at(0), [old], reply({ quote: q }), passages))).toBe("not_later");
    // The found sentence lies in a passage before the old fact's: no mark.
    const before = [{ id: "p-new", order: 0, body }, passages[0] as (typeof passages)[0]];
    expect(refusal(decide(at(5), [old], reply({ quote: q }), before))).toBe("not_later");
    // The quote given is the old fact's own sentence: no mark.
    const inOld = reply({ quote: "Örnek Depo kirası 40.000 TL'dir" });
    expect(refusal(decide(at(5), [old], inOld, passages))).toBe("quote_in_old");
  });
});

describe("decide: the date rule", () => {
  it("the old date must be strictly before the close day", () => {
    const same = oldRent({ trueFrom: "2025-03-01" });
    expect(refusal(decide(newRent(), [same], reply(), newPassages()))).toBe("not_later");
    const after = oldRent({ trueFrom: "2025-03-02" });
    expect(refusal(decide(newRent(), [after], reply(), newPassages()))).toBe("period");
    expect(refusal(decide(newRent(), [oldRent()], reply(), newPassages()))).toBe("mark");
  });
  it("the close day is never before the old fact's true_from, on any basis", () => {
    const relative = oldRent({ trueFrom: "2025-06-01", dateBasis: "relative" });
    expect(refusal(decide(newRent(), [relative], reply(), newPassages()))).toBe("period");
  });
  it("the new fact's order date wins over a date in the quote", () => {
    const d = decide(newRent({ trueFrom: "2025-02-20" }), [oldRent()], reply(), newPassages());
    expect("mark" in d && d.mark.closeOn).toBe("2025-02-20");
  });
});

describe("periods (trap 5 guard)", () => {
  it("reads months, quarters and years, not start dates", () => {
    expect([...periodsOf("Ocak 2025 elektrik faturası 12.300 TL")]).toEqual(["m01-2025"]);
    expect([...periodsOf("2024 yılı cirosu")]).toEqual(["y2024"]);
    expect([...periodsOf("1. çeyrek satışları")]).toEqual(["q1"]);
    expect([...periodsOf("1 Mart 2025 tarihinden itibaren kira 55.000 TL")]).toEqual([]);
    expect([...periodsOf("Mart 2025'ten itibaren kira 55.000 TL")]).toEqual([]);
    expect([...periodsOf("Kira 55.000 TL'dir")]).toEqual([]);
  });
  it("is a series only when both name a period and they differ", () => {
    const f = (s: string) => fact("x", { statement: s, quote: s });
    expect(isSeries(f("Ocak 2025 faturası 12.300 TL"), f("Şubat 2025 faturası 13.900 TL"))).toBe(
      true,
    );
    expect(isSeries(f("Ocak 2025 faturası 12.300 TL"), f("Ocak 2025 faturası 12.900 TL"))).toBe(
      false,
    );
    expect(isSeries(f("Kira 40.000 TL"), f("Şubat 2025 kirası 55.000 TL"))).toBe(false);
  });
});
