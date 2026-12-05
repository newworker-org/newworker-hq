// The pieces of "pnpm search:compare" that need no database (src/search/compare.ts, src/cli/search-compare.ts).
import { existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { searchCompare } from "../src/cli/search-compare.js";
import {
  assertOutsideRepo,
  type EngineRun,
  overlap,
  parseQuestions,
  queryTable,
  writeNewFile,
} from "../src/search/compare.js";

const REPO = join(import.meta.dirname, "..", "..", "..");
const result = (rank: number, url: string, title = `Örnek ${rank}`) => ({
  rank,
  title,
  url,
  snippet: null,
  pageDate: null,
});

describe("where the gold sets may be", () => {
  it("refuses a path inside the repository, also one that does not exist yet and one reached by a link", () => {
    expect(() => assertOutsideRepo(join(REPO, "gold.yaml"), REPO, "The questions file")).toThrow(
      /outside the repository/,
    );
    expect(() =>
      assertOutsideRepo(join(REPO, "docs", "yeni", "cikti.md"), REPO, "The output file"),
    ).toThrow(/outside/);
    const dir = mkdtempSync(join(tmpdir(), "ornek-compare-"));
    symlinkSync(REPO, join(dir, "kisayol"));
    expect(() => assertOutsideRepo(join(dir, "kisayol", "gold.yaml"), REPO, "x")).toThrow(
      /outside/,
    );
  });
  it("refuses a name that only starts with two dots, inside the repository", () => {
    expect(() => assertOutsideRepo(join(REPO, "..gold.yaml"), REPO, "x")).toThrow(/outside/);
    expect(() => assertOutsideRepo(join(REPO, "..x", "gold.yaml"), REPO, "x")).toThrow(/outside/);
  });
  it("refuses a dangling link that points into the repository, where a write would land", () => {
    const dir = mkdtempSync(join(tmpdir(), "ornek-compare-"));
    symlinkSync(join(REPO, "ornek-yok.md"), join(dir, "out.md"));
    expect(() => assertOutsideRepo(join(dir, "out.md"), REPO, "The output file")).toThrow(
      /outside/,
    );
    // A link in the middle of a path that does not exist yet, too.
    symlinkSync(join(REPO, "ornek-yok-klasor"), join(dir, "klasor"));
    expect(() => assertOutsideRepo(join(dir, "klasor", "a.md"), REPO, "x")).toThrow(/outside/);
  });
  it("takes a folder next to the repository whose name starts like it", () => {
    const dir = mkdtempSync(join(tmpdir(), "ornek-compare-"));
    expect(() => assertOutsideRepo(join(dir, "..gold.yaml"), REPO, "x")).not.toThrow();
  });
  it("writes a result file once: never over a file, never through a link", () => {
    const dir = mkdtempSync(join(tmpdir(), "ornek-compare-"));
    const out = join(dir, "out.md");
    writeNewFile(out, "bir");
    expect(readFileSync(out, "utf8")).toBe("bir");
    expect(() => writeNewFile(out, "iki")).toThrow(/EEXIST/);
    expect(readFileSync(out, "utf8")).toBe("bir");
    const target = join(dir, "hedef.md");
    symlinkSync(target, join(dir, "kisayol.md"));
    expect(() => writeNewFile(join(dir, "kisayol.md"), "x")).toThrow(/symbolic link/);
    expect(existsSync(target)).toBe(false);
  });
  it("takes a path outside it", () => {
    const dir = mkdtempSync(join(tmpdir(), "ornek-compare-"));
    expect(() => assertOutsideRepo(join(dir, "gold.yaml"), REPO, "x")).not.toThrow();
  });
  it("makes the command stop before it reads the file, signs in or searches", async () => {
    const said: string[] = [];
    const inside = join(REPO, "docs", "gold-ornek.yaml");
    const status = await searchCompare(
      {},
      ["--questions", inside, "--out", join(tmpdir(), "ornek-out.md")],
      (l) => said.push(l),
    );
    expect(status).toBe(2);
    expect(said.join("\n")).toMatch(/outside the repository/);
    const dir = mkdtempSync(join(tmpdir(), "ornek-compare-"));
    writeFileSync(join(dir, "q.yaml"), "- company: Örnek A.Ş.\n  queries: [a]\n");
    const again: string[] = [];
    expect(
      await searchCompare(
        {},
        ["--questions", join(dir, "q.yaml"), "--out", join(REPO, "cikti.md")],
        (l) => again.push(l),
      ),
    ).toBe(2);
    expect(again.join("\n")).toMatch(/outside the repository/);
    expect(await searchCompare({}, [], () => {})).toBe(2);
  });
});

describe("the questions file", () => {
  it("is a list of companies with queries, or the same under companies", () => {
    const list = '- company: Örnek A.Ş.\n  queries: ["Örnek A.Ş. adres", "Örnek A.Ş. kuruluş"]\n';
    expect(parseQuestions(list)).toEqual([
      { company: "Örnek A.Ş.", queries: ["Örnek A.Ş. adres", "Örnek A.Ş. kuruluş"] },
    ]);
    expect(parseQuestions(`companies:\n${list.replace(/^/gm, "  ")}`)).toHaveLength(1);
  });
  it("refuses a company with no queries and an unknown key", () => {
    expect(() => parseQuestions("- company: Örnek\n  queries: []\n")).toThrow(/not valid/);
    expect(() => parseQuestions("- company: Örnek\n  queries: [a]\n  note: x\n")).toThrow(
      /not valid/,
    );
  });
});

describe("the table of a query", () => {
  const claude: EngineRun = {
    engine: "claude",
    ok: true,
    costUsd: "0.01",
    results: [result(1, "https://a.example.com/"), result(2, "https://b.example.com/x#y")],
  };
  const serper: EngineRun = {
    engine: "serper",
    ok: true,
    costUsd: "0.001",
    results: [
      result(1, "https://B.example.com/x/", "Örnek | bar"),
      result(2, "https://c.example.com/"),
    ],
  };

  it("counts the overlap by the compared address", () => {
    expect(overlap(claude, serper)).toEqual({ shared: 1, a: 2, b: 2 });
  });
  it("lists rank, title, address and engine for each result, marks the shared one", () => {
    const md = queryTable("Örnek A.Ş.", "Örnek adres", [claude, serper]);
    expect(md).toContain("### Örnek A.Ş.: Örnek adres");
    expect(md).toContain("| claude | 1 | Örnek 1 | https://a.example.com/ | no |");
    expect(md).toContain("| claude | 2 | Örnek 2 | https://b.example.com/x#y | yes |");
    expect(md).toContain("| serper | 1 | Örnek \\| bar | https://B.example.com/x/ | yes |");
    expect(md).toContain("Overlap: 1 addresses in both (claude gave 2, serper gave 2).");
  });
  it("says so when one engine ran alone or failed", () => {
    expect(queryTable("Örnek", "q", [claude])).toContain("Only claude ran");
    const failed: EngineRun = { engine: "serper", ok: false, reason: "serper answered 403" };
    expect(queryTable("Örnek", "q", [claude, failed])).toContain(
      "| serper | - | no result: serper answered 403 | - | - |",
    );
  });
});
