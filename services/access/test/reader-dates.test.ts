// R4.4: a fact with no date takes a year its quote names, else the page's date; a goal is a target. Made-up data.

import { describe, expect, it } from "vitest";
import { carried, datesFor } from "../src/work/reader.js";
import { goalLike, yearsIn } from "../src/work/reader-text.js";

const none = { true_from: null, date_basis: null };
const page = { date: "2024-05-10", basis: "stated" };

describe("the years a quote names as a time (R4.4)", () => {
  it("reads a year said as a time, in Turkish and English", () => {
    expect(yearsIn("Örnek Gıda 2023'te 120 çalışana ulaştı.")).toEqual([2023]);
    expect(yearsIn("Örnek Gıda'nın 2022 yılında cirosu 40 milyon TL idi.")).toEqual([2022]);
    expect(yearsIn("2021 sonu itibarıyla 12 mağaza")).toEqual([2021]);
    expect(yearsIn("Revenue in 2020 was 3 million.")).toEqual([2020]);
    expect(yearsIn("FY2019 results")).toEqual([2019]);
  });

  it("a bare four-digit number is a count, never a year", () => {
    expect(yearsIn("Örnek Depo 2023 adet ürün sattı.")).toEqual([]);
    expect(yearsIn("2.023 çalışan")).toEqual([]);
  });

  it("a full date is a date, not a year", () => {
    expect(yearsIn("15 Mart 2023'te açıldı.")).toEqual([]);
  });
});

describe("when a fact was true, with the page and the year (R4.4)", () => {
  it("a date in the quote still comes first", () => {
    const q = "Örnek Gıda 15 Mart 2023 tarihinde 120 çalışana ulaştı.";
    expect(datesFor(none, q, [], undefined, { page })).toEqual({
      trueFrom: "2023-03-15",
      dateBasis: "stated",
    });
  });

  it("a year in the sentence gives the 1st of January of it, stated", () => {
    const q = "Örnek Gıda 2023'te 120 çalışana ulaştı.";
    expect(datesFor(none, q, [], undefined, { page })).toEqual({
      trueFrom: "2023-01-01",
      dateBasis: "stated",
    });
    // the latest year named, when there are two
    const two = "2021'de 80 olan çalışan sayısı 2023'te 120'ye çıktı.";
    expect(datesFor(none, two, [], undefined, { page }).trueFrom).toBe("2023-01-01");
  });

  it("a year after the page's own year is a forecast, not a date: the page's date is used", () => {
    const q = "Örnek Gıda 2027'de 200 çalışana ulaşacak.";
    expect(datesFor(none, q, [], undefined, { page })).toEqual({
      trueFrom: "2024-05-10",
      dateBasis: "assumed",
    });
  });

  it("a target never takes a year from its sentence", () => {
    const q = "Örnek Gıda 2023'te 120 çalışana ulaştı.";
    expect(datesFor(none, q, [], undefined, { page, target: true })).toEqual({
      trueFrom: "2024-05-10",
      dateBasis: "assumed",
    });
  });

  it("with no date anywhere, the page's date; a date known only from the file says so", () => {
    const q = "Örnek Gıda'nın 120 çalışanı var.";
    expect(datesFor(none, q, [], undefined, { page })).toEqual({
      trueFrom: "2024-05-10",
      dateBasis: "assumed",
    });
    expect(
      datesFor(none, q, [], undefined, { page: { date: "2024-05-10", basis: "file" } }),
    ).toEqual({ trueFrom: "2024-05-10", dateBasis: "file" });
  });

  it("no page date and no year: no date, as before", () => {
    const q = "Örnek Gıda'nın 120 çalışanı var.";
    expect(datesFor(none, q, [])).toEqual({ trueFrom: null, dateBasis: null });
    expect(datesFor(none, q, [], undefined, { page: { date: null, basis: null } })).toEqual({
      trueFrom: null,
      dateBasis: null,
    });
  });

  it("the page's date is never the start when it is the end date or after it", () => {
    const q = "Örnek Gıda'nın 120 çalışanı vardı.";
    expect(datesFor(none, q, [], "2024-05-10", { page })).toEqual({
      trueFrom: null,
      dateBasis: null,
    });
    expect(datesFor(none, q, [], "2023-01-01", { page })).toEqual({
      trueFrom: null,
      dateBasis: null,
    });
  });

  it("the model's own date still wins over the page and the year", () => {
    const q = "Örnek Gıda 2023'te 120 çalışana ulaştı.";
    expect(
      datesFor({ true_from: "2023-06-01", date_basis: "relative" }, q, [], undefined, { page }),
    ).toEqual({ trueFrom: "2023-06-01", dateBasis: "relative" });
  });
});

describe("a goal is a target (R4.4)", () => {
  it("reads goal, plan and forecast words", () => {
    for (const q of [
      "Örnek Gıda 2027'de 200 şubeye ulaşmayı hedefliyor.",
      "Şirketin 2026 hedefi 50 milyon TL ciro.",
      "Yeni fabrikanın 2025'te açılması planlanıyor.",
      "Ciro 2026'da 60 milyon TL'ye ulaşması bekleniyor.",
      "Örnek Gıda aims to reach 200 stores by 2027.",
      "Revenue is expected to double.",
    ])
      expect(goalLike(q), q).toBe(true);
  });

  it("what is so, an audience or a plain future tense is not a goal", () => {
    for (const q of [
      "Örnek Gıda'nın 120 çalışanı var.",
      "Hedef kitlesi 25-40 yaş arası aileler.",
      "Our target market is young families.",
      "Mağaza haftaya açılacak.",
    ])
      expect(goalLike(q), q).toBe(false);
  });

  it("the quote makes a target even when the model did not say so; a rule with a state stays a rule", () => {
    const goal = "Örnek Gıda 2027'de 200 şubeye ulaşmayı hedefliyor.";
    expect(carried({}, goal).kind).toBe("target");
    expect(carried({ target: false }, goal).kind).toBe("target");
    expect(carried({}, "Örnek Gıda'nın 120 çalışanı var.").kind).toBe("fact");
    const rule = "Yönetmeliğin 2026'da yürürlüğe girmesi planlanıyor.";
    expect(carried({ rule_status: "planned" }, rule).kind).toBe("fact");
    expect(carried({ target: true }).kind).toBe("target");
  });
});
