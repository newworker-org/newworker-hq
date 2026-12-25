import { describe, expect, it } from "vitest";
import { fileTitle } from "../../src/pages/file-name.js";

describe("what a file is called", () => {
  it("is what the link to it says: a file often keeps the title of the one it was made from", () => {
    expect(fileTitle("30 Eylül 2026 Konsolide Rapor", "30.06.2022")).toBe(
      "30 Eylül 2026 Konsolide Rapor",
    );
    expect(fileTitle("Faaliyet raporu (PDF, 2 MB)", "Sunum")).toBe("Faaliyet raporu (PDF, 2 MB)");
  });

  it.each([
    null,
    "",
    "PDF",
    "İndir",
    "indir (2,4 MB)",
    "Raporu görüntüle",
    "PDF için tıklayınız",
    "Dosyayı İNDİRİN",
    "2026",
    "Download file",
  ])("is its own title where the link says nothing: %j", (words) => {
    expect(fileTitle(words, "Örnek Saat Bülteni")).toBe("Örnek Saat Bülteni");
  });
});
