// A stop rule that code answers from one of the customer's own lists (src/customer/listed.ts). Pure.

import { describe, expect, it } from "vitest";
import { eachOnce, findListed, saysOf } from "../../src/customer/listed.js";

const entry = (name: string, address?: string) => ({ name, ...(address ? { address } : {}) });
const brand = (names: string[], address: string | null = null) => ({ names, address });

describe("names in a row", () => {
  it("each company once, as it was first written, with its form or without", () => {
    expect(
      eachOnce([
        ...["Örnek Saat", "Örnek Holding A.Ş.", "ÖRNEK HOLDİNG", "Örnek Holding"],
        ...["Örnek Saat Sanayi ve Ticaret A.Ş.", "Örnek Holding Cam", " ", "A.Ş."],
      ]),
    ).toEqual(["Örnek Saat", "Örnek Holding A.Ş.", "Örnek Holding Cam", "A.Ş."]);
    expect(eachOnce([])).toEqual([]);
  });
});

describe("a brand on a list", () => {
  it.each<[string, string, string]>([
    ["the same letters", "Örnek Teneke", "Örnek Teneke"],
    ["large letters and no Turkish ones", "ÖRNEK TENEKE", "Ornek Teneke"],
    ["marks between the words", "Örnek-Teneke", "Örnek Teneke"],
  ])("%s: the same name", (_, listed, name) => {
    expect(findListed([entry(listed)], brand([name]))).toEqual({ how: "same", name: listed });
  });

  it.each<[string, string, string]>([
    ["the company's form behind it", "Örnek Teneke", "Örnek Teneke Sanayi A.Ş."],
    ["a longer name on the list", "Örnek Teneke Sanayi A.Ş.", "Örnek Teneke"],
    ["written as one word", "Örnek Teneke", "ÖrnekTeneke"],
    ["one letter off", "Örnek Teneke", "Örnek Tenek"],
    ["two letters changed places", "Örnek Teneke", "Örnek Tenkee"],
    ["a trade made of the name", "Örnek Teneke", "Örnek Tenekecilik"],
    ["the name with an ending", "Örnek Teneke", "Örnek Tenekeleri"],
    ["the list's own name with the ending", "Örnek Tenekecilik", "Örnek Teneke"],
    ["an ending that softens the last letter", "Örnek Kitap", "Örnek Kitabı"],
    ["one word with an ending", "Teneke", "Tenekecilik A.Ş."],
    ["an initial for a word", "Örnek Teneke", "Ö. Teneke"],
    ["an initial on the list", "Ö. Teneke San. ve Tic. Ltd. Şti.", "Örnek Teneke"],
  ])("%s: a similar name", (_, listed, name) => {
    expect(findListed([entry(listed)], brand([name]))).toEqual({ how: "similar", name: listed });
  });

  it.each<[string, string, string]>([
    ["one word in common", "Örnek Teneke", "Örnek Ambalaj"],
    ["a word inside a word", "Ar", "Arda Cam"],
    ["short names one letter apart", "Ada", "Oda"],
    ["a longer word that only begins the same", "Mavi", "Mavişehir Cam"],
    ["the letters of a company's form are no initials", "Örnek Teneke A.Ş.", "Örnek Ambalaj"],
    ["only initials", "Ö. T.", "Örnek Teneke"],
  ])("%s: another brand", (_, listed, name) => {
    expect(findListed([entry(listed)], brand([name]))).toBeNull();
  });

  const at = (listed: string, address: string) =>
    findListed([entry("Örnek Teneke", listed)], brand(["Başka Ad"], address))?.how ?? null;

  it.each<[string, string, string]>([
    [
      "with and without www and the last slash",
      "http://www.ornek.example/",
      "https://ornek.example",
    ],
    ["a page in another language", "https://ornek.example", "https://ornek.example/tr"],
    ["its first file", "https://ornek.example", "https://ornek.example/index.html"],
    ["where a visitor came from", "https://ornek.example", "https://ornek.example?utm_source=x"],
    ["a page on the list", "https://ornek.example/hakkimizda", "https://ornek.example"],
  ])("%s: the same site is the same brand, whatever its name", (_, listed, address) => {
    expect(at(listed, address)).toBe("same");
  });

  it.each<[string, string, string]>([
    ["a site under it", "https://ornek-teneke.example", "https://shop.ornek-teneke.example"],
    ["two sites under one", "https://b2b.ornek-teneke.com.tr", "https://shop.ornek-teneke.com.tr"],
    ["without the hyphen", "https://ornek-teneke.example", "https://ornekteneke.example"],
    ["another ending", "https://ornek-teneke.com", "https://ornekteneke.com.tr/tr"],
  ])("%s: a similar one, and a person is asked", (_, listed, address) => {
    expect(at(listed, address)).toBe("similar");
  });

  it.each<[string, string, string]>([
    ["another site", "https://ornek-teneke.example", "https://ornek-cam.example"],
    [
      "another company of the same country",
      "https://ornek-teneke.com.tr",
      "https://ornek-cam.com.tr",
    ],
    [
      "two shops on one market",
      "https://trendyol.com/magaza/a-1",
      "https://www.trendyol.com/magaza/b-2",
    ],
    ["two accounts of one network", "https://instagram.com/ornek", "https://instagram.com/baska"],
    ["two shops of one shop system", "https://ornek.myshopify.com", "https://baska.myshopify.com"],
  ])("%s: another brand", (_, listed, address) => {
    expect(at(listed, address)).toBeNull();
  });

  it("on a site of many brands the same page is the same brand", () => {
    expect(at("https://trendyol.com/magaza/a-1", "https://www.trendyol.com/magaza/a-1/")).toBe(
      "same",
    );
    expect(at("https://ornek.myshopify.com", "https://ornek.myshopify.com/tr")).toBe("same");
  });

  it("for a team whose case is one page, another page of the site is another case, and the site itself is close", () => {
    const at = (path: string) => `https://ornek-emlak.example${path}`;
    const found = (listed: string, mine: string) =>
      findListed([entry("Örnek", at(listed))], brand(["Başka Yer"], at(mine)), "page")?.how ?? null;
    expect(found("/ilan/101", "/ilan/101/")).toBe("same");
    expect(found("/ilan/101", "/ilan/101?utm_source=x")).toBe("same");
    expect(found("/ilan/101", "/ilan/102")).toBeNull();
    expect(found("/ilan/101", "/ilan/1010")).toBeNull();
    expect(found("/ilan?no=1", "/ilan?no=2")).toBeNull();
    // Whoever puts a whole site on the list means its pages too, so a person is asked.
    expect(found("", "/ilan/101")).toBe("similar");
  });

  it("a long word that looks like nothing but endings is answered at once", () => {
    const long = `ana${"na".repeat(90)}x`;
    expect(findListed([entry("Ana Cam")], brand([`${long} Cam`]))).toBeNull();
  });

  it("every name counts, and the same one comes before a similar one", () => {
    const list = [entry("Örnek Teneke Sanayi"), entry("Örnek Holding")];
    expect(findListed(list, brand(["Örnek Teneke", "Örnek Holding"]))).toEqual({
      how: "same",
      name: "Örnek Holding",
    });
  });

  it("an empty list holds nobody, and a name without letters is no name", () => {
    expect(findListed([], brand(["Örnek"]))).toBeNull();
    expect(findListed([entry("!")], brand(["?"]))).toBeNull();
  });
});

