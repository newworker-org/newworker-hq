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
  [E, "iki bin", "2.000"],
  [E, "2.000", "iki bin"],
  [K, "beş TL", "5 TL"],
  [K, "5 TL", "beş TL"],
  [K, "12 milyon TL", "on iki milyon TL"],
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
  [K, "1,250", "1,25", "not_in_passage"],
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
  // The unit and counted-word checks also catch these: the currency clause of the value match is
  // defence in depth, not the only guard.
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
    expect(run("Örnek'in yüzü güldü.", "Örnek'in yüz yüzü güldü.")?.kind).toBe("not_in_passage");
    expect(run("Örnek Ltd. 100 çalışan aldı.", "Örnek Ltd. yüz çalışan aldı.")).toBeNull();
    expect(run("Örnek Ltd. yüz çalışan aldı.", "Örnek Ltd. 100 çalışan aldı.")).toBeNull();
    expect(run("Örnek Ltd. iki yüz çalışan aldı.", "Örnek Ltd. 200 çalışan aldı.")).toBeNull();
  });
  it("on with an ending is another word: 'Örnek'in önü' does not hold 10, both ways", () => {
    expect(run("Örnek'in önü açıldı.", "Örnek'in 10 önü açıldı.")?.kind).toBe("not_in_passage");
    expect(run("Örnek'in önü açıldı.", "Örnek'in on önü açıldı.")?.kind).toBe("not_in_passage");
  });
});

const FAIL = (p: string, a: string, kind?: string) => {
  const found = run(p, a);
  expect(found).not.toBeNull();
  if (kind) expect(found?.kind).toBe(kind);
};

describe("number words go through the same checks as digits", () => {
  it("keeps the scale word, the hedge, the currency and the counted word", () => {
    FAIL("Örnek Ltd. 12 milyon TL kazandı.", "Örnek Ltd. on iki TL kazandı.", "scale_word");
    FAIL("Örnek Ltd. 12 bin kişi aldı.", "Örnek Ltd. on iki kişi aldı.", "scale_word");
    FAIL("Örnek Ltd. iki bin kişi aldı.", "Örnek Ltd. 2 kişi aldı.", "scale_word");
    FAIL("Örnek Ltd. on beş milyon TL kazandı.", "Örnek Ltd. 15 kazandı.");
    FAIL("Örnek Ltd. en az 12 kişi aldı.", "Örnek Ltd. on iki kişi aldı.", "hedge");
    FAIL("Örnek Ltd. 5 çalışan aldı.", "Örnek Ltd. beş araç aldı.", "near_word");
    FAIL("Örnek Ltd. beş TL ödedi.", "Örnek Ltd. 5 dolar ödedi.", "unit");
  });
  it("gives no value to a fraction, and refuses it", () => {
    FAIL("Örnek Ltd. hisselerin dörtte birini sattı.", "Örnek Ltd. 4 hisse sattı.");
    FAIL("Örnek Ltd. hisselerin üçte ikisini sattı.", "Örnek Ltd. 3 hisse sattı.");
  });
  it("a bare number does not drop the scale word its passage writes", () => {
    FAIL("Örnek Ltd. 2 bin kişi aldı.", "Örnek Ltd. 2 kişi aldı.", "scale_word");
    FAIL("Örnek Ltd. 15 milyon TL kazandı.", "Örnek Ltd. 15 kazandı.");
  });
  it("an ordinal is not a count", () => {
    FAIL("Örnek Ltd. iki çalışan aldı.", "Örnek Ltd. 2. çalışanı aldı.", "number_word");
  });
});

describe("percent in words", () => {
  it("reads yüzde on as 10 percent, and not as 10 TL", () => {
    expect(run("Örnek Ltd. yüzde on büyüdü.", "Örnek Ltd. %10 büyüdü.")).toBeNull();
    FAIL("Örnek Ltd. yüzde on büyüdü.", "Örnek Ltd. 10 TL büyüdü.");
  });
});

describe("a run of number words is read whole (round 2)", () => {
  it("refuses the first part of a compound said alone", () => {
    FAIL("Örnek Ltd. on bir kişi aldı.", "Örnek Ltd. 10 kişi aldı.");
    FAIL("Örnek Ltd. on bir kişi aldı.", "Örnek Ltd. on kişi aldı.");
    FAIL("Örnek Ltd. yirmi bir şube açtı.", "Örnek Ltd. 20 şube açtı.");
    FAIL("Örnek Ltd. yüz bir kişi aldı.", "Örnek Ltd. 100 kişi aldı.");
    FAIL("Örnek Ltd. otuz beşinci şubesini açtı.", "Örnek Ltd. 30 şube açtı.");
    FAIL("Örnek Ltd. on birinci katı aldı.", "Örnek Ltd. 10 katı aldı.");
    FAIL("Örnek Ltd. iki bin beş yüz kişi aldı.", "Örnek Ltd. 500 kişi aldı.");
    FAIL("Örnek Ltd. iki bin beş yüz kişi aldı.", "Örnek Ltd. 2 kişi aldı.");
    FAIL("Örnek Ltd. 2 bin 500 kişi aldı.", "Örnek Ltd. 500 kişi aldı.");
  });
  it("still reads a whole compound, and a copy of one it cannot read", () => {
    expect(run("Örnek Ltd. on bir kişi aldı.", "Örnek Ltd. 11 kişi aldı.")).toBeNull();
    expect(run("Örnek Ltd. 21 şube açtı.", "Örnek Ltd. yirmi bir şube açtı.")).toBeNull();
    expect(run("Örnek Ltd. yüz bir kişi aldı.", "Örnek Ltd. 101 kişi aldı.")).toBeNull();
    expect(run("Örnek Ltd. 2 bin 500 kişi aldı.", "Örnek Ltd. 2.500 kişi aldı.")).toBeNull();
    expect(
      run("Örnek Ltd. otuz beşinci şubeyi açtı.", "Örnek Ltd. otuz beşinci şubeyi açtı."),
    ).toBeNull();
    expect(run("Örnek Ltd. iki yüz bin TL ödedi.", "Örnek Ltd. 200.000 TL ödedi.")).toBeNull();
  });
});

