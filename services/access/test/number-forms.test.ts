// N2: the way Turkish writes the same number or date, and the cases that must stay refused.
// Every passage is made up. A pair is one sentence frame with only the written form changed.

import { describe, expect, it } from "vitest";
import { sentenceMismatch } from "../src/work/answer-check.js";
import { readCited } from "../src/work/cited-answer.js";
import { type Citation, sendPassages, sourceOf } from "../src/work/passages.js";
import { numbersOf } from "../src/work/reader-text.js";

const ev = (t: string) => ({
  statement: t,
  quote: t,
  thing: null,
  trueFrom: null,
  trueTo: null,
  dateBasis: null,
});
// A name or denial is only counted, never refused (as in readCited), so it is no mismatch here.
const run = (passage: string, answer: string) => {
  const found = sentenceMismatch({ sentence: answer, facts: [ev(passage)] });
  return found?.kind === "other" ? null : found;
};

const K = "Örnek Ltd. kira bedeli {} oldu.";
const Y = "Örnek Ltd. {} kuruldu.";
const Z = "Örnek Ltd. paketi {} geldi.";
const D = "Örnek Ltd. {} açıldı.";
const E = "Örnek Ltd. {} çalışanı var.";
const pair = (frame: string, p: string, a: string) =>
  run(frame.replace("{}", p), frame.replace("{}", a));

// [frame, passage form, answer form]
const SAME: [string, string, string][] = [
  [K, "1.250", "1250"],
  [K, "1250", "1.250"],
  [K, "1.250", "1 250"],
  [K, "1 250", "1.250"],
  [K, "1,250", "1,250"],
  [K, "1,250", "1,25"],
  [K, "12,5", "12.5"],
  [K, "12.5", "12,5"],
  [K, "12,5", "12,50"],
  [K, "%12", "% 12"],
  [K, "%12", "yüzde 12"],
  [K, "yüzde 12", "12%"],
  [K, "12%", "%12"],
  [K, "%12'si", "yüzde 12'si"],
  [K, "3 milyon", "3.000.000"],
  [K, "3.000.000", "3 milyon"],
  [K, "3 milyon", "3 mn"],
  [K, "3 milyon", "3M"],
  [K, "2,5 milyar TL", "2.500.000.000 TL"],
  [K, "2.500.000.000 TL", "2,5 milyar TL"],
  [K, "1,2 milyon", "1.200.000"],
  [K, "1.200.000", "1,2 milyon"],
  [K, "1.250.000", "1,25 milyon"],
  [K, "5 bin", "5.000"],
  [K, "25.000", "25 bin"],
  [Z, "50 kg", "50 kilogram"],
  [K, "₺1.250", "1.250 TL"],
  [K, "1.250 TL", "1.250 lira"],
  [K, "1.250 TL", "1250 TRY"],
  [K, "1.250,50 TL", "1250,5 TL"],
  [K, "1.250 TL", "1.250,00 TL"],
  [Y, "2025'te", "2025 yılında"],
  [Y, "2025 yılında", "2025'te"],
  [E, "5'er kişilik", "beşer kişilik"],
  [E, "beş", "5"],
  [E, "5", "beş"],
  [E, "on iki", "12"],
  [E, "12", "on iki"],
  [E, "yirmi beş", "25"],
  [E, "5-10", "5–10"],
  [E, "5-10", "5 ile 10 arasında"],
  [E, "5 ile 10 arası", "5-10"],
  [D, "01.02.2027 tarihinde", "1 Şubat 2027 tarihinde"],
  [D, "1 Şubat 2027 tarihinde", "2027-02-01 tarihinde"],
  [D, "2027-02-01 tarihinde", "01.02.2027 tarihinde"],
  [D, "Şubat 2027 ayında", "02.2027 ayında"],
  [D, "1 Şubat 2027 tarihinde", "1 Şub 2027 tarihinde"],
  [D, "1 Şubat 2027 tarihinde", "Şubat 2027'de"],
];

// [frame, passage form, answer form, the kind of mismatch]
const STAY: [string, string, string, string][] = [
  [K, "1.250", "1,250", "mark"],
  [K, "1,250", "1.250", "mark"],
  [K, "12,5", "12", "not_in_passage"],
  [K, "12", "12,5", "not_in_passage"],
  [K, "%12", "%13", "not_in_passage"],
  [K, "3 milyon", "3 milyar", "scale_word"],
  [K, "2 milyon", "2.000", "not_in_passage"],
  [K, "1.250.000", "1,3 milyon", "not_in_passage"],
  [Z, "50 kg", "50 ton", "unit"],
  [Z, "50 kg", "50 gram", "unit"],
  [Z, "50 kg", "0,05 ton", "not_in_passage"],
  [K, "1.250 TL", "1.250 dolar", "unit"],
  [Y, "2027'de", "2026'da", "not_in_passage"],
  [E, "on iki", "13", "not_in_passage"],
  [E, "5-10", "5-12", "not_in_passage"],
  [E, "üçüncü", "3.", "not_in_passage"],
  [D, "01.02.2027 tarihinde", "02.01.2027 tarihinde", "date_value"],
  [D, "1 Şubat 2027 tarihinde", "1 Mart 2027 tarihinde", "date_value"],
  [D, "1 Şubat 2027 tarihinde", "1 Şubat 2026 tarihinde", "date_value"],
];

