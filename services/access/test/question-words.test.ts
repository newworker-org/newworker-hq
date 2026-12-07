import { describe, expect, it } from "vitest";
import { questionWords } from "../src/data/answer.js";

// Review SW6-2, finding 4: the name match of a follow-up works on whole words, never inside one.
describe("questionWords", () => {
  it("folds Turkish letters and keeps whole words between single spaces", () => {
    expect(questionWords("İŞLEM Örnek Bursa Ambalaj A.Ş. için?")).toBe(
      " islem ornek bursa ambalaj a s icin ",
    );
  });
  it("leaves out the word right after a pointer, which refers back", () => {
    expect(questionWords("Bu vade artık hangi tarihten beri geçerli?")).toBe(
      " bu  artik hangi tarihten beri gecerli ",
    );
    expect(questionWords("Şu sözleşme ne zaman bitiyor?")).toContain(" ne zaman ");
    expect(questionWords("Şu sözleşme ne zaman bitiyor?")).not.toContain("sozlesme");
  });
  it("a short word inside a longer one is not a word of its own", () => {
    expect(questionWords("Artık yanan ışık").includes(" art ")).toBe(false);
  });
});
