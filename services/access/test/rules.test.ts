// Kurallar's read (plan 4, K.1): the house values of config/ as plain rules, and the customer's read without
// Sınırlar, money or a model name.

import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BRAIN_STATES, RULE_LINE_MAX, rulesReply } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { houseRulesFromText, type PackageLimits, rulesRead } from "../src/rules/house.js";
import { readHouseRules } from "../src/rules/house-file.js";

const CONFIG = join(import.meta.dirname, "..", "..", "..", "config");
const house = readHouseRules();
const texts = (r: ReturnType<typeof rulesRead>) =>
  r.blocks.flatMap((b) => b.lines.map((l) => l.text));
const keys = (r: ReturnType<typeof rulesRead>) =>
  r.blocks.flatMap((b) => b.lines.map((l) => l.key));

const PACK: PackageLimits = {
  month_usd: 100,
  per_team_usd: 40,
  ask_reserve_usd: 10,
  storage_bytes: 50_000_000_000,
  seats: 10,
  teams: 3,
  rounds: 8,
};

/** Every model the house names (config/models.yaml: routes), and the words a price is written with. */
function modelNames(): string[] {
  const file = load(readFileSync(join(CONFIG, "models.yaml"), "utf8"), { schema: CORE_SCHEMA }) as {
    routes: Record<string, string>;
  };
  return [...new Set(Object.values(file.routes))];
}
const MONEY = /\$|usd|dolar|€|₺/i;

/** A copy of config/ with one file changed. */
function configWith(name: string, change: (text: string) => string): string {
  const dir = mkdtempSync(join(tmpdir(), "kurallar-"));
  cpSync(CONFIG, dir, { recursive: true });
  writeFileSync(join(dir, name), change(readFileSync(join(dir, name), "utf8")));
  return dir;
}

