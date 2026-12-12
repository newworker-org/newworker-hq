// R4.4: a fact with no date takes a year its quote names, else the page's date; a goal is a target. Made-up data.

import { describe, expect, it } from "vitest";
import { carried, datesFor } from "../src/work/reader.js";
import { goalLike, yearDatesIn } from "../src/work/reader-text.js";

const none = { true_from: null, date_basis: null };
const page = { date: "2024-05-10", basis: "stated" };

describe("the dates a quote gives by its year (R4.4)", () => {
  it("reads a year said as a time, in Turkish and English", () => {
    expect(yearDatesIn("Örnek Gıda 2023'te 120 çalışana ulaştı.")).toEqual(["2023-01-01"]);
    expect(yearDatesIn("Örnek Gıda'nın 2022 yılında cirosu 40 milyon TL idi.")).toEqual([
      "2022-01-01",
    ]);
    expect(yearDatesIn("2020'den beri 12 mağaza")).toEqual(["2020-01-01"]);
    expect(yearDatesIn("Revenue in 2020 was 3 million.")).toEqual(["2020-01-01"]);
    expect(yearDatesIn("Since 2018, it has 40 offices.")).toEqual(["2018-01-01"]);
    expect(yearDatesIn("FY2019 results")).toEqual(["2019-01-01"]);
  });

  it("an end of year is the 31st of December; a month before the year is its 1st", () => {
    expect(yearDatesIn("2021 sonu itibarıyla 12 mağaza")).toEqual(["2021-12-31"]);
    expect(yearDatesIn("2021 yılı sonunda 12 mağaza")).toEqual(["2021-12-31"]);
    expect(yearDatesIn("At the end of 2021 it had 12 stores.")).toEqual(["2021-12-31"]);
    expect(yearDatesIn("Örnek Gıda Mayıs 2023'te 120 çalışana ulaştı.")).toEqual(["2023-05-01"]);
  });

  it("a count, an end or a part of a year is never a year", () => {
    for (const q of [
      "Örnek Depo 2023 adet ürün sattı.",
      "2.023 çalışan",
      "Örnek Gıda 2000'den fazla müşteriye hizmet veriyor.",
      "2000'in üzerinde çalışanı var.",
      "2000'e yakın noktada satılıyor.",
      "Sözleşme 2023'e kadar geçerliydi.",
      "2023'ün ikinci yarısında açıldı.",
      "2023 ortasında açıldı.",
      "It sells in 2000 stores.",
      "Çalışan sayısı 2000'de sabit kaldı.",
    ])
      expect(yearDatesIn(q), q).toEqual([]);
  });

  it("a full date is a date, not a year", () => {
    expect(yearDatesIn("15 Mart 2023'te açıldı.")).toEqual([]);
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

  it("a year is always before the end date", () => {
    const q = "Örnek Gıda 2023 yılında 120 çalışana ulaştı.";
    expect(datesFor(none, q, [], "2022-06-30", { page })).toEqual({
      trueFrom: null,
      dateBasis: null,
    });
  });

  it("with no page date, a year after today is a forecast and gives no date", () => {
    const q = "Örnek Gıda 2030'da 500 mağaza açacak.";
    const today = new Date("2026-12-12T00:00:00Z");
    expect(datesFor(none, q, [], undefined, { today })).toEqual({
      trueFrom: null,
      dateBasis: null,
    });
    const past = "Örnek Gıda 2023'te 120 çalışana ulaştı.";
    expect(datesFor(none, past, [], undefined, { today }).trueFrom).toBe("2023-01-01");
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
      "REVENUE IS EXPECTED TO DOUBLE BY 2027.",
      "Örnek Gıda plans to open 30 stores.",
    ])
      expect(goalLike(q), q).toBe(true);
  });

  it("what is so, an audience or a plain future tense is not a goal", () => {
    for (const q of [
      "Örnek Gıda'nın 120 çalışanı var.",
      "Hedef kitlesi 25-40 yaş arası aileler.",
      "Our target market is young families.",
      "Mağaza haftaya açılacak.",
      "Satışlar beklenenin üzerinde gerçekleşti.",
      "Ciro tahmin edilenin iki katına çıktı.",
      "Öngörülemeyen maliyet artışı kârı düşürdü.",
      "Örnek Gıda 2023 hedefine ulaştı.",
      "Örnek Gıda hedeflerini aştı.",
      "Şirketin 2023 hedefi 40 milyon TL idi ve bu hedef aşıldı.",
      "Hedef pazarı Avrupa.",
      "Hedef müşterisi küçük işletmeler.",
      "Planlanan yatırım 2023'te tamamlandı.",
      "It sells subscription plans to small businesses.",
      "It sells weather forecasts.",
      "Örnek Gıda exceeded its target for 2023.",
      "Büyüme hedefleri doğrultusunda 2023'te 3 yeni mağaza açtı.",
      "Sürdürülebilirlik hedefleri kapsamında 2023'te 500 ağaç dikildi.",
      "Örnek Yazılım KOBİ'lerin muhasebesini kolaylaştırmayı amaçlıyor.",
      "The app aims to help farmers.",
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
