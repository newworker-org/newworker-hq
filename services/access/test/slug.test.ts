import { slug as slugShape } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { SLUG_MAX, slugFromName } from "../src/slug.js";

describe("a slug from a name", () => {
  it.each([
    ["Örnek Gıda Sanayi ve Ticaret A.Ş.", "ornek-gida-sanayi-ve-ticaret-a-s"],
    ["ÖRNEK İŞLETME", "ornek-isletme"],
    ["IĞDIR ÖRNEK ÇİFTLİĞİ", "igdir-ornek-ciftligi"],
    ["ığdır örnek çiftliği", "igdir-ornek-ciftligi"],
    ["Şişli Örnek Üretim", "sisli-ornek-uretim"],
    ["Örnek Ağ Güvenliği", "ornek-ag-guvenligi"],
    ["Örnek Café Crème", "ornek-cafe-creme"],
    ["Örnek Straße", "ornek-strasse"],
    ["Örnek Łódź Øresund", "ornek-lodz-oresund"],
    ["  Örnek   &   Ortak  ", "ornek-ortak"],
    ["Örnek-—-Ortak", "ornek-ortak"],
    ["Örnek 2026", "ornek-2026"],
    ["Örnek ﬁnans", "ornek-finans"],
  ])("%s → %s", (name, want) => {
    expect(slugFromName(name)).toBe(want);
    expect(slugShape.safeParse(want).success).toBe(true);
  });

  it.each(["", "   ", "!!!", "—", "漢字", "🙂"])("nothing usable in %j: empty", (name) => {
    expect(slugFromName(name)).toBe("");
  });

  it("a long name is cut to the contract's length, without a dash at the end", () => {
    const name = `Örnek${"a".repeat(74)} Örnek`; // 79 letters, then a dash as the 80th
    const slug = slugFromName(name);
    expect(slug).toBe(`ornek${"a".repeat(74)}`);
    expect(slugFromName("Örnek ".repeat(20)).length).toBeLessThanOrEqual(SLUG_MAX);
    expect(slugShape.safeParse(slugFromName("Örnek ".repeat(20))).success).toBe(true);
  });
});
