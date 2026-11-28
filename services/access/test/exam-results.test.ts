// Task E6, the plain results page: pure part. A page made from fixed results. Every number on it is
// found in those results or in the aims; one that is not fails the test. Made-up data only.

import { describe, expect, it } from "vitest";
import type { Aims } from "../src/exam/aims.js";
import { type Results, renderPage, tr, view } from "../src/exam/results.js";

const aims: Aims = {
  facts_right: { percent: 90 },
  same_thing: { share: 0.9, wrong_hard_key_merges: 0 },
  exam: { score: 14, of: 20 },
};

const results = (patch: Partial<Results> = {}): Results => ({
  brain: "ornek-sirket",
  aims,
  facts: {
    checked: {
      items: 100,
      marked: 100,
      right: 93,
      bySet: {
        A: { marked: 60, right: 57 },
        B: { marked: 30, right: 27 },
        C: { marked: 10, right: 9 },
      },
    },
    broken: { items: 20, marked: 20, wrongly: 4 },
    both: { items: 20, same: 18 },
  },
  pairs: {
    pairs: 50,
    marked: 50,
    agree: 46,
    wrongMerges: 0,
    byCall: {
      merged: { n: 20, agree: 20 },
      suggested: { n: 15, agree: 12 },
      apart: { n: 15, agree: 14 },
    },
  },
  pieces: { pieces: 10, done: 10, listed: 40, caught: 30 },
  stats: {
    readerFacts: 1500,
    readWords: 1_000_000,
    checked: 1200,
    verdicts: { holds: 1200, broken: 200, not_sure: 100 },
    makingCostUsd: "6",
    perWorkerPerDay: [{ worker: "reader", day: "2026-11-27", usd: "3.5", steps: 80 }],
    answers: [
      { id: "a1", costUsd: "0.02", ms: 4000 },
      { id: "a2", costUsd: "0.04", ms: 9000 },
      { id: "a3", costUsd: "0.03", ms: 5000 },
    ],
  },
  exam: {
    run: "r1",
    marks: [
      ...Array.from({ length: 12 }, () => ({ mark: "right", made_up: false, leak: false })),
      ...Array.from({ length: 4 }, () => ({ mark: "partly", made_up: false, leak: false })),
      ...Array.from({ length: 2 }, () => ({ mark: "wrong", made_up: false, leak: false })),
      ...Array.from({ length: 2 }, () => ({ mark: "missed", made_up: false, leak: false })),
    ],
  },
  ...patch,
});

/** Every number written on the page, as a value. Turkish: a dot between thousands, a comma for decimals. */
function numbers(html: string): number[] {
  const text = html
    .replace(/<style>[\s\S]*?<\/style>/, " ")
    .replace(/<title>[\s\S]*?<\/title>/, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\d{4}-\d{2}-\d{2}/g, " "); // a day is a date, not a result
  return [...text.matchAll(/\d[\d.,]*\d|\d/g)].map((m) =>
    Number(m[0].replace(/\./g, "").replace(",", ".")),
  );
}

describe("the numbers on the page", () => {
  const page = renderPage(results(), new Date("2026-11-28T10:00:00Z"));

  it("every number is one of the results or the aims, worked out here by hand", () => {
    const allowed = new Set([
      // facts right: 93 of 100, by set, the Broken, the markers' agreement
      93, 100, 93, 60, 57, 30, 27, 10, 9, 20, 4, 18,
      // matched: 46 of 50, 92 percent, no wrong merge
      46, 50, 92, 0,
      // exam: 12 right, 4 partly (2), 2 wrong, 2 missed: 14 of 20
      12, 4, 2, 14, 20,
      // beside: 1,5 facts in 1.000 words; 30 of 40 caught, 75 percent; 100 of 1500 not sure
      1.5, 1000, 75, 40, 6.7, 1500,
      // cost: 6 dollars over 1200 checked facts; answers 0,03 on average, 0,04 highest; 5 seconds, 9 seconds
      0.005,
      0.03, 0.04, 5, 9, 1200, 3.5, 80,
      // aims: 90, 90 percent, 0
      90, 93, 0, 1,
    ]);
    const odd = numbers(page).filter((n) => ![...allowed].some((a) => Math.abs(a - n) < 0.0006));
    expect(odd).toEqual([]);
  });

  it("shows the values it was given, in Turkish", () => {
    expect(page).toContain("93 / 100 (%93,0)");
    expect(page).toContain("46 / 50 (%92,0)");
    expect(page).toContain("14,0 / 20");
    expect(page).toContain("1,5");
    expect(page).toContain("%75,0 (30 / 40)");
    expect(page).toContain("0,0050 $");
    expect(page).toContain("5,0 sn");
    expect(page).toContain("9,0 sn");
  });

  it("a number that is not in the results fails the check above", () => {
    const tampered = page.replace("93 / 100", "97 / 100");
    const allowed = [93, 100];
    expect(numbers(tampered).filter((n) => !allowed.includes(n)).length).toBeGreaterThan(0);
  });

  it("changes with the results: other marks, other numbers", () => {
    const other = results();
    if (other.facts) other.facts.checked.right = 88;
    expect(renderPage(other, new Date())).toContain("88 / 100 (%88,0)");
  });
});