describe("a copy of the new date forms passes (round 2)", () => {
  it("takes 02.2027 and 1 Şub 2027 word for word, not as another form", () => {
    expect(
      run("Örnek Ltd. 02.2027 döneminde açıldı.", "Örnek Ltd. 02.2027 döneminde açıldı."),
    ).toBeNull();
    expect(
      run("Örnek Ltd. 1 Şub 2027 tarihinde açıldı.", "Örnek Ltd. 1 Şub 2027 tarihinde açıldı."),
    ).toBeNull();
    FAIL(
      "Örnek Ltd. sözleşmenin 2 eki 2027 yılında imzalandı.",
      "Örnek Ltd. 2 Ekim 2027'de imzalandı.",
    );
  });
});

describe("a weight does not take the place of the counted word", () => {
  it("refuses another noun after the same weight, in either spelling", () => {
    FAIL("Örnek Ltd. 50 kilogram un aldı.", "Örnek Ltd. 50 kg şeker aldı.", "near_word");
    FAIL("Örnek Ltd. 50 kg un aldı.", "Örnek Ltd. 50 kilogram şeker aldı.", "near_word");
    expect(run("Örnek Ltd. 50 kilogram un aldı.", "Örnek Ltd. 50 kg un aldı.")).toBeNull();
  });
});

describe("a range is one thing", () => {
  it("refuses an end of the range said alone, in both written forms", () => {
    FAIL("Örnek Ltd. 5 ile 10 milyon TL arasında ödedi.", "Örnek Ltd. 10 milyon TL ödedi.");
    FAIL("Örnek Ltd. 5 TL ile 10 TL arasında ödedi.", "Örnek Ltd. 10 TL ödedi.");
    FAIL("Örnek Ltd. 5 ile 10 arasında kişi aldı.", "Örnek Ltd. 10 kişi aldı.");
    FAIL("Örnek Ltd. 5-10 kişi aldı.", "Örnek Ltd. 10 kişi aldı.");
    FAIL("Örnek Ltd. 5 kişi ile 10 araç aldı.", "Örnek Ltd. 5 ile 10 arasında araç aldı.");
  });
  it("takes the same range in either form, and an end the passage also writes alone", () => {
    expect(run("Örnek Ltd. 5-10 kişi aldı.", "Örnek Ltd. 5 ile 10 arasında kişi aldı.")).toBeNull();
    expect(run("Örnek Ltd. 5 ile 10 arasında kişi aldı.", "Örnek Ltd. 5-10 kişi aldı.")).toBeNull();
    expect(run("Örnek Ltd. 5-10 kişi aldı. 10 kişi kaldı.", "Örnek Ltd. 10 kişi aldı.")).toBeNull();
  });
});

describe("dates only an answer may write short", () => {
  it("a passage's '2 eki 2027' and '12/2027' are no dates", () => {
    FAIL(
      "Örnek Ltd. sözleşmenin 2 eki 2027 yılında imzalandı.",
      "Örnek Ltd. 2 Ekim 2027'de imzalandı.",
    );
    FAIL("Örnek Ltd. 12/2027 sayılı kararı verdi.", "Örnek Ltd. Aralık 2027'de karar verdi.");
  });
});

describe("a dropped hedge refuses (found on main)", () => {
  it("is a hedge, not a denial", () => {
    FAIL("Örnek Ltd. en az 12 kişi aldı.", "Örnek Ltd. 12 kişi aldı.", "hedge");
    FAIL("Örnek Ltd. yaklaşık 3 milyon TL kazandı.", "Örnek Ltd. 3 milyon TL kazandı.", "hedge");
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

describe("a dropped hedge in a cited block", () => {
  it("is refused and counted as a hedge", () => {
    const passages = sendPassages([
      {
        id: "pid-h",
        recordId: "rec",
        recordTitle: "Örnek belge.pdf",
        recordDate: "2026-05-04",
        body: "Örnek Yapı A.Ş. en az 12 kişi aldı.",
        anchors: ["a"],
        score: 1,
      },
    ]);
    const p = passages[0] as NonNullable<(typeof passages)[number]>;
    const c: Citation = {
      type: "search_result_location",
      search_result_index: p.index,
      source: sourceOf(p),
      start_block_index: 0,
      end_block_index: 1,
      cited_text: p.blocks[0] ?? "",
    };
    const r = readCited(
      [{ type: "text", text: "Örnek Yapı A.Ş. 12 kişi aldı.", citations: [c] }],
      passages,
      [],
    );
    expect(r.counts.known).toBe(0);
    expect(r.counts.refused).toEqual({ number: 1 });
    expect(r.counts.refused_why).toEqual({ hedge: 1 });
  });
});
