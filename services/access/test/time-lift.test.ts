// Task R19b: time words become a date lift (off by default). The window reader, "off equals today", "a lift never removes".

import { describe, expect, it } from "vitest";
import { timeLifted } from "../src/data/passages.js";
import {
  liftByWindow,
  readWindow,
  resolveWindow,
  TIME_GRID,
  timeLiftLine,
} from "../src/load/time-window.js";
import { searchWithSplit } from "../src/work/join-split.js";
import { PLAIN_SEARCH, readSearchConfig } from "../src/work/search-config.js";

describe("the window reader", () => {
  it.each([
    ["Örnek Depo kirasının en son tutarı nedir?"],
    ["Güncel kira bedeli nedir"],
    ["GÜNCEL kira nedir"],
    ["Şu an geçerli fiyat nedir?"],
    ["su anki fiyat nedir"],
    ["Artık hangi oran uygulanıyor?"],
    ["en son sozlesme ne diyor"],
  ])("reads %s as newest first", (q) => {
    expect(readWindow(q)).toEqual({ kind: "newest" });
  });

  it("reads a month and a year", () => {
    expect(readWindow("Mart 2024 itibarıyla kira kaç TL?")).toEqual({
      kind: "window",
      from: "2024-03-01",
      to: "2024-03-31",
    });
    expect(readWindow("Şubat 2024 cirosu")).toEqual({
      kind: "window",
      from: "2024-02-01",
      to: "2024-02-29",
    });
    expect(readWindow("agustos 2023 faturasi")).toEqual({
      kind: "window",
      from: "2023-08-01",
      to: "2023-08-31",
    });
    expect(readWindow("AĞUSTOS 2023 faturası")).toMatchObject({ from: "2023-08-01" });
  });

  it("reads the end and the start of a year", () => {
    expect(readWindow("2023 sonunda kira ne kadardı?")).toEqual({
      kind: "window",
      from: "2023-10-01",
      to: "2023-12-31",
    });
    expect(readWindow("2022 başında bütçe")).toEqual({
      kind: "window",
      from: "2022-01-01",
      to: "2022-03-31",
    });
  });

  it("reads a year with a Turkish ending, with or without the apostrophe", () => {
    const y2024 = { kind: "window", from: "2024-01-01", to: "2024-12-31" };
    expect(readWindow("2024'te kira kaçtı?")).toEqual(y2024);
    expect(readWindow("2024’te kira kaçtı?")).toEqual(y2024);
    expect(readWindow("2024te kira kaçtı?")).toEqual(y2024);
    expect(readWindow("2024 yılında kira")).toEqual(y2024);
    expect(readWindow("2024'teki kira")).toEqual(y2024);
  });

  it("a named window beats newest", () => {
    expect(readWindow("Mart 2024 itibarıyla güncel kira")).toMatchObject({ kind: "window" });
  });

  it("reads nothing from words with no time in them", () => {
    for (const q of [
      "Kira bedeli nedir?",
      "Örnek Depo sözleşmesinin süresi kaç yıl?",
      "Sonuç raporu kimde?",
      "Kaç sayfa var 2024 maddede",
      "1850'de ne oldu",
    ])
      expect(readWindow(q)).toBeNull();
  });

  it("newest becomes the last year up to the newest stated date, and nothing without a date", () => {
    expect(resolveWindow({ kind: "newest" }, ["2023-05-01", "2024-02-10", "2021-01-01"])).toEqual({
      from: "2023-02-10",
      to: "2024-02-10",
      newest: true,
    });
    expect(resolveWindow({ kind: "newest" }, [])).toBeNull();
    expect(resolveWindow({ kind: "window", from: "2024-01-01", to: "2024-12-31" }, [])).toEqual({
      from: "2024-01-01",
      to: "2024-12-31",
      newest: false,
    });
  });
});

describe("the lift", () => {
  const list = ["a", "b", "c", "d", "e"].map((id, i) => ({ id, score: 0.05 - i * 0.005 }));
  const win = { from: "2024-03-01", to: "2024-03-31", newest: false };
  const stated = new Map<string, string[]>([
    ["d", ["2024-03-10"]],
    ["e", ["2024-03-31", "2020-01-01"]],
    ["b", ["2024-04-01"]],
    // "a" and "c" have no stated date: file, assumed or none are never read here.
  ]);

  it("moves passages with a stated date in the window up, and never removes one", () => {
    for (const b of TIME_GRID) {
      const got = liftByWindow(list, stated, win, b);
      expect(got.list.map((x) => x.id).sort()).toEqual(["a", "b", "c", "d", "e"]);
      expect(got.list).toHaveLength(list.length);
    }
    const got = liftByWindow(list, stated, win, 1 / 30);
    expect(got.lifted).toBe(2);
    expect(got.list.slice(0, 2).map((x) => x.id)).toEqual(["d", "e"]);
  });

  it("with no lift, or no passage in the window, the order is as it was", () => {
    expect(liftByWindow(list, stated, win, 0).list).toBe(list);
    const none = liftByWindow(list, new Map(), win, 1 / 30);
    expect(none.list.map((x) => x.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(none.lifted).toBe(0);
  });

  it("says the window in one line", () => {
    const line = timeLiftLine(win, 2);
    expect(line).toContain("2024-03-01");
    expect(line).toContain("2024-03-31");
    expect(line).toContain("2 passages");
  });
});

describe("off equals today", () => {
  const fused = [
    { id: "a", score: 0.03, via: "words" as const },
    { id: "b", score: 0.02, via: "meaning" as const },
  ];
  const noQuery = {
    query: () => {
      throw new Error("a query was made");
    },
  } as never;

  it("the shipped setting is off, and the plain setting too", () => {
    expect(readSearchConfig().timeLift).toBe(0);
    expect(PLAIN_SEARCH.timeLift).toBe(0);
  });

  it("with no setting, a lift of 0 or no time word, the list is the same array and no query is made", async () => {
    const q = "Güncel kira nedir?";
    for (const time of [undefined, { question: q, b: 0 }, { question: "Kira nedir?", b: 1 / 30 }]) {
      const got = await timeLifted(noQuery, "brain", fused, time);
      expect(got.list).toBe(fused);
      expect(got.applied).toBeNull();
    }
  });

  it("the search asks for no date lift unless the sort said over_time", async () => {
    const seen: unknown[] = [];
    const find = async (s: unknown) => {
      seen.push(s);
      return { passages: [] };
    };
    const base = {
      question: "Güncel kira nedir?",
      words: ["kira"],
      vectors: null,
      alsoWords: [],
      parts: [],
      secondSortOn: false,
    };
    await searchWithSplit(find, base);
    await searchWithSplit(find, { ...base, overTime: false });
    await searchWithSplit(find, { ...base, overTime: true });
    expect(seen.map((s) => "time" in (s as object))).toEqual([false, false, true]);
  });

  it("a value outside the grid is refused", async () => {
    const { mkdtempSync, writeFileSync, readFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "tl-"));
    const file = join(dir, "search.yaml");
    const base = readFileSync(join(import.meta.dirname, "../../../config/search.yaml"), "utf8");
    writeFileSync(file, base.replace(/^time_lift: 0$/m, "time_lift: 0.1"));
    expect(() => readSearchConfig(file)).toThrow(/time_lift/);
    writeFileSync(file, base.replace(/^time_lift: 0$/m, "time_lift: 0.025"));
    expect(readSearchConfig(file).timeLift).toBe(0.025);
  });
});