describe("the house rules", () => {
  it("are five blocks in their order, each line one sentence of at most 90 characters", () => {
    const read = rulesReply.parse(rulesRead(house, { brain: null, view: "ours", pack: null }));
    expect(read.blocks.map((b) => b.key)).toEqual(["saklama", "kim", "onay", "bakim", "sinirlar"]);
    for (const text of texts(read)) {
      expect(text.length).toBeLessThanOrEqual(RULE_LINE_MAX);
      expect(text).toMatch(/[.]$/);
    }
    expect(new Set(keys(read)).size).toBe(keys(read).length);
  });

  it("a Brain with nothing changed has no line of its own", () => {
    for (const state of BRAIN_STATES) {
      const read = rulesRead(house, { brain: { slug: "ornek", state }, view: "ours", pack: PACK });
      expect(read.blocks.flatMap((b) => b.lines).filter((l) => l.own !== null)).toEqual([]);
    }
  });

  it("changing a value in config changes the read, with no code change", () => {
    const before = texts(rulesRead(house, { brain: null, view: "ours", pack: null }));
    expect(before).toContain("Bakım her sabah en fazla 20 öneri getirir, kalanı bekler.");
    expect(before).toContain("newworker'ın bütün harcaması ayda en fazla 150 $.");
    expect(before).toContain("Silinmesi istenen bir müşteri Beyni 14 gün bekler, sonra silinir.");

    const rules = readHouseRules(
      configWith("rules.yaml", (t) =>
        t.replace("proposals_a_morning: { value: 20", "proposals_a_morning: { value: 12"),
      ),
    );
    expect(texts(rulesRead(rules, { brain: null, view: "ours", pack: null }))).toContain(
      "Bakım her sabah en fazla 12 öneri getirir, kalanı bekler.",
    );
    const budgets = readHouseRules(
      configWith("budgets.yaml", (t) => t.replace("month: 150", "month: 175")),
    );
    expect(texts(rulesRead(budgets, { brain: null, view: "ours", pack: null }))).toContain(
      "newworker'ın bütün harcaması ayda en fazla 175 $.",
    );
    const danger = readHouseRules(
      configWith("danger.yaml", (t) => t.replace("customer: 14", "customer: 21")),
    );
    expect(texts(rulesRead(danger, { brain: null, view: "ours", pack: null }))).toContain(
      "Silinmesi istenen bir müşteri Beyni 21 gün bekler, sonra silinir.",
    );
  });

  it("a rule ruled but not yet built says so (live false), one that runs says live", () => {
    const lines = rulesRead(house, { brain: null, view: "ours", pack: null }).blocks.flatMap(
      (b) => b.lines,
    );
    expect(lines.find((l) => l.key === "keep.step_log_days")?.live).toBe(false);
    expect(lines.find((l) => l.key === "gates.leaves_house")?.live).toBe(true);
    const on = readHouseRules(
      configWith("rules.yaml", (t) =>
        t.replace(
          "step_log_days: { value: 90, live: false }",
          "step_log_days: { value: 90, live: true }",
        ),
      ),
    );
    const now = rulesRead(on, { brain: null, view: "ours", pack: null }).blocks.flatMap(
      (b) => b.lines,
    );
    expect(now.find((l) => l.key === "keep.step_log_days")?.live).toBe(true);
  });

  it("a gate with no sentence, or a value out of shape, stops the read with the file's name", () => {
    const files = (rules: string) => ({
      rules,
      budgets: readFileSync(join(CONFIG, "budgets.yaml"), "utf8"),
      packages: readFileSync(join(CONFIG, "packages.yaml"), "utf8"),
      danger: readFileSync(join(CONFIG, "danger.yaml"), "utf8"),
    });
    const rules = readFileSync(join(CONFIG, "rules.yaml"), "utf8");
    expect(() => houseRulesFromText(files(rules.replace("cap_raise:", "made_up_gate:")))).toThrow(
      /rules.yaml: gates.made_up_gate/,
    );
    expect(() => houseRulesFromText(files(rules.replace('"02:00"', '"25:00"')))).toThrow(
      /config\/rules.yaml/,
    );
  });

  it("a Brain shows only its own wait before deletion; the house shows every kind", () => {
    const wait = (r: ReturnType<typeof rulesRead>) =>
      keys(r).filter((k) => k.startsWith("keep.erase_wait."));
    expect(wait(rulesRead(house, { brain: null, view: "ours", pack: null }))).toHaveLength(5);
    expect(
      wait(rulesRead(house, { brain: { slug: "o", state: "customer" }, view: "ours", pack: null })),
    ).toEqual(["keep.erase_wait.customer"]);
    expect(
      wait(rulesRead(house, { brain: { slug: "o", state: "ours" }, view: "ours", pack: null })),
    ).toEqual(["keep.erase_wait.ours"]);
  });

  it("Sınırlar shows the Brain's package, and the house storage when it has none", () => {
    const withPack = texts(
      rulesRead(house, { brain: { slug: "o", state: "customer" }, view: "ours", pack: PACK }),
    );
    expect(withPack).toContain("Bu Beyin ayda en fazla 100 $ harcar.");
    expect(withPack).toContain("Bu Beyinde en fazla 3 ekip açık olabilir.");
    const none = texts(
      rulesRead(house, { brain: { slug: "o", state: "prospect" }, view: "ours", pack: null }),
    );
    expect(none).toContain("Bu Beynin paketi yok: 50 GB yer kullanabilir.");
  });
});

describe("the customer's read (leak test)", () => {
  const models = modelNames();

  it("has no Sınırlar, no money and no model name, for every kind of Brain and the house", () => {
    expect(models.length).toBeGreaterThan(0);
    const reads = [
      rulesRead(house, { brain: null, view: "theirs", pack: null }),
      ...BRAIN_STATES.map((state) =>
        rulesRead(house, { brain: { slug: "ornek", state }, view: "theirs", pack: PACK }),
      ),
    ];
    for (const read of reads) {
      expect(read.blocks.map((b) => b.key)).not.toContain("sinirlar");
      const whole = JSON.stringify(read);
      expect(whole).not.toMatch(MONEY);
      for (const model of models) expect(whole).not.toContain(model);
    }
  });

  it("our read for a role that does not see money keeps Sınırlar without any sum of money", () => {
    const read = rulesRead(house, {
      brain: { slug: "o", state: "customer" },
      view: "ours",
      pack: { ...PACK, month_usd: null, per_team_usd: null, ask_reserve_usd: null },
      money: false,
    });
    expect(read.blocks.map((b) => b.key)).toContain("sinirlar");
    expect(JSON.stringify(read)).not.toMatch(MONEY);
    expect(texts(read)).toContain("Bu Beyinde en fazla 10 kişi çalışabilir.");
  });

  it("our read of the same Brain does show its money", () => {
    const ours = JSON.stringify(
      rulesRead(house, { brain: { slug: "o", state: "customer" }, view: "ours", pack: PACK }),
    );
    expect(ours).toMatch(MONEY);
  });
});

