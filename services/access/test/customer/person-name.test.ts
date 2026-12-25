// Finding and blanking a person's name (src/customer/person-name.ts). Pure.

import { describe, expect, it } from "vitest";
import {
  blankAddress,
  blankName,
  contactsIn,
  hasName,
  leftOut,
  namesIn,
  partOf,
} from "../../src/customer/person-name.js";

const NAME = "Örnek Işıl Çağrıoğlu";

describe("a name in a text", () => {
  it.each([
    ["Müdür Örnek Işıl Çağrıoğlu oldu.", "Müdür […] oldu."],
    ["ÖRNEK IŞIL ÇAĞRIOĞLU'nun sözü", "[…]'nun sözü"],
    ["ornek isil  cagrioglu", "[…]"],
    ["Örnek\u00a0Işıl Çağrıoğluyla konuştuk", "[…] konuştuk"],
    ["O\u0308rnek Is\u0327\u0131l C\u0327ag\u0306r\u0131og\u0306lu", "[…]"],
    ["Mörnek Işıl Çağrıoğlu", "Mörnek Işıl Çağrıoğlu"],
    ["Örnek Işıl ve Çağrıoğlu", "Örnek Işıl ve Çağrıoğlu"],
    // Its words may stand together, as in an e-mail or the name of an account.
    ["ornek.isil.cagrioglu@ornek.example yazın", "[…] yazın"],
    ["Adresi ornekisilcagrioglu@ornek.example.", "Adresi […]."],
    ["@ornekisilcagrioglu ve @ornek_isil_cagrioglu", "[…] ve […]"],
    ["Hesabı: ornekisilcagrioglu", "Hesabı: […]"],
  ])("%s", (text, blank) => {
    expect(blankName(text, NAME)).toBe(blank);
    expect(hasName(text, NAME)).toBe(blank.includes("[…]"));
  });

  it("a short name whose words make another word together is left alone there", () => {
    expect(blankName("Caner geldi, Can Er gelmedi", "Can Er")).toBe("Caner geldi, […] gelmedi");
  });

  it("a name of signs only is found nowhere", () => {
    expect(blankName("a . b", " . ")).toBe("a . b");
  });
});

describe("a part of a name", () => {
  it.each([
    ["Sayın Çağrıoğlu'na soruldu", "name"],
    ["Kararı Çağrıoğlunun verdiği yazıyor", "name"],
    ["Çağrıoğlular tesis sayısını söylemedi", "name"],
    ["ÇAĞRIOĞLU", "name"],
    ["Işıl Hanım", "name"],
    ["Işılın sözü", "name"],
    ["i.cagrioglu@baska.example", "name"],
    ["icagrioglu@baska.example", "name"],
    ["isil.c@baska.example", "name"],
    ["@cagrioglu.isler", "name"],
    ["https://baska.example/ekip/cagrioglu-i", "name"],
    ["https://baska.example/ara?q=%C3%87a%C4%9Fr%C4%B1o%C4%9Flu", "name"],
    ["ışıl ışıl bir vitrin", "word"], // a small letter: likely a plain word, so it is said, and apart
    ["Işıltı", null],
    ["basilisiltilar@baska.example", null],
    ["Kimse yok", null],
  ])("%s", (text, there) => expect(partOf(text, NAME)).toBe(there));

  it("is found when its last letter softens", () => {
    expect(partOf("Çiçeğin sözü", "Örnek Çiçek")).toBe("name");
  });

  it("that the company's name has too is no sign of the person", () => {
    expect(partOf("Örnek Ambalaj büyüyor", NAME)).toBe("name");
    expect(partOf("Örnek Ambalaj büyüyor", NAME, "ÖRNEK Ambalaj")).toBeNull();
    expect(partOf("https://ornek.example/", NAME, "ÖRNEK Ambalaj")).toBeNull();
  });
});

