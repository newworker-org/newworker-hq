// A stop rule that code answers from one of the customer's own lists (src/customer/listed.ts). Pure.

import { describe, expect, it } from "vitest";
import { findListed, saysOf } from "../../src/customer/listed.js";

const entry = (name: string, address?: string) => ({ name, ...(address ? { address } : {}) });
const brand = (names: string[], address: string | null = null) => ({ names, address });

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
  ])("%s: a similar name", (_, listed, name) => {
    expect(findListed([entry(listed)], brand([name]))).toEqual({ how: "similar", name: listed });
  });

  it.each<[string, string, string]>([
    ["one word in common", "Örnek Teneke", "Örnek Ambalaj"],
    ["a word inside a word", "Ar", "Arda Cam"],
    ["short names one letter apart", "Ada", "Oda"],
  ])("%s: another brand", (_, listed, name) => {
    expect(findListed([entry(listed)], brand([name]))).toBeNull();
  });

  it("the same address is the same brand, whatever its name", () => {
    const list = [entry("Örnek Teneke", "http://www.ornek-teneke.example/")];
    expect(findListed(list, brand(["Başka Ad"], "https://ornek-teneke.example"))).toEqual({
      how: "same",
      name: "Örnek Teneke",
    });
    expect(findListed(list, brand(["Başka Ad"], "https://ornek-cam.example"))).toBeNull();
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
    ).toBe("Aranmayacaklar listenize bakıldı (25.12.2026): benzer bir ad var, “Örnek Teneke”.");
  });

  it("in English for a team of any other language", () => {
    expect(saysOf({ ...at, language: "en", size: 0, found: null })).toBe(
      "Looked at your list of brands never to contact (2026-12-25): it is empty.",
    );
  });
});
