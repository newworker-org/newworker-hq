// The Reader's checks done by code, with no database (src/work/reader-text.ts).

import { describe, expect, it } from "vitest";
import { findAll as sharedFindAll, normal as sharedNormal } from "../src/work/quote.js";
import { checkFact, datesFor, nameIsInText } from "../src/work/reader.js";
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
    expect(findAll("xx Örnek yy", "örnek")[0]).toEqual({ start: 3, end: 8, text: "Örnek" });
  });
  it("knows a table row", () => {
    const body = "Ad | Tutar\nÖrnek | 5";
    expect(isTableRow(body, { start: 11, end: 20, text: "" })).toBe(true);
    expect(isTableRow(body, { start: 11, end: 16, text: "" })).toBe(false);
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

  it("a whole passage of several sentences is no quote, even without its last full stop", () => {
    const p = passage("Örnek A.Ş. yeni bir ofis açmayı planlıyor. Müdür bunu dün duyurdu.");
    const whole = checkFact(
      {
        quote: "Örnek A.Ş. yeni bir ofis açmayı planlıyor. Müdür bunu dün duyurdu",
        statement: "Örnek A.Ş. ofis planlıyor.",
      },
      [p],
    );
    expect(whole).toEqual({ ok: false, why: "whole_passage" });
    const nearly = checkFact(
      {
        quote: "Örnek A.Ş. yeni bir ofis açmayı planlıyor. Müdür bunu dün",
        statement: "Örnek A.Ş. ofis planlıyor.",
      },
      [p],
    );
    expect(nearly).toEqual({ ok: false, why: "whole_passage" });
  });

  it("a one-sentence note quoted whole is a fact, and is kept", () => {
    const p = passage("Örnek Kişi ay sonunda Örnek A.Ş. ekibinden ayrılıyor.");
    const got = checkFact(
      {
        quote: "Örnek Kişi ay sonunda Örnek A.Ş. ekibinden ayrılıyor",
        statement: "Örnek Kişi ay sonunda ayrılıyor.",
      },
      [p],
    );
    expect(got.ok).toBe(true);
  });

  it("a cut next to a number's mark or sign is not a word border", () => {
    const one = passage("toplam 1.250.000 TL ödeme yaptı. Sonra durdu.");
    expect(
      checkFact({ quote: "250.000 TL ödeme yaptı", statement: "250.000 TL ödeme yaptı." }, [one]),
    ).toEqual({ ok: false, why: "not_found" });
    const two = passage("pay başına 12,50 TL dağıttı ve kapattı. Sonra durdu.");
    expect(
      checkFact({ quote: "50 TL dağıttı ve kapattı", statement: "pay başına 50 TL." }, [two]),
    ).toEqual({ ok: false, why: "not_found" });
    expect(findAll("hisse 12,50 TL", "hisse 12")).toHaveLength(0);
    expect(findAll("hisse 12,50 TL", "hisse 12,50 TL")).toHaveLength(1);
    expect(findAll("hisse 12, sonra TL", "hisse 12")).toHaveLength(1);
  });

  it("a minus sign is part of the number: a loss is not a profit", () => {
    expect(missingFrom("5 milyon TL kâr", "net sonuç -5 milyon TL oldu")).toEqual(["5"]);
    expect(missingFrom("-5 milyon TL zarar", "net sonuç -5 milyon TL oldu")).toEqual([]);
    const p = passage("Örnek A.Ş. net sonucu -5 milyon TL oldu. Sonra durdu.");
    expect(
      checkFact({ quote: "5 milyon TL oldu", statement: "Örnek A.Ş. 5 milyon TL kâr etti." }, [p]),
    ).toEqual({ ok: false, why: "not_found" });
  });

  it("one comma and three digits keeps its mark: 1,250 is not 1.250", () => {
    expect(missingFrom("1.250 kg", "numunesi 1,250 kg")).toEqual(["1250"]);
    expect(missingFrom("1,250 kg", "numunesi 1.250 kg")).toEqual(["1,250"]);
    expect(missingFrom("1,250 kg", "numunesi 1,250 kg")).toEqual([]);
    expect(missingFrom("1.250 kg", "toplam 1250 kg")).toEqual([]);
  });

  it("findAll's text is right for a body in decomposed form", () => {
    const body = "Örnek Müdür ofisini kapatmaya karar verdi.".normalize("NFD");
    expect(findAll(body, "ofisini kapatmaya")[0]?.text).toBe("ofisini kapatmaya");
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

  it("a one-sentence quote is never a dump: a note wrapped over 3 lines, a long decision under a date", () => {
    const wrapped = passage(
      "Örnek A.Ş. ile yapılan bakım sözleşmesi\nbir yıl daha uzatıldı ve\nbedeli aynı kaldı.",
    );
    const quote =
      "Örnek A.Ş. ile yapılan bakım sözleşmesi bir yıl daha uzatıldı ve bedeli aynı kaldı";
    expect(
      checkFact({ quote, statement: "Örnek A.Ş. bakım sözleşmesini uzattı." }, [wrapped]).ok,
    ).toBe(true);
    const long =
      "Yönetim kurulu, Örnek A.Ş. adına yeni üretim tesisinin kurulmasına ve bunun için ortaklarla görüşülmesine karar verdi";
    const dated = passage(`19 Mart 2026\n\n${long}.`, "Örnek belge > 19 Mart 2026");
    const got = checkFact({ quote: long, statement: "Kurul tesis kurulmasına karar verdi." }, [
      dated,
    ]);
    expect(got.ok).toBe(true);
  });

  it("a two-sentence quote that is the whole passage is still refused", () => {
    const p = passage("Örnek A.Ş. ofis açıyor. Müdür bunu dün duyurdu.");
    expect(
      checkFact(
        {
          quote: "Örnek A.Ş. ofis açıyor. Müdür bunu dün duyurdu.",
          statement: "Örnek A.Ş. ofis açıyor.",
        },
        [p],
      ),
    ).toEqual({ ok: false, why: "whole_passage" });
  });

  it("a cut at a thousands space is not a word border", () => {
    const p = passage("toplam 1 250 000 TL ödeme yaptı. Sonra durdu.");
    expect(
      checkFact({ quote: "250 000 TL ödeme yaptı", statement: "250.000 TL ödeme yaptı." }, [p]),
    ).toEqual({ ok: false, why: "not_found" });
  });

  it("a header row cut short with an ellipsis is still a header row", () => {
    const header = "Ad | Tutar | Açıklama uzun bir başlık satırı";
    const p = passage(
      `${header}\nÖrnek A.Ş. | 500 | iyi`,
      "Örnek belge > Ad | Tutar | Açıklama uzun…",
    );
    expect(checkFact({ quote: header, statement: "Ad ve tutar." }, [p])).toEqual({
      ok: false,
      why: "header_row",
    });
  });

  it("a thing's longest word must start a word in the text", () => {
    const p = passage("Halil Kayalar ofis açtı.");
    expect(nameIsInText("Halil Kayalar", p)).toBe(true);
    expect(nameIsInText("Örnek Holding", passage("Örnek A.Ş. ofis açtı."))).toBe(false);
    expect(nameIsInText("Ali Zayalar", p)).toBe(false);
    expect(nameIsInText("Kayalar'ın", passage("Örnek Kayalar'ın ofisi"))).toBe(true);
  });

  it("a company abbreviation is no sentence end: one-sentence facts are kept", () => {
    for (const body of [
      "Örnek Yapı Ltd. Şti. yeni bir ofis açmayı planlıyor.",
      "Örnek A.Ş. Ankara ofisini bu ay kapattı.",
    ]) {
      const quote = body.slice(0, -1);
      expect(checkFact({ quote, statement: "Şirket ofis kararı verdi." }, [passage(body)]).ok).toBe(
        true,
      );
    }
  });

  it("a cut at the end of a number with thousands spaces is not a word border", () => {
    const p = passage("Örnek A.Ş. bu yıl toplam 1 250 000 TL ödedi. Sonra durdu.");
    expect(
      checkFact(
        { quote: "Örnek A.Ş. bu yıl toplam 1 250", statement: "Örnek A.Ş. toplam 1 250 ödedi." },
        [p],
      ),
    ).toEqual({ ok: false, why: "not_found" });
    expect(
      checkFact({ quote: "Örnek A.Ş. bu yıl toplam 1", statement: "Örnek A.Ş. toplam 1 ödedi." }, [
        p,
      ]),
    ).toEqual({ ok: false, why: "not_found" });
  });
});
