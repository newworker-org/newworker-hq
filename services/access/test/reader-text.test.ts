// The Reader's checks done by code, with no database (src/work/reader-text.ts).

import { describe, expect, it } from "vitest";
import { findAll as sharedFindAll, normal as sharedNormal } from "../src/work/quote.js";
import { checkFact, datesFor } from "../src/work/reader.js";
import {
  batches,
  dateIn,
  findAll,
  headingDate,
  isTableRow,
  missingFrom,
  normal,
} from "../src/work/reader-text.js";

describe("reader text checks", () => {
  it("Turkish letters match across case", () => {
    expect(findAll("İSTANBUL ışığı ŞİŞE ĞÜZEL", "istanbul IŞIĞI şişe ğüzel")).toHaveLength(1);
    // I and ı are different letters in Turkish: "Istanbul" does not match "İstanbul".
    expect(findAll("İstanbul", "Istanbul")).toHaveLength(0);
  });
  it("ignores spaces, curly quotes and a hyphen at a line break", () => {
    expect(normal("“Örnek”  sözleş-\n  meyi").text).toBe("örnek sözleşmeyi");
    expect(normal("a-b").text).toBe("a-b");
  });
  it("finds a quote twice, and where it is", () => {
    expect(findAll("abc def abc def", "abc def")).toHaveLength(2);
    expect(findAll("xx Örnek yy", "örnek")[0]).toEqual({ start: 3, end: 8 });
  });
  it("knows a table row", () => {
    const body = "Ad | Tutar\nÖrnek | 5";
    expect(isTableRow(body, { start: 11, end: 20 })).toBe(true);
    expect(isTableRow(body, { start: 11, end: 16 })).toBe(false);
  });
  it("numbers and months in a statement must be in the evidence", () => {
    expect(missingFrom("1.250 TL ödendi", "tutar 1250 TL")).toEqual([]);
    expect(missingFrom("2030 yılında", "2026 yılında")).toEqual(["2030"]);
    expect(missingFrom("Mart ayında", "Mart'ta")).toEqual([]);
    expect(missingFrom("Mart ayında", "Nisan'da")).toEqual(["ay 03"]);
  });
  it("reads full dates", () => {
    expect(dateIn("12 Mart 2025")).toBe("2025-03-12");
    expect(dateIn("3.4.2024")).toBe("2024-04-03");
    expect(dateIn("2025-02-30")).toBeNull();
    expect(headingDate(["Belge", "Toplantı 1 Ocak 2026", "Karar"])).toBe("2026-01-01");
  });
  it("cuts batches at page or heading borders", () => {
    const w = (n: number) => Array.from({ length: n }, () => "a").join(" ");
    const p = (page: number, context: string, n: number) => ({
      id: `${page}${context}`,
      record_id: "r",
      page,
      body: w(n),
      context,
    });
    const out = batches([p(1, "A", 2000), p(1, "A", 1500), p(1, "A", 100), p(2, "B", 100)]);
    // Size is reached inside heading A, so it closes where the page changes.
    expect(out.map((b) => b.length)).toEqual([3, 1]);
    expect(batches([p(1, "A", 100)])).toHaveLength(1);
  });

  const passage = (body: string, context: string | null = null) => ({
    id: "p1",
    record_id: "r1",
    page: 1,
    body,
    context,
  });

  it("the Reader and the Checker share one quote finder", () => {
    expect(sharedFindAll).toBe(findAll);
    expect(sharedNormal).toBe(normal);
  });

  it("a quote never starts or ends inside a word (a cut verb loses its 'not')", () => {
    const p = passage("Örnek Holding bu yıl yeni fabrika kurmayacak.");
    const cut = checkFact(
      {
        quote: "Örnek Holding bu yıl yeni fabrika kur",
        statement: "Örnek Holding fabrika kuracak.",
      },
      [p],
    );
    expect(cut).toEqual({ ok: false, why: "not_found" });
    const q = passage("Örnek B Ltd. geçen ay 150 bin TL ödeme yaptı. Sonra durdu.");
    const half = checkFact(
      { quote: "50 bin TL ödeme yaptı", statement: "Örnek B Ltd. 50 bin TL ödeme yaptı." },
      [q],
    );
    expect(half).toEqual({ ok: false, why: "not_found" });
    expect(findAll("kurmayacak", "kurma")).toHaveLength(0);
    expect(findAll("bir kur ve", "kur")).toHaveLength(1);
  });

  it("keeps the decimal mark: 12,50 is not 1.250", () => {
    expect(missingFrom("1.250 TL", "hisse başına 12,50 TL")).toEqual(["1250"]);
    expect(missingFrom("12,50 TL", "hisse başına 12,50 TL")).toEqual([]);
    expect(missingFrom("1.250 TL", "toplam 1250 TL")).toEqual([]);
    expect(missingFrom("1.250,50 TL", "toplam 1.250,50 TL")).toEqual([]);
  });

  it("a line of the body is not a heading: no numbers and no date from it", () => {
    const p = passage(
      "Teklif tutarı 750.000 TL\nÖrnek B Ltd. işi geçen hafta kabul etti ve başladı.",
      "Örnek belge",
    );
    const fact = {
      quote: "Örnek B Ltd. işi geçen hafta kabul etti",
      statement: "Örnek B Ltd. işi 750.000 TL'ye kabul etti.",
    };
    expect(checkFact(fact, [p])).toEqual({ ok: false, why: "number_or_date_not_in_quote" });
    const item = passage(
      "- Teslim tarihi 01.06.2026\nÖrnek B Ltd. işi geçen hafta kabul etti ve başladı.",
      "Örnek belge",
    );
    const ok = checkFact({ ...fact, statement: "Örnek B Ltd. işi kabul etti." }, [item]);
    if (!ok.ok) throw new Error(ok.why);
    expect(datesFor({}, ok.quote, ok.headings)).toEqual({ trueFrom: null, dateBasis: null });
  });

  it("a whole passage without its last full stop is still a whole passage", () => {
    const p = passage("Örnek A.Ş. yeni bir ofis açmayı planlıyor.");
    expect(
      checkFact(
        {
          quote: "Örnek A.Ş. yeni bir ofis açmayı planlıyor",
          statement: "Örnek A.Ş. ofis planlıyor.",
        },
        [p],
      ),
    ).toEqual({ ok: false, why: "whole_passage" });
  });

  it("a table's header row is no quote", () => {
    const p = passage("Ad | Tutar\nÖrnek A.Ş. | 500", "Örnek belge > Ad | Tutar");
    expect(checkFact({ quote: "Ad | Tutar", statement: "Ad ve tutar." }, [p])).toEqual({
      ok: false,
      why: "header_row",
    });
  });

  it("a body in decomposed form gives the right slice", () => {
    const body = "Örnek Müdür ofisini kapatmaya karar verdi ve bunu duyurdu.".normalize("NFD");
    const got = checkFact(
      {
        quote: "ofisini kapatmaya karar verdi ve bunu",
        statement: "Müdür ofisi kapatmaya karar verdi.",
      },
      [passage(body)],
    );
    if (!got.ok) throw new Error(got.why);
    expect(got.quote).toBe("ofisini kapatmaya karar verdi ve bunu");
  });
});