describe("the same number in other Turkish forms passes", () => {
  it.each(SAME)("%s: %s as %s", (frame, p, a) => {
    expect(pair(frame, p, a)).toBeNull();
  });
});

describe("a different number, unit or date stays refused, with its kind", () => {
  it.each(STAY)("%s: %s as %s is %s", (frame, p, a, kind) => {
    expect(pair(frame, p, a)?.kind).toBe(kind);
  });
});

describe("value is never enough alone (the coordinator's calls)", () => {
  it("equal value with another currency stays refused", () => {
    expect(run("Örnek Ltd. 3.000.000 dolar ödedi.", "Örnek Ltd. 3 milyon TL ödedi.")?.kind).toBe(
      "unit",
    );
    expect(run("Örnek Ltd. 3 milyon TL ödedi.", "Örnek Ltd. 3.000.000 TL ödedi.")).toBeNull();
  });
  it("equal value with another counted word stays refused", () => {
    expect(
      run("Örnek Ltd. 3 milyon TL gelir etti.", "Örnek Ltd. 3.000.000 TL yatırım etti.")?.kind,
    ).toBe("near_word");
    expect(run("Örnek Ltd. beş çalışan aldı.", "Örnek Ltd. 5 araç aldı.")?.kind).toBe("near_word");
  });
  it("a weight is not lent to a number when the passage holds kg and ton", () => {
    const p = "Örnek Ltd. 50 kg un ve 2 ton şeker aldı.";
    expect(run(p, "Örnek Ltd. 50 kg un ve 2 ton şeker aldı.")).toBeNull();
    expect(run(p, "Örnek Ltd. 50 ton un aldı.")?.kind).toBe("unit");
  });
  it("bir is never 1", () => {
    expect(run("Örnek Ltd. bir çalışan aldı.", "Örnek Ltd. 1 çalışan aldı.")?.kind).toBe(
      "not_in_passage",
    );
  });
  it("yüz with an ending is another word: 'Örnek'in yüzü' does not hold 100", () => {
    expect(run("Örnek'in yüzü güldü.", "Örnek'in 100 yüzü güldü.")?.kind).toBe("not_in_passage");
    expect(run("Örnek'in yüzü güldü.", "Örnek'in yüz yüzü güldü.")?.kind).toBe("number_word");
    expect(run("Örnek Ltd. 100 çalışan aldı.", "Örnek Ltd. yüz çalışan aldı.")).toBeNull();
    expect(run("Örnek Ltd. yüz çalışan aldı.", "Örnek Ltd. 100 çalışan aldı.")).toBeNull();
    expect(run("Örnek Ltd. iki yüz çalışan aldı.", "Örnek Ltd. 200 çalışan aldı.")).toBeNull();
  });
  it("on with an ending is another word: 'Örnek'in önü' does not hold 10, both ways", () => {
    expect(run("Örnek'in önü açıldı.", "Örnek'in 10 önü açıldı.")?.kind).toBe("not_in_passage");
    expect(run("Örnek'in önü açıldı.", "Örnek'in on önü açıldı.")?.kind).toBe("number_word");
  });
});

describe("how numbers are read", () => {
  it("drops zeros at the end of a decimal part and keeps 1,250 as typed", () => {
    expect(numbersOf("12,50 ve 1.250,00 ve 1,250")).toEqual(["12.5", "1250", "1,250"]);
  });
});

describe("the read note counts the kind of mismatch, beside the old total", () => {
  const bodies = [
    "Örnek Yapı A.Ş. kira bedeli 1.250 TL oldu.",
    "Örnek Yapı A.Ş. satış tutarı 3 milyon TL oldu.",
    "Örnek Yapı A.Ş. 2027 yılında kuruldu.",
  ];
  const passages = sendPassages(
    bodies.map((body, i) => ({
      id: `pid-${i}`,
      recordId: "rec",
      recordTitle: "Örnek belge.pdf",
      recordDate: "2026-05-04",
      body,
      anchors: ["a"],
      score: 1,
    })),
  );
  const t = (text: string, i: number) => {
    const p = passages[i] as NonNullable<(typeof passages)[number]>;
    const c: Citation = {
      type: "search_result_location",
      search_result_index: p.index,
      source: sourceOf(p),
      start_block_index: 0,
      end_block_index: 1,
      cited_text: p.blocks[0] ?? "",
    };
    return { type: "text", text, citations: [c] };
  };
  it("counts by kind without any text", () => {
    const r = readCited(
      [
        t("Örnek Yapı A.Ş. kira bedeli 1,250 TL oldu.", 0),
        t("Örnek Yapı A.Ş. satış tutarı 3.000.000 TL oldu.", 1),
        t("Örnek Yapı A.Ş. 2028 yılında kuruldu.", 2),
        t("Örnek Yapı A.Ş. satış tutarı 3 milyar TL oldu.", 1),
      ],
      passages,
      [],
    );
    expect(r.counts.known).toBe(1);
    expect(r.counts.refused).toEqual({ number: 3 });
    expect(r.counts.refused_why).toEqual({ mark: 1, not_in_passage: 1, scale_word: 1 });
    expect(JSON.stringify(r.counts.refused_why)).not.toMatch(/Örnek|TL/);
  });
});
