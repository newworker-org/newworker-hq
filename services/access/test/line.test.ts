// S3: the line in front of a passage. Made-up "Örnek" text only.
import { describe, expect, it } from "vitest";
import { companyLine, LINE_MAX, lineText, passageLine } from "../src/load/line.js";

const base = {
  title: "Örnek Defne Tekstil A.Ş. iç belgesi",
  context: null,
  firstBody: null,
  docDate: null,
  dateBasis: null,
};

describe("companyLine", () => {
  it("finds a company name near the top", () => {
    expect(companyLine("# Örnek Portakal Madencilik A.Ş. iç belgesi\n\n# Konu")).toBe(
      "Örnek Portakal Madencilik A.Ş.",
    );
  });
  it("finds a body when there is no company", () => {
    expect(companyLine("BAYBURT ÜNİVERSİTESİ KÜLTÜR MERKEZİ YÖNETMELİĞİ")).toBe(
      "BAYBURT ÜNİVERSİTESİ",
    );
  });
  it("answers null when the top says nothing, and looks only at the first 600 characters", () => {
    expect(companyLine("Örnek cümle, hiçbir şey söylemiyor.")).toBeNull();
    expect(companyLine(`${"x ".repeat(400)} Örnek Gül Gıda A.Ş.`)).toBeNull();
    expect(companyLine(null)).toBeNull();
  });
});

describe("passageLine", () => {
  it("joins title, headings and a stated date; leaves out a file date", () => {
    const p = { ...base, context: "Örnek belge > Bölüm bir > Ücretler", docDate: "2024-03-02" };
    expect(passageLine({ ...p, dateBasis: "stated" })).toBe(
      "Örnek belge > Bölüm bir > Ücretler · 2024-03-02",
    );
    expect(passageLine({ ...p, dateBasis: "file" })).toBe("Örnek belge > Bölüm bir > Ücretler");
  });
  it("adds the company only when the title does not say it", () => {
    const first = "Örnek Gül Gıda A.Ş. hakkında kısa not";
    expect(passageLine({ ...base, context: "Kısa bir not belgesi", firstBody: first })).toBe(
      "Kısa bir not belgesi · Örnek Gül Gıda A.Ş.",
    );
    expect(passageLine({ ...base, context: "Örnek Gül Gıda A.Ş. notu", firstBody: first })).toBe(
      "Örnek Gül Gıda A.Ş. notu",
    );
  });
  it("takes the title line of the first passage when the title is a code", () => {
    expect(
      passageLine({
        ...base,
        title: "8.5.16605",
        context: "8.5.16605",
        firstBody: "ÖRNEK KURUM YÖNETMELİĞİ\n\nMADDE 1",
      }),
    ).toContain("ÖRNEK KURUM YÖNETMELİĞİ");
  });
  it("is null when nothing is known, and never longer than the cap", () => {
    expect(
      passageLine({ title: "", context: null, firstBody: null, docDate: null, dateBasis: null }),
    ).toBeNull();
    const long = passageLine({
      ...base,
      context: ["Başlık", ..."abcdefgh".split("").map((c) => c.repeat(60))].join(" > "),
    });
    expect((long ?? "").length).toBeLessThanOrEqual(LINE_MAX);
  });
});

describe("leaving the company part out", () => {
  it("drops a title that is the company line, and the company part, and keeps headings and date", () => {
    const p = {
      ...base,
      context: "Örnek Defne Tekstil A.Ş. iç belgesi > Bölüm bir",
      firstBody: "Örnek Defne Tekstil A.Ş. iç belgesi",
      docDate: "2024-03-02",
      dateBasis: "stated",
    };
    expect(passageLine(p)).toBe("Örnek Defne Tekstil A.Ş. iç belgesi > Bölüm bir · 2024-03-02");
    expect(passageLine(p, { leaveOutCompany: true })).toBe("Bölüm bir · 2024-03-02");
    expect(
      passageLine({ ...p, context: null, docDate: null }, { leaveOutCompany: true }),
    ).toBeNull();
  });
});

describe("lineText", () => {
  it("puts the line in front, the body untouched", () => {
    expect(lineText("Satır", "Gövde")).toBe("Satır\nGövde");
    expect(lineText(null, "Gövde")).toBe("Gövde");
  });
});

describe("the switch for the line as a block's title", () => {
  it("is off in config/search.yaml and when the key is missing, on when set", async () => {
    const { mkdtempSync, readFileSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { readSearchConfig } = await import("../src/work/search-config.js");
    expect(readSearchConfig().passageLine).toBe(false);
    const real = readFileSync(
      join(import.meta.dirname, "..", "..", "..", "config", "search.yaml"),
      "utf8",
    );
    const dir = mkdtempSync(join(tmpdir(), "hq-search-"));
    const file = join(dir, "search.yaml");
    writeFileSync(file, real.replace(/^passage_line: false$/m, ""));
    expect(readSearchConfig(file).passageLine).toBe(false);
    writeFileSync(file, real.replace(/^passage_line: false$/m, "passage_line: true"));
    expect(readSearchConfig(file).passageLine).toBe(true);
  });
});
