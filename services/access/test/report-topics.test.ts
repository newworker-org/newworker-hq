// Reports build R1: the topic files of config/report-topics and their loader. Pure: no database, no model.

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  loadReportTopics,
  parseReportTopic,
  REPORT_TOPICS_DIR,
} from "../src/work/report-topics.js";

const GOOD = `key: demo
name: Deneme
question: Bu ne?
style: profil
scope: brain
blocks:
  - {kind: figures, min: 0}
  - {kind: timeline, min: 3}
sees: everyone
shareable: true
written: [on_ask]
`;
const bad = (from: string, to: string) => GOOD.replace(from, to);
const parse = (t: string, file = "demo.yaml") => parseReportTopic(t, file);

describe("config/report-topics", () => {
  it("loads the ten real files", () => {
    const topics = loadReportTopics();
    expect(topics.map((t) => t.key).sort()).toEqual(
      [
        "ag",
        "bizim-gorusumuz",
        "grup-ya-da-sey",
        "insanlar",
        "kimlik",
        "operasyon",
        "para-ve-kurallar",
        "pazar",
        "sirket-ozeti",
        "yukleme",
      ].sort(),
    );
    const by = Object.fromEntries(topics.map((t) => [t.key, t]));
    expect(by["bizim-gorusumuz"]).toMatchObject({ style: "gorus", sees: "ours", shareable: false });
    expect(by.yukleme).toMatchObject({ style: "is", scopes: ["batch"] });
    expect(by.yukleme?.figures).toHaveLength(6);
    expect(by.insanlar?.peopleOnShare).toBe("counts");
    expect(by["sirket-ozeti"]?.blocks.map((b) => b.kind)).toEqual([
      "figures",
      "areas",
      "timeline",
      "ranked",
      "links",
      "quote",
    ]);
  });

  it("accepts a small good file", () => {
    expect(parse(GOOD).key).toBe("demo");
  });

  it("refuses an unknown key", () => {
    expect(() => parse(`${GOOD}surprise: 1\n`)).toThrow(/not valid/);
  });

  it("refuses the kinds next and list, which the contract does not have", () => {
    expect(() => parse(bad("kind: timeline", "kind: next"))).toThrow(/not valid/);
    expect(() => parse(bad("kind: timeline", "kind: list"))).toThrow(/not valid/);
  });

  it("refuses an unknown block kind", () => {
    expect(() => parse(bad("kind: timeline", "kind: pie"))).toThrow(/not valid/);
  });

  it("refuses a min below the sheet's least", () => {
    expect(() => parse(bad("kind: timeline, min: 3", "kind: timeline, min: 2"))).toThrow(
      /below the sheet's least 3/,
    );
  });

  it("refuses a key that differs from the file name", () => {
    expect(() => parse(GOOD, "other.yaml")).toThrow(/differs from the file name/);
  });

  it("refuses ours-only marked shareable", () => {
    expect(() => parse(bad("sees: everyone", "sees: ours"))).toThrow(
      /ours only cannot be shareable/,
    );
  });

  it("refuses more blocks than the scope's cap", () => {
    const area = bad("scope: brain", "scope: area\narea: Kimlik").replace(
      "  - {kind: timeline, min: 3}\n",
      "  - {kind: timeline, min: 3}\n  - {kind: share, min: 2}\n  - {kind: ranked, min: 3}\n  - {kind: links, min: 3}\n",
    );
    expect(() => parse(area)).toThrow(/more than the cap 4/);
    const thing = bad("scope: brain", "scope: thing").replace(
      "  - {kind: timeline, min: 3}\n",
      "  - {kind: timeline, min: 3}\n  - {kind: share, min: 2}\n",
    );
    expect(() => parse(thing)).toThrow(/more than the cap 2/);
  });

  it("refuses two topics with one key", () => {
    const dir = mkdtempSync(join(tmpdir(), "topics-"));
    writeFileSync(join(dir, "demo.yaml"), GOOD);
    expect(loadReportTopics(dir)).toHaveLength(1);
    // A second file can only carry the same key under a different name, which the name check refuses first.
    writeFileSync(join(dir, "demo2.yaml"), GOOD);
    expect(() => loadReportTopics(dir)).toThrow(/differs from the file name/);
  });

  it("every real file's key is its name", () => {
    expect(readFileSync(join(REPORT_TOPICS_DIR, "kimlik.yaml"), "utf8")).toContain("key: kimlik");
  });
});
