// The pages inside one file (src/pages/sheets.ts). Pure.

import { describe, expect, it } from "vitest";
import { atSheet, isSilent, numbered, sheetIn, sheetOf } from "../../src/pages/sheets.js";

const FILE = "Birinci sayfa.\nFilmin adı\f“Örnek Film” oldu.\f\fDördüncü sayfa.";

describe("the pages of a file", () => {
  it("have their number before their words, also one without words", () => {
    expect(numbered(FILE)).toBe(
      [
        "[page 1 of the file]\nBirinci sayfa.\nFilmin adı",
        "[page 2 of the file]\n“Örnek Film” oldu.",
        "[page 3 of the file shows no words, so it may be a picture]",
        "[page 4 of the file]\nDördüncü sayfa.",
      ].join("\n"),
    );
    expect(numbered("Bir sayfa\niki satır")).toBe("Bir sayfa\niki satır");
  });

  it("that carry nothing but their number may be a picture too", () => {
    expect(numbered("Sayfa 1\fYönetim kurulu toplandı.")).toBe(
      "[page 1 of the file shows no words, so it may be a picture]\nSayfa 1\n[page 2 of the file]\nYönetim kurulu toplandı.",
    );
    expect(["", " 12 / 45 ", "Sayfa 3"].map(isSilent)).toEqual([true, true, true]);
    expect(["Saygılarımızla", "Örnek Saat oldu."].map(isSilent)).toEqual([false, false]);
  });

  it("say on which of them a quote begins, also one that runs over to the next", () => {
    expect(sheetOf(FILE, "Dördüncü sayfa")).toBe(4);
    expect(sheetOf(FILE, '"Örnek Film"')).toBe(2);
    expect(sheetOf(FILE, "Filmin adı “Örnek Film” oldu")).toBe(1);
    expect(sheetOf(FILE, "Beşinci")).toBeNull();
    expect(sheetOf("Bir sayfa", "Bir")).toBeNull();
  });

  it("have an address of their own", () => {
    const at = "https://ornek.example/bulten.pdf";
    expect(atSheet(at, 2)).toBe(`${at}#page=2`);
    expect(atSheet(`${at}#page=2`, 3)).toBe(`${at}#page=3`);
    expect(atSheet(at, null)).toBe(at);
    expect([sheetIn(`${at}#page=12`), sheetIn(at), sheetIn(`${at}#page=0`)]).toEqual([
      12,
      null,
      null,
    ]);
  });
});