describe("what it says", () => {
  const at = { list: "never_contact" as const, day: "2026-12-25" };
  it("names the list and its day", () => {
    expect(saysOf({ ...at, language: "tr", size: 0, found: null })).toBe(
      "Aranmayacaklar listenize bakıldı (25.12.2026): liste boş.",
    );
    expect(saysOf({ ...at, language: "tr", size: 3, found: null })).toBe(
      "Aranmayacaklar listenize bakıldı (25.12.2026): 3 ad var, bu ad yok.",
    );
    expect(
      saysOf({
        ...{ list: "clients", day: at.day, language: "tr", size: 3 },
        found: { how: "same", name: "Örnek Teneke" },
      }),
    ).toBe("Müşteri listenize bakıldı (25.12.2026): “Örnek Teneke” orada.");
    expect(
      saysOf({
        ...{ ...at, language: "tr", size: 3 },
        found: { how: "similar", name: "Örnek Teneke" },
      }),
    ).toBe("Aranmayacaklar listenize bakıldı (25.12.2026): “Örnek Teneke” buna benziyor.");
  });

  it("in English for a team of any other language", () => {
    expect(saysOf({ ...at, language: "en", size: 0, found: null })).toBe(
      "Looked at your list of brands never to contact (2026-12-25): it is empty.",
    );
  });
});
