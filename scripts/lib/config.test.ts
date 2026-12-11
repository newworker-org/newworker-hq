import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BRAIN_STATES,
  BUDGET_SCOPES,
  DANGER_ACT_KEEP_YEARS,
  ROUTING_JOBS,
  STORAGE_ALLOWANCE_BYTES,
} from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { CONFIG_DIR, loadConfig, loadDanger } from "./config.js";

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

  it("has the 14 link words of page 8 and one code-only word, P9's replaced_by; link goes where report goes", () => {
    const words = config.relations;
    expect(words.filter((r) => !r.code_only).map((r) => r.label)).toEqual([
      "yönetir",
      "çalışır",
      "sunar",
      "üretilir",
      "müşterisi",
      "tedarikçisi",
      "parçası",
      "sahibi",
      "kullanır",
      "kurar",
      "yerine geçer",
      "rakibi",
      "uyar",
      "ortağı",
    ]);
    expect(words.filter((r) => r.code_only).map((r) => [r.key, r.words.length])).toEqual([
      ["replaced_by", 0],
    ]);
    for (const r of words) expect(r.pack).toBe("core");
    const route = (job: string) => config.routes.find((x) => x.job === job)?.model;
    expect(route("link")).toBe(route("report"));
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

  it("has the waits before an erase (ruling P43): 1 day for public facts alone, 14 with files or for a customer", () => {
    const d = loadDanger();
    expect(d).toEqual(config.danger);
    expect(d.wait_days).toEqual({
      prospect_public_only: 1,
      prospect_with_files: 14,
      customer: 14,
      target: 1,
      sector: 14,
    });
    // a target holds only public facts, so it waits as a prospect with no files does
    expect(d.wait_days.target).toBe(d.wait_days.prospect_public_only);
    // our own Brain is never deleted: it has no wait
    expect(Object.keys(d.wait_days)).not.toContain("ours");
    // every other state has a wait (a prospect has two, by whether it holds files)
    for (const state of BRAIN_STATES.filter((s) => s !== "ours" && s !== "prospect")) {
      expect(Object.keys(d.wait_days), state).toContain(state);
    }
    expect(d.act_record_keep_years).toBe(DANGER_ACT_KEEP_YEARS);
  });

  it("has packages, each marked as placeholder or not, and the default storage the code falls back to", () => {
    const p = config.packages;
    expect(p.default_storage_bytes).toBe(STORAGE_ALLOWANCE_BYTES);
    expect(Object.keys(p.packages).sort()).toEqual(["deneme", "house", "standart"]);
    expect(p.packages[p.own]?.storage_bytes).toBe(STORAGE_ALLOWANCE_BYTES);
    // No number here is real yet: the owner sets them (config/packages.yaml).
    for (const [name, pkg] of Object.entries(p.packages)) expect(pkg.placeholder, name).toBe(true);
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

  it("a link word twice, a plain word under two keys, a word with no plain words, a code-only word with some", () => {
    const words = (d: string) => () => loadConfig(d);
    let dir = copy();
    edit(dir, "relations.yaml", (t) => `${t}  - key: manages\n    label: x\n    words: [x]\n`);
    expect(words(dir)).toThrow(/relations\.yaml, keys: "manages" appears twice/);
    dir = copy();
    edit(dir, "relations.yaml", (t) => `${t}  - key: ornek\n    label: x\n    words: [uses]\n`);
    expect(words(dir)).toThrow(/relations\.yaml, words: "uses" appears twice/);
    dir = copy();
    edit(dir, "relations.yaml", (t) => `${t}  - key: ornek\n    label: x\n    words: []\n`);
    expect(words(dir)).toThrow(/ornek needs its plain words/);
    dir = copy();
    edit(dir, "relations.yaml", (t) =>
      t.replace("words: []\n    code_only: true", "words: [x]\n    code_only: true"),
    );
    expect(words(dir)).toThrow(/replaced_by is code only/);
  });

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

  it("a package whose Ask reserve is more than its month, or one with no placeholder mark", () => {
    const dir = copy();
    edit(dir, "packages.yaml", (t) => t.replace("ask_reserve_usd: 2\n", "ask_reserve_usd: 21\n"));
    expect(() => loadConfig(dir)).toThrow(/packages\.yaml/);
    const other = copy();
    edit(other, "packages.yaml", (t) => t.replace("    placeholder: true\n", ""));
    expect(() => loadConfig(other)).toThrow(/packages\.yaml/);
  });

  it("a wait for our own Brain, a wait of 0 days, or a log kept other than three years", () => {
    for (const change of [
      (t: string) => t.replace("  sector: 14\n", "  sector: 14\n  ours: 14\n"),
      (t: string) => t.replace("  target: 1\n", "  target: 0\n"),
      (t: string) => t.replace("act_record_keep_years: 3", "act_record_keep_years: 1"),
    ]) {
      const dir = copy();
      edit(dir, "danger.yaml", change);
      expect(() => loadDanger(dir)).toThrow(/danger\.yaml/);
      expect(() => loadConfig(dir)).toThrow(/danger\.yaml/);
    }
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

describe("config/teams.yaml", () => {
  const dirWith = (change: (text: string) => string) => {
    const dir = mkdtempSync(join(tmpdir(), "hq-teams-"));
    cpSync(CONFIG_DIR, dir, { recursive: true });
    writeFileSync(join(dir, "teams.yaml"), change(readFileSync(join(dir, "teams.yaml"), "utf8")));
    return dir;
  };
  const refused = (change: (text: string) => string, message: RegExp) =>
    expect(() => loadConfig(dirWith(change))).toThrow(message);

  it("must name stuck_minutes, a whole number above 0 (CA3)", () => {
    expect(loadConfig().stuckMinutes).toBe(10);
    refused((t) => t.replace("stuck_minutes: 10", ""), /stuck_minutes/);
    refused((t) => t.replace("stuck_minutes: 10", "stuck_minutes: 0"), /not valid/);
  });

  it("has the four teams, with their marks, in order", () => {
    const { teams } = loadConfig();
    expect(teams.map((t) => `${t.mark} ${t.name}`)).toEqual([
      "AR Araştırma",
      "TO Toplantı",
      "SU Sunum",
      "BE Beyin ekibi",
    ]);
    const research = teams[0];
    expect(research?.steps.map((s) => s.worker)).toEqual([
      "research-plan",
      "fetcher",
      "reader",
      "checker",
      "matcher",
      "research-close",
      "reporter",
      "grader",
    ]);
    expect(research?.steps.find((s) => s.id === "close")?.loop).toEqual({
      to: "plan",
      when: "gaps_left",
      limit: { light: 1, standard: 2, deep: 4 },
    });
    expect(research?.steps.find((s) => s.id === "close")?.branch?.team).toBe("sunum");
    // Close may ask the reporter: a conditional edge, not the next step in the list.
    expect(research?.steps.find((s) => s.id === "close")?.next).toEqual({
      to: "report",
      when: "report_asked",
    });
    expect(teams[1]?.steps.at(-1)?.gate).toBeDefined();
    expect(teams[2]?.steps.at(-1)?.gate).toBeDefined();
  });

  it("refuses a team key that appears twice", () =>
    refused(
      (t) => t.replace("key: toplanti", "key: arastirma"),
      /team key "arastirma" appears twice/,
    ));

  it("refuses a mark that appears twice", () =>
    refused((t) => t.replace("mark: TO", "mark: AR"), /team mark "AR" appears twice/));

  it("refuses a mark that is not two capital letters", () => {
    refused((t) => t.replace("mark: TO", "mark: T"), /two capital letters/);
    refused((t) => t.replace("mark: TO", "mark: tpx"), /two capital letters/);
  });

  it("refuses an unknown worker that is not planned", () =>
    refused(
      (t) => t.replace("worker: debriefer, planned: true", "worker: debriefer"),
      /"debriefer", which has no card/,
    ));

  it("refuses a planned mark on a worker that has a card", () =>
    refused(
      (t) => t.replace("worker: reader}", "worker: reader, planned: true}"),
      /marked planned but "reader" has a card/,
    ));

  it("refuses a next that is not a step of the team", () =>
    refused(
      (t) =>
        t.replace(
          "{id: fetch, worker: fetcher, service: record}",
          "{id: fetch, worker: fetcher, service: record, next: nowhere}",
        ),
      /next "nowhere"/,
    ));

  it("refuses a next that points back or at itself (only a loop goes back)", () => {
    refused(
      (t) =>
        t.replace(
          "{id: fetch, worker: fetcher, service: record}",
          "{id: fetch, worker: fetcher, service: record, next: plan}",
        ),
      /itself or an earlier step/,
    );
    refused(
      (t) =>
        t.replace(
          "{id: fetch, worker: fetcher, service: record}",
          "{id: fetch, worker: fetcher, service: record, next: fetch}",
        ),
      /itself or an earlier step/,
    );
    refused(
      (t) => t.replace("next: {to: report,", "next: {to: plan,"),
      /itself or an earlier step/,
    );
  });

  it("refuses service: record on any worker but parser and fetcher", () =>
    refused(
      (t) => t.replace("{id: read, worker: reader}", "{id: read, worker: reader, service: record}"),
      /record service step, but "reader" is not one of parser, fetcher/,
    ));

  it("refuses a step that is both planned and a service step", () =>
    refused(
      (t) =>
        t.replace(
          "{id: fetch, worker: fetcher, service: record}",
          "{id: fetch, worker: fetcher, service: record, planned: true}",
        ),
      /both planned and a record service step/,
    ));

  it("refuses a gate item that is not a Queue item kind", () =>
    refused(
      (t) => t.replace("gate: {item: approve, label: One", "gate: {item: ratify, label: One"),
      /gate item "ratify"/,
    ));

  it("refuses a loop to a step that is not there, or forward, or without a limit", () => {
    refused((t) => t.replace("loop: {to: plan,", "loop: {to: nowhere,"), /loops to "nowhere"/);
    refused((t) => t.replace("loop: {to: plan,", "loop: {to: report,"), /loops forward/);
    refused(
      (t) =>
        t.replace(
          "loop: {to: plan, when: gaps_left, limit: {light: 1, standard: 2, deep: 4}}",
          "loop: {to: plan, when: gaps_left}",
        ),
      /limit/,
    );
  });

  it("refuses a branch to a team that is not in the file, or to itself", () => {
    refused(
      (t) => t.replace("branch: {team: sunum", "branch: {team: nowhere"),
      /branches to "nowhere"/,
    );
    refused(
      (t) => t.replace("branch: {team: sunum", "branch: {team: arastirma"),
      /branches to "arastirma"/,
    );
  });

  it("refuses a step id that appears twice in a team", () =>
    refused(
      (t) => t.replace("{id: sort, worker: sorter}", "{id: parse, worker: sorter}"),
      /step "parse" appears twice/,
    ));

  it("refuses a key that is not known to the file", () =>
    refused(
      (t) => t.replace("starts_on: [upload]", "starts_on: [upload]\n    colour: red"),
      /colour/,
    ));
});