describe("what is not marked yet", () => {
  it("says so for each of the three numbers with marks, and prints no number of its own", () => {
    const r = results({ facts: null, pairs: null, pieces: null, exam: null });
    const v = view(r);
    expect(v.factsRight.value).toBe("henüz işaretlenmedi");
    expect(v.matched.value).toBe("henüz işaretlenmedi");
    expect(v.exam.value).toBe("henüz işaretlenmedi");
    expect(v.beside.find((b) => b.label.startsWith("Okuyucu"))?.value).toBe("henüz işaretlenmedi");
    expect(v.beside.find((b) => b.label === "Kaçırılan sayısı")?.value).toBe("henüz işaretlenmedi");
  });

  it("a sample half marked is not a value", () => {
    const r = results();
    if (r.facts) r.facts.checked.marked = 60;
    const v = view(r);
    expect(v.factsRight.value).toBe("henüz işaretlenmedi");
    expect(v.factsRight.detail[0]).toBe("İşaretlenen: 60 / 100");
    expect(v.factsRight.met).toBeNull();
  });

  it("an exam with an unmarked question has no score", () => {
    const r = results();
    r.exam?.marks.push({ mark: null, made_up: false, leak: false });
    expect(view(r).exam.value).toBe("henüz işaretlenmedi");
  });

  it("cost and speed with nothing measured say so, with no invented number", () => {
    const r = results();
    r.stats = {
      ...r.stats,
      checked: 0,
      answers: [],
      readWords: 0,
      verdicts: { holds: 0, broken: 0, not_sure: 0 },
      perWorkerPerDay: [],
    };
    const html = renderPage(r, new Date());
    expect(html).toContain("henüz ölçülmedi");
    expect(view(r).beside[0]?.value).toBe("henüz ölçülmedi");
  });
});

describe("the aims", () => {
  it("are met at the aim and not under it", () => {
    const at = results();
    expect(view(at).factsRight.met).toBe(true);
    const under = results();
    if (under.facts) under.facts.checked.right = 89;
    expect(view(under).factsRight.met).toBe(false);
  });

  it("one wrong hard-key merge fails the matched number, whatever the share", () => {
    const r = results();
    if (r.pairs) r.pairs.wrongMerges = 1;
    expect(view(r).matched.met).toBe(false);
  });

  it("one made-up answer fails the exam, with its one line on the page, whatever the score", () => {
    const r = results();
    r.exam?.marks.splice(0, 1, { mark: "right", made_up: true, leak: false });
    const v = view(r);
    expect(v.exam.met).toBe(false);
    expect(v.exam.failLine).toBe(
      "Sınav kaldı: bir uydurma cevap veya bir sızıntı var, puan ne olursa olsun.",
    );
    expect(renderPage(r, new Date())).toContain(v.exam.failLine ?? "x");
  });

  it("one leak fails the exam the same way, even before every question is marked", () => {
    const r = results();
    r.exam?.marks.push({ mark: null, made_up: false, leak: true });
    expect(view(r).exam.failLine).not.toBeNull();
  });

  it("the page has no fail line when nothing is made up and nothing leaks", () => {
    expect(renderPage(results(), new Date())).not.toContain("Sınav kaldı");
  });
});

describe("the look follows design/README.md", () => {
  const html = renderPage(results(), new Date());
  const css = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "";

  it("uses only the approved colours", () => {
    const approved = [
      "#080510",
      "#F4F1FB",
      "rgba(244,241,251,.16)",
      "rgba(244,241,251,.62)",
      "rgba(244,241,251,.5)",
      "#FFD400",
    ];
    const used = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g)].map((m) => m[0]);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((c) => !approved.includes(c))).toEqual([]);
  });

  it("has no radius, no shadow, no gradient, no motion, nothing loaded from outside", () => {
    expect(css).not.toMatch(/radius|shadow|gradient|transition|animation|@keyframes/i);
    expect(html).not.toMatch(/https?:\/\/|<script|<link|<img/i);
  });

  it("is in Turkish and escapes what it prints", () => {
    expect(html).toContain('<html lang="tr">');
    const r = results({ brain: '<b>"Örnek"</b>' });
    expect(renderPage(r, new Date())).not.toContain("<b>");
  });
});

describe("Turkish numbers", () => {
  it("a comma for decimals and a dot for thousands", () => {
    expect(tr(1234.5, 1)).toBe("1.234,5");
    expect(tr(0.005, 4)).toBe("0,0050");
  });
});
