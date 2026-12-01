import { expect, it } from "vitest";
import { foldName } from "./fold.js";

// The same rule as services/access/src/work/fold.ts: `latin(fold(text))`. The app keeps its own
// copy, so a change there must come here too. These pairs are the ones the bar relies on.
it('"Isik" finds "Işık": both come out the same', () => {
  expect(foldName("Isik")).toBe("isik");
  expect(foldName("Işık")).toBe("isik");
  expect(foldName("ışık")).toBe("isik");
  expect(foldName("IŞIK")).toBe("isik");
});

it("Turkish capitals first: İ is i, I is ı, and then both are plain i", () => {
  expect(foldName("İstanbul")).toBe("istanbul");
  expect(foldName("ISPARTA")).toBe("isparta");
  expect(foldName("İNCİR")).toBe("incir");
});

it("ç ğ ö ş ü and the circumflex letters become c g o s u a i u", () => {
  expect(foldName("Çağrı Öğüt Şükrü")).toBe("cagri ogut sukru");
  expect(foldName("Kâğıt Hîle Hû")).toBe("kagit hile hu");
});

it("a letter typed as a base plus an accent folds like the composed one", () => {
  expect(foldName("Şirket".normalize("NFD"))).toBe("sirket");
  expect(foldName("Örnek Işık".normalize("NFD"))).toBe("ornek isik");
});

it("keeps digits and punctuation, and trims the ends", () => {
  expect(foldName("  Örnek A.Ş. 2  ")).toBe("ornek a.s. 2");
  expect(foldName("")).toBe("");
});