describe("the words of a name that are not looked for by themselves", () => {
  it("are those the company's name has too, and those of two letters", () => {
    expect(leftOut("Örneksoy Işıkçı", "IŞIKÇI Boya")).toMatchObject({ own: true, short: false });
    expect(leftOut("Ay Ün", "Işıkçı Boya")).toMatchObject({ own: false, short: true });
    expect(leftOut("Örneksoy Çağrıoğlu", "Işıkçı Boya")).toBeNull();
  });

  it.each([
    ["Işıkçı Hanım aradı", true],
    ["Kararı Işıkçı'nın verdiği yazıyor", true],
    ["IŞIKÇI: yeni tesis açıyoruz", true],
    ["o.isikci@isikciboya.example", true],
    ["oisikci@baska.example", true],
    ["https://baska.example/ekip/isikci-o", true],
    // The company itself, and the name of a site.
    ["Işıkçı Boya büyüyor, Işıkçı Boya'nın tesisi", false],
    ["satis@isikciboya.example", false],
    ["https://isikciboya.example/tesis", false],
    ["https://baska.example/haber/isikci-boya-buyuyor", false],
    ["@isikciboya", false],
    ["Işık geldi", false],
  ])("one the company's name has: %s", (text, there) => {
    expect(leftOut("Örneksoy Işıkçı", "Işıkçı Boya")?.standsIn(text)).toBe(there);
  });

  it("a company of one word is found wherever it stands: nobody can tell which it is", () => {
    const left = leftOut("Örneksoy Işıkçı", "Işıkçı");
    expect(left?.standsIn("Işıkçı büyüyor")).toBe(true);
    expect(left?.standsIn("https://isikci.example/")).toBe(false);
  });

  it.each([
    ["Ün Hanım aradı", true],
    ["Kararı Ün'ün verdiği yazıyor", true],
    ["a.un@baska.example", true],
    ["Üç ay sürdü, unun fiyatı arttı", false],
    ["Aydın'da bir tesis", false],
  ])("one of two letters: %s", (text, there) => {
    expect(leftOut("Ay Ün", "Işıkçı Boya")?.standsIn(text)).toBe(there);
  });
});

describe("the name in what a claim about a person gives as its value", () => {
  it.each<[string, boolean, string[]]>([
    // Its question asks for the name.
    ["Örnek Kişioğlu", true, ["Örnek Kişioğlu"]],
    ["Kişioğlu", true, ["Kişioğlu"]],
    ["Örnek Kişioğlu, Satış Müdürü", true, ["Örnek Kişioğlu"]],
    // It asks for something else, such as whom to call first.
    ["Örnek Kişioğlu", false, ["Örnek Kişioğlu"]],
    ["Örnek Işıl Çağrıoğlu (Genel Müdür)", false, ["Örnek Işıl Çağrıoğlu"]],
    ["Satış Müdürü", false, []],
    ["Yönetim Kurulu Başkanı", false, []],
    ["Marketing Director", false, []],
    ["2026-03-01", false, []],
    ["evet", false, []],
    ["satis@ornek.example", false, []],
    ["Bursa", false, []],
  ])("%s, asked for: %s", (value, asked, names) => expect(namesIn(value, asked)).toEqual(names));
});

describe("what reaches a person", () => {
  it("is their e-mail, their account and their number, as they stand in a claim about them", () => {
    const text =
      "Satis@Ornek.example, @ornek.satis, 0532 000 11 22. Kuruluş 2019-04-01, 1.250.000 adet.";
    expect(contactsIn(text)).toEqual(["Satis@Ornek.example", "@ornek.satis", "0532 000 11 22"]);
  });

  it("is found in another text also when it is written another way, and nothing longer is taken", () => {
    const all = contactsIn("satis@ornek.example, @ornek.satis, 0532 000 11 22");
    const blank = (text: string) => all.reduce((t, c) => blankName(t, c), text);
    expect(blank("Yazın: SATIS@ornek.example.")).toBe("Yazın: […].");
    expect(blank("+90 (532) 000-11-22 arayın")).toBe("[…] arayın");
    expect(blank("yurtdisi-satis@ornek.example")).toBe("yurtdisi-satis@ornek.example");
    expect(blank("@ornek.satisekibi")).toBe("@ornek.satisekibi");
  });
});

describe("a name in an address", () => {
  it.each([
    ["https://ornek-dergi.example/ornek-isil-cagrioglu?x=1", "https://ornek-dergi.example/"],
    [
      "https://ornek.example/ara?q=%C3%96rnek+I%C5%9F%C4%B1l+%C3%87a%C4%9Fr%C4%B1o%C4%9Flu",
      "https://ornek.example/",
    ],
    ["https://ornek.example/%E0%A4%A/ornekisilcagrioglu", "https://ornek.example/"],
    ["https://ornek-isil-cagrioglu.example/hakkinda", "https://erased.invalid/"],
    ["https://ornek.example/hakkinda", "https://ornek.example/hakkinda"],
  ])("%s", (address, blank) => expect(blankAddress(address, NAME)).toBe(blank));
});