describe("a Brain's own rules", () => {
  const at = "2026-12-11T09:00:00.000Z";
  const brain = { slug: "ornek-kendi", state: "customer" as const };
  const read = (own: { key: string; value: unknown }[]) =>
    rulesRead(house, {
      brain,
      view: "ours",
      pack: PACK,
      own: own.map((o) => ({ ...o, by: "Örnek Kurucu", at })),
    });
  const ownLines = (r: ReturnType<typeof rulesRead>) =>
    r.blocks.flatMap((b) => b.lines).filter((l) => l.own !== null);

  it("a changed line says its new value, who and when, and keeps the house's sentence beside it", () => {
    const plain = read([]);
    const mine = read([
      { key: "upkeep.proposals_a_morning", value: 12 },
      { key: "upkeep.night_hour", value: "03:00" },
      { key: "keep.copy_days", value: 60 },
    ]);
    const lines = ownLines(mine);
    expect(lines.map((l) => l.key).sort()).toEqual([
      "keep.copy_days",
      "upkeep.night_hour",
      "upkeep.proposals_a_morning",
    ]);
    const before = new Map(plain.blocks.flatMap((b) => b.lines).map((l) => [l.key, l.text]));
    for (const l of lines) {
      expect(l.own).toEqual({ by: "Örnek Kurucu", at, house: before.get(l.key) });
      expect(l.text).not.toBe(before.get(l.key));
      expect(l.text.length).toBeLessThanOrEqual(RULE_LINE_MAX);
    }
    // Every other line reads as the house's.
    expect(texts(mine).length).toBe(texts(plain).length);
    expect(() => rulesReply.parse(mine)).not.toThrow();
  });

  it("ignores a key that cannot change and a value out of shape", () => {
    const r = read([
      { key: "gates.leaves_house", value: false },
      { key: "constructor", value: 1 },
      { key: "upkeep.night_hour", value: "25:00" },
      { key: "keep.copy_days", value: "çok" },
    ]);
    expect(ownLines(r)).toEqual([]);
    expect(texts(r)).toEqual(texts(read([])));
  });

  it("the customer's read of a changed Brain still has no money and no model name", () => {
    const r = rulesRead(house, {
      brain,
      view: "theirs",
      pack: null,
      own: [{ key: "keep.copy_days", value: 60, by: "Örnek Kurucu", at }],
    });
    // C2.3: every rule a Brain may set for itself is one not applied yet, so the customer's read leaves it out; it
    // never names one of our people either way.
    expect(ownLines(r).length).toBe(0);
    const all = JSON.stringify(r);
    expect(all).not.toContain("Örnek Kurucu");
    expect(all).not.toMatch(MONEY);
    for (const name of modelNames()) expect(all).not.toContain(name);
  });
});

describe("the customer's read (C2.3)", () => {
  it("holds only rules that apply today; ours keeps the ones not built yet", () => {
    const ours = rulesRead(house, {
      brain: { slug: "ornek", state: "customer" },
      view: "ours",
      pack: null,
    });
    const theirs = rulesRead(house, {
      brain: { slug: "ornek", state: "customer" },
      view: "theirs",
      pack: null,
    });
    expect(ours.blocks.some((b) => b.lines.some((l) => !l.live))).toBe(true);
    expect(theirs.blocks.every((b) => b.lines.length > 0 && b.lines.every((l) => l.live))).toBe(
      true,
    );
    const built = ours.blocks
      .filter((b) => b.key !== "sinirlar")
      .flatMap((b) => b.lines.filter((l) => l.live).map((l) => l.key));
    expect(keys(theirs)).toEqual(built);
  });

  it("has no subgroup line: subgroups are ours only (S6.1)", () => {
    const at = { brain: { slug: "ornek", state: "customer" as const }, pack: null, subgroupAt: 2 };
    const own = [
      { key: "things.subgroup_at", value: 3, by: "Örnek Kurucu", at: "2026-12-11T09:00:00.000Z" },
    ];
    const ours = rulesRead(house, { ...at, view: "ours", own });
    const theirs = rulesRead(house, { ...at, view: "theirs", own });
    expect(keys(ours)).toContain("things.subgroup_at");
    expect(keys(theirs)).not.toContain("things.subgroup_at");
    expect(JSON.stringify(theirs)).not.toMatch(/alt grup/i);
  });
});
