// Finding and blanking a person's name (src/customer/person-name.ts). Pure.

import { describe, expect, it } from "vitest";
import { blankAddress, blankName, hasName, hasPartOf } from "../../src/customer/person-name.js";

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
  ])("%s", (text, blank) => {
    expect(blankName(text, NAME)).toBe(blank);
    expect(hasName(text, NAME)).toBe(blank.includes("[…]"));
  });

  it("a name of signs only is found nowhere", () => {
    expect(blankName("a . b", " . ")).toBe("a . b");
  });
});

describe("a part of a name", () => {
  it.each([
    ["Sayın Çağrıoğlu'na soruldu", true],
    ["Işıl Hanım", true],
    ["ışıl ışıl bir vitrin", false], // a small letter: a plain word, not a name
    ["Işıltı", false],
    ["Kimse yok", false],
  ])("%s", (text, there) => expect(hasPartOf(text, NAME)).toBe(there));

  it("that the company's name has too is no sign of the person", () => {
    expect(hasPartOf("Örnek Ambalaj büyüyor", NAME)).toBe(true);
    expect(hasPartOf("Örnek Ambalaj büyüyor", NAME, "ÖRNEK Ambalaj")).toBe(false);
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
