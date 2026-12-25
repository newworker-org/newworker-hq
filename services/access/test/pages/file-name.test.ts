import { describe, expect, it } from "vitest";
import { fileTitle } from "../../src/pages/file-name.js";

describe("what a file is called", () => {
  it("is what the link to it says: a file often keeps the title of the one it was made from", () => {
    expect(fileTitle({ words: "30 Eylül 2026 Konsolide Rapor" }, "30.06.2022")).toBe(
      "30 Eylül 2026 Konsolide Rapor",
    );
    expect(fileTitle({ words: "Faaliyet raporu (PDF, 2 MB)" }, "Sunum")).toBe(
      "Faaliyet raporu (PDF, 2 MB)",
    );
  });

  it("is what stands beside the link, where the link is an icon and these words say more than a day", () => {
    const row = "Finansal rapor - 30 Eylül 2026";
    expect(fileTitle({ words: "", row }, "Sunum")).toBe(row);
    expect(fileTitle({ words: "pdf icon", row }, "Sunum")).toBe(row);
    expect(fileTitle({ words: "", row: "30.09.2026" }, "Örnek Saat Bülteni")).toBe(
      "Örnek Saat Bülteni",
    );
  });

  it("is its own title where no link led to it", () => {
    expect(fileTitle(null, "Örnek Saat Bülteni")).toBe("Örnek Saat Bülteni");
  });

  it.each([
    "",
    "PDF",
    "İndir",
    "indir (2,4 MB)",
    "Raporu görüntüle",
    "PDF için tıklayınız",
    "Dosyayı İNDİRİN",
    "2026",
    "Download file",
    "PDF simgesi",
  ])("is its own title where the link says nothing: %j", (words) => {
    expect(fileTitle({ words }, "Örnek Saat Bülteni")).toBe("Örnek Saat Bülteni");
  });
});
