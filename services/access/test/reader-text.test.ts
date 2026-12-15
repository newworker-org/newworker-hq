// The Reader's checks done by code, with no database (src/work/reader-text.ts).

import { describe, expect, it } from "vitest";
import { findIdentifiers } from "../src/model/finders.js";
import { findAll as sharedFindAll, normal as sharedNormal } from "../src/work/quote.js";
import { checkFact, datesFor, nameIsInText, requestText, roundBlock } from "../src/work/reader.js";
import {
  BATCH_HARD_WORDS,
  BATCH_WORDS,
  batches,
  dateIn,
  findAll,
  headingDate,
  isTableRow,
  isWholeSentence,
  type Lang,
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
    const out = batches([p(1, "A", 500), p(1, "A", 400), p(1, "A", 50), p(2, "B", 100)]);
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

  it("a whole sentence or line of three or four words is a quote; a cut of a sentence is not", () => {
    const p = passage(
      "Tüm talepler talep kayıt tablosunda tutulur. Kayıtlar 5 yıl saklanır.\n- Örnek ödemeleri Finans yapar\n2. Talepleri Örnek Müdür yönetir.",
    );
    // A whole sentence of four words.
    const sentence = checkFact(
      { quote: "Kayıtlar 5 yıl saklanır.", statement: "Kayıtlar 5 yıl saklanır." },
      [p],
    );
    expect(sentence).toMatchObject({ ok: true, quote: "Kayıtlar 5 yıl saklanır." });
    // A whole line, quoted without its list mark and without its full stop.
    expect(
      checkFact({ quote: "Örnek ödemeleri Finans yapar", statement: "Ödemeleri Finans yapar." }, [
        p,
      ]),
    ).toMatchObject({ ok: true });
    expect(
      checkFact(
        { quote: "Talepleri Örnek Müdür yönetir", statement: "Talepleri Örnek Müdür yönetir." },
        [p],
      ),
    ).toMatchObject({ ok: true });
    // Four words cut from the middle of a sentence, and a sentence of two words, stay refused.
    expect(
      checkFact(
        { quote: "talep kayıt tablosunda tutulur", statement: "Talepler tabloda tutulur." },
        [p],
      ),
    ).toEqual({ ok: false, why: "too_short" });
    const two = passage("Örnek A.Ş. yeni bir ofis açmayı planlıyor. Karar verildi. Müdür duyurdu.");
    expect(checkFact({ quote: "Karar verildi.", statement: "Karar verildi." }, [two])).toEqual({
      ok: false,
      why: "too_short",
    });
    expect(isWholeSentence("Örnek bir. Kayıtlar 5 yıl saklanır.", "Kayıtlar 5 yıl saklanır")).toBe(
      true,
    );
    expect(isWholeSentence("Örnek kayıtlar 5 yıl saklanır.", "kayıtlar 5 yıl saklanır")).toBe(
      false,
    );
  });

  it("the request lists the Brain's questions before the source, and none when there are none", () => {
    const sections = [{ code: "S1", name: "Örnek alan" }];
    const none = requestText("Örnek kaynak", sections, []);
    expect(none).not.toContain("Questions this Brain tries to answer");
    const some = requestText("Örnek kaynak", sections, [], "fence", [], "", [
      "Ne satıyorlar,\n kime?",
      "Kaç kişi çalışıyor?",
    ]);
    expect(some).toContain(
      "Questions this Brain tries to answer. A fact that answers one of them is worth keeping:\n- Ne satıyorlar, kime?\n- Kaç kişi çalışıyor?\n",
    );
    // Our own list stands before the source's text, never inside its fence.
    expect(some.indexOf("Kaç kişi çalışıyor?")).toBeLessThan(some.indexOf("=== DATA fence ==="));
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

  describe("numbers and dates compared as values (G5)", () => {
    it("English and Turkish months, and every written form of a date, are one date", () => {
      const forms = [
        "3 March 2031",
        "March 3, 2031",
        "3 Mar 2031",
        "Mar. 3rd, 2031",
        "2031-03-03",
        "03.03.2031",
        "3 Mart 2031",
      ];
      for (const a of forms) {
        expect(dateIn(a)).toBe("2031-03-03");
        for (const b of forms) {
          expect(
            missingFrom(`Karar ${a} tarihinde alındı.`, `Karar ${b} tarihinde alındı.`),
          ).toEqual([]);
        }
      }
    });
    it("a different date is refused in every form", () => {
      for (const a of [
        "4 March 2031",
        "March 3, 2032",
        "2031-04-03",
        "03.04.2031",
        "3 Nisan 2031",
      ]) {
        expect(missingFrom(`Karar ${a}.`, "Karar 3 March 2031 verildi.")).not.toEqual([]);
      }
      expect(missingFrom("1 Ocak 2031", "3 March 2031")).not.toEqual([]);
    });
    it("an English month counts only beside a number, with a capital: the word may is no month", () => {
      expect(missingFrom("Mayıs ayında", "the board may meet in the spring")).toEqual(["ay 05"]);
      expect(missingFrom("Mayıs ayında", "the board meets on May 5")).toEqual([]);
      expect(missingFrom("Ocak ayında", "see the jan 5 note")).toEqual(["ay 01"]);
      expect(missingFrom("Ocak ayında", "see the Jan. 5 note")).toEqual([]);
      expect(missingFrom("Ocak ayında", "5 Jan note")).toEqual([]);
    });
    it("a Turkish 120.000 matches an English 120,000, and 0,025 matches 0.025", () => {
      expect(missingFrom("120.000 TL", "a price of 120,000 TL")).toEqual([]);
      expect(missingFrom("120,000 TL", "bedel 120.000 TL")).toEqual([]);
      expect(missingFrom("1.250.000 TL", "a price of 1,250,000 TL")).toEqual([]);
      expect(missingFrom("0,025", "a rate of 0.025")).toEqual([]);
      expect(missingFrom("0.025", "oran 0,025")).toEqual([]);
      expect(missingFrom("12,5", "oran 12,50", "tr")).toEqual([]);
      expect(missingFrom("0,25", "oran 0,250", "tr")).toEqual([]);
    });
    it("a wrong number or a wrong unit of thousands is still refused", () => {
      expect(missingFrom("120.000 TL", "a price of 120,001 TL")).not.toEqual([]);
      expect(missingFrom("12.000 TL", "a price of 120,000 TL")).not.toEqual([]);
      expect(missingFrom("120 TL", "a price of 120,000 TL")).not.toEqual([]);
      expect(missingFrom("120.000 TL", "oran 120,5")).not.toEqual([]);
      expect(missingFrom("0,25", "a rate of 0.025")).not.toEqual([]);
      expect(missingFrom("0,025", "a rate of 0.25")).not.toEqual([]);
      expect(missingFrom("2.500", "a price of 2,5 TL")).not.toEqual([]);
    });
    it("1,250 follows the passage's language, and keeps today's rule with none", () => {
      // English: 1,250 is twelve hundred and fifty. Turkish: it is one and a quarter.
      expect(missingFrom("1.250 kg", "weighed 1,250 kg", "en")).toEqual([]);
      expect(missingFrom("1,25 kg", "weighed 1,250 kg", "en")).not.toEqual([]);
      expect(missingFrom("1,25 kg", "numune 1,250 kg", "tr")).toEqual([]);
      expect(missingFrom("1.250 kg", "numune 1,250 kg", "tr")).not.toEqual([]);
      expect(missingFrom("1.25 kg", "weighed 1.250 kg", "en")).toEqual([]);
      expect(missingFrom("1.250 kg", "weighed 1.250 kg", "en")).toEqual([]);
      expect(missingFrom("1.250 kg", "toplam 1.250 kg", "tr")).toEqual([]);
      expect(missingFrom("1.250 kg", "weighed 1,250 kg")).toEqual(["1250"]);
      expect(missingFrom("1,250 kg", "weighed 1.250 kg")).toEqual(["1,250"]);
    });
    it("the month of a written date is no loose number: not a count, not a day", () => {
      const cases: [string, string, Lang][] = [
        ["3 kişi işe aldı", "On 12 March 2031 Örnek hired 5 people", "en"],
        ["3 kişi", "12 Mart 2031 ... 5 kişi", "tr"],
        ["3 kişi", "hired 5 people on 2031-03-12", "en"],
        ["3 Mart 2031", "12 March 2031", "en"],
        ["3 Mart 2031", "12 Mart 2031", "tr"],
        ["3 Mart'ta", "12 March 2031", "en"],
        ["05.05.2031", "12.05.2031", "tr"],
        ["1 Ocak'ta", "2031-01-20", "en"],
      ];
      for (const [statement, evidence, lang] of cases) {
        expect(missingFrom(statement, evidence, lang), `${statement} | ${evidence}`).not.toEqual(
          [],
        );
      }
      const p = passage("On 12 March 2031 Örnek hired 5 people for the new office.");
      expect(
        checkFact(
          { quote: "Örnek hired 5 people for the new office", statement: "3 kişi işe aldı." },
          [p],
          "en",
        ),
      ).toEqual({ ok: false, why: "number_or_date_not_in_quote" });
    });
    it("a date made of the quote's day and month and the heading's year still passes", () => {
      expect(missingFrom("3 Mart 2031 kararı", "karar 3 Mart\nToplantı 2031")).toEqual([]);
      expect(missingFrom("3 Mart 2032 kararı", "karar 3 Mart\nToplantı 2031")).not.toEqual([]);
    });
  });

  describe("the batch size (G5)", () => {
    const w = (n: number) => Array.from({ length: n }, () => "a").join(" ");
    const p = (page: number, context: string, n: number, id = `${page}${context}${n}`) => ({
      id,
      record_id: "r",
      page,
      body: w(n),
      context,
    });
    it("is 800 words with a hard limit of 1,200", () => {
      expect([BATCH_WORDS, BATCH_HARD_WORDS]).toEqual([800, 1200]);
    });
    it("a long text under one heading is cut as soon as the next passage would pass the limit", () => {
      const many = Array.from({ length: 10 }, (_, i) => p(1, "A", 500, `p${i}`));
      const out = batches(many);
      expect(out.map((b) => b.length)).toEqual([2, 2, 2, 2, 2]);
      for (const b of out) {
        expect(b.reduce((n, x) => n + x.body.split(" ").length, 0)).toBeLessThanOrEqual(
          BATCH_HARD_WORDS,
        );
      }
    });
    it("a batch that has its size closes at the next heading, and not before", () => {
      const out = batches([
        p(1, "A", 300, "a"),
        p(1, "A", 300, "b"),
        p(1, "A", 300, "c"),
        p(1, "B", 300, "d"),
      ]);
      expect(out.map((b) => b.map((x) => x.id))).toEqual([["a", "b", "c"], ["d"]]);
    });
  });

  describe("the name test (G5)", () => {
    const p = passage("Bu belge yeni bir ofis açmayı planlıyor.", "Örnek belge > Plan");
    it("a thing named only in the record's title passes", () => {
      expect(nameIsInText("Örnek Zeytinci Ltd.", p)).toBe(false);
      expect(nameIsInText("Örnek Zeytinci Ltd.", p, "Örnek Zeytinci Ltd. yıllık plan")).toBe(true);
    });
    it("a thing named in no passage, heading or title is refused, a made-up label too", () => {
      expect(nameIsInText("Örnek Zeytinci Ltd.", p, "Örnek plan")).toBe(false);
      expect(nameIsInText("Genel Kurallar", p, "Örnek plan")).toBe(false);
    });
    it("a thing named like its own file stays (review 2: the file-name rule is gone)", () => {
      const own = passage("Örnek Bursa Ambalaj A.Ş. vergi borcu bulunmamaktadır.");
      const title = "Örnek Bursa Ambalaj A.Ş..pdf";
      expect(nameIsInText("Örnek Bursa Ambalaj A.Ş.", own, title)).toBe(true);
      expect(nameIsInText("Örnek Bursa Ambalaj A.Ş.", p, title)).toBe(true);
    });
  });

  describe("the name test keeps fair names (G6)", () => {
    const english = passage("The Örnek Cloud Gateway sends alerts to the on-call team.");
    it("a Turkish label with the source's name in brackets passes on the bracket part", () => {
      expect(nameIsInText("Örnek Bulut Geçidi (Örnek Cloud Gateway)", english)).toBe(true);
      // The word that matches is not the longest word of the whole name: fails under the old rule.
      expect(nameIsInText("Örnek Bulut Geçitleri (Örnek Gateway)", english)).toBe(true);
    });
    it("a Turkish label alone, with no longest word in the text, is refused", () => {
      expect(nameIsInText("Örnek Bulut Geçidi", english)).toBe(false);
    });
    it("i, ı, I and İ are one letter for the name test", () => {
      expect(nameIsInText("örnek incident clock", passage("The Örnek Incident Clock."))).toBe(true);
      // Nothing else in common: only the fold lets these pass.
      expect(nameIsInText("Örnek incident", passage("Incident notes"))).toBe(true);
      expect(nameIsInText("Örnek ıncident", passage("incident notes"))).toBe(true);
      expect(nameIsInText("Örnek İncident", passage("incident notes"))).toBe(true);
    });
    it("a longest word in the record's title is enough", () => {
      expect(nameIsInText("Örnek Geçit (Gateway)", passage("Nothing here."), "Gateway notes")).toBe(
        true,
      );
    });
    it("a name of short words only keeps the longest-word rule", () => {
      expect(nameIsInText("Örn AB", passage("The gateway sends alerts."))).toBe(false);
      expect(nameIsInText("Örn AB", passage("Örn AB meets."))).toBe(true);
    });
    it("a made-up label in no text is refused", () => {
      expect(nameIsInText("Örnek Hayali Etiket", english, "Örnek notes")).toBe(false);
    });
    it("quotes are still matched letter for letter", () => {
      // As today: "I" lower-cases to "ı", so "ıncident" still finds "Incident"; İ and I stay apart.
      expect(findAll("Incident clock", "ıncident clock")).toHaveLength(1);
      expect(findAll("İstanbul", "Istanbul")).toHaveLength(0);
    });
  });
});

// T9 review 2: the Reader's two DATA blocks draw their fence word from letters only, as the grader's do, so the
// model wrapper's mask never turns the DATA or END line into a placeholder (a hex word now and then reads as a
// phone or TC kimlik number). The Reader never reads its fence back; the model must see the two lines alike.
describe("the Reader's fence words", () => {
  const fenceOf = (text: string): string[] => {
    const open = /^=== DATA (\S+) ===$/m.exec(text)?.[1] ?? "";
    const close = /^=== END DATA (\S+) ===$/m.exec(text)?.[1] ?? "";
    return [open, close];
  };
  it("are 24 letters a to p, alike on both lines, and nothing the mask would find", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i += 1) {
      const req = requestText("Örnek kaynak", [{ code: "S1", name: "Örnek alan" }], []);
      const round = roundBlock([{ key: "q1", text: "Örnek soru" }]);
      for (const text of [req, round]) {
        const [open, close] = fenceOf(text);
        expect(open).toMatch(/^[a-p]{24}$/);
        expect(close).toBe(open);
        expect(findIdentifiers(`=== DATA ${open} ===\n=== END DATA ${close} ===`)).toEqual([]);
        seen.add(open as string);
      }
    }
    expect(seen.size).toBe(4000);
  });
});
