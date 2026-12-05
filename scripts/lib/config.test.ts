import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUDGET_SCOPES, ROUTING_JOBS } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { CONFIG_DIR, loadConfig } from "./config.js";

const of = <T extends { brain_kind: string }>(rows: T[], kind: string) =>
  rows.filter((r) => r.brain_kind === kind);

describe("the files in config/", () => {
  const config = loadConfig();

  it("has the eight sections of a company Brain, in order, with Pain and Fit for us only", () => {
    const company = of(config.sections, "company");
    expect(company.map((s) => s.code).join("")).toBe("IBDNPYHF");
    expect(company.map((s) => s.pos)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(company.map((s) => s.name)).toEqual([
      "Kimlik",
      "Pazar",
      "Operasyon",
      "Ağ",
      "İnsanlar",
      "Para ve kurallar",
      "Sorunlar",
      "Uygunluk",
    ]);
    expect(company.filter((s) => s.us_only).map((s) => s.code)).toEqual(["H", "F"]);
    // Six areas have a data colour of their own; the two grey ones are ours only.
    expect(new Set(company.filter((s) => !s.us_only).map((s) => s.color)).size).toBe(6);
  });

  it("has the core types and three packs, each type in an area of a company Brain", () => {
    const byPack = (pack: string) => config.types.filter((t) => t.pack === pack).map((t) => t.key);
    expect(byPack("core")).toEqual([
      "kisi",
      "proje",
      "karar",
      "ders",
      "teklif",
      "urun",
      "kurum",
      "sistem",
      "belge",
    ]);
    expect(byPack("ulasim")).toEqual(["hat", "arac", "onay"]);
    expect(byPack("uretim")).toEqual(["makine", "hat", "tesis"]);
    expect(byPack("ajans")).toEqual(["kampanya", "marka"]);
    expect(config.types.find((t) => t.pack === "core" && t.key === "kisi")?.base).toBe("role");
  });

  it("has the seven sections of our own Brain, in order", () => {
    expect(
      of(config.sections, "own")
        .map((s) => s.code)
        .join(""),
    ).toBe("MRODCYL");
  });

  it("has 32 company questions and 14 of our own, each in a section that exists", () => {
    expect(of(config.questions, "company")).toHaveLength(32);
    expect(of(config.questions, "own")).toHaveLength(14);
    for (const q of config.questions) {
      const section = config.sections.find(
        (s) => s.brain_kind === q.brain_kind && s.code === q.section_code,
      );
      expect(section, `${q.brain_kind} ${q.code}`).toBeDefined();
    }
  });

  it("routes the reporter's job, report, to a model", () => {
    expect(config.routes.find((r) => r.job === "report")?.model).toBe("claude-sonnet-5-5");
  });

  it("routes every job from the events contract to a model", () => {
    // Model names live only in config/, so this test names none.
    expect(config.routes.map((r) => r.job).sort()).toEqual([...ROUTING_JOBS].sort());
    for (const r of config.routes) expect(r.model, r.job).not.toBe("");
  });

  it("has the five caps", () => {
    expect(config.budgets.map((b) => b.scope).sort()).toEqual([...BUDGET_SCOPES].sort());
    expect(Object.fromEntries(config.budgets.map((b) => [b.scope, b.usd]))).toEqual({
      "run:light": 3,
      "run:standard": 12,
      "run:deep": 40,
      month: 150,
      ask: 0.5,
    });
  });
});

describe("the loader refuses a broken file", () => {
  const copy = () => {
    const dir = mkdtempSync(join(tmpdir(), "hq-config-"));
    cpSync(CONFIG_DIR, dir, { recursive: true });
    return dir;
  };
  const edit = (dir: string, file: string, change: (text: string) => string) =>
    writeFileSync(join(dir, file), change(readFileSync(join(dir, file), "utf8")));

  it("a job without a model", () => {
    const dir = copy();
    edit(dir, "models.yaml", (t) => t.replace(/^ {2}argue: .*\n/m, ""));
    expect(() => loadConfig(dir)).toThrow(/models\.yaml/);
  });

  it("takes a team cap, and refuses any other scope the five do not name", () => {
    const dir = copy();
    edit(dir, "budgets.yaml", (t) => `${t}  "team:ornek-ekip": 20\n`);
    expect(loadConfig(dir).budgets.map((b) => b.scope)).toContain("team:ornek-ekip");
    edit(dir, "budgets.yaml", (t) => `${t}  weekly: 5\n`);
    expect(() => loadConfig(dir)).toThrow(/unknown budget scope "weekly"/);
  });

  it("a type in an area that does not exist", () => {
    const dir = copy();
    edit(dir, "types/core.yaml", (t) => t.replace("area: P", "area: Z"));
    expect(() => loadConfig(dir)).toThrow(/no area Z/);
  });

  it("a pack that takes a core key", () => {
    const dir = copy();
    edit(dir, "types/packs/ajans.yaml", (t) => t.replace("key: marka", "key: kisi"));
    expect(() => loadConfig(dir)).toThrow(/core type already/);
  });

  it("a type with a kind that is not a thing kind", () => {
    const dir = copy();
    edit(dir, "types/core.yaml", (t) => t.replace("base: role", "base: person"));
    expect(() => loadConfig(dir)).toThrow(/core\.yaml/);
  });

  it("a question in a section that does not exist", () => {
    const dir = copy();
    edit(dir, "questions.yaml", (t) => t.replace("code: I1", "code: Z1"));
    expect(() => loadConfig(dir)).toThrow(/no section Z/);
  });

  const price =
    'prices:\n  - model: ornek-model\n    valid_from: "2026-11-26"\n    usd_in: 1\n    usd_out: 2\n';

  // The price list in the copy is replaced by one sample entry.
  const onlyPrice = (text: string, entry: string) => {
    const at = text.search(/^prices:$/m);
    if (at < 0) throw new Error("config/models.yaml has no prices list");
    return text.slice(0, at) + entry;
  };

  it("a price without the page it came from", () => {
    const dir = copy();
    edit(dir, "models.yaml", (t) => onlyPrice(t, price));
    expect(() => loadConfig(dir)).toThrow(/models\.yaml/);
  });

  it("and takes a price that names its page", () => {
    const dir = copy();
    const source = "    source: https://example.com/ornek-prices\n";
    edit(dir, "models.yaml", (t) => onlyPrice(t, price + source));
    expect(loadConfig(dir).prices).toEqual([
      {
        model: "ornek-model",
        valid_from: "2026-11-26",
        source: "https://example.com/ornek-prices",
        usd_in: 1,
        usd_out: 2,
      },
    ]);
  });
});
