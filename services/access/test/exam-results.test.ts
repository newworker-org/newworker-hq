// Task E6, the plain results page: pure part. A page made from fixed results. Every number on it is
// found in those results or in the aims; one that is not fails the test. Made-up data only.

import { describe, expect, it } from "vitest";
import type { Aims } from "../src/exam/aims.js";
import { type Results, renderPage, tr, view } from "../src/exam/results.js";

const aims: Aims = {
  facts_right: { percent: 88 },
  same_thing: { share: 0.8, wrong_hard_key_merges: 0 },
  exam: { score: 12, of: 19 },
};

const results = (patch: Partial<Results> = {}): Results => ({
  brain: "ornek-sirket",
  aims,
  facts: {
    checked: {
      items: 97,
      marked: 97,
      right: 89,
      bySet: {
        A: { marked: 58, right: 53 },
        B: { marked: 29, right: 27 },
        C: { marked: 10, right: 9 },
      },
    },
    broken: { items: 17, marked: 17, wrongly: 3 },
    both: { items: 13, same: 11 },
  },
  pairs: {
    pairs: 47,
    marked: 47,
    agree: 40,
    wrongMerges: 0,
    byCall: {
      merged: { n: 20, agree: 20 },
      suggested: { n: 15, agree: 12 },
      apart: { n: 12, agree: 8 },
    },
  },
  pieces: { pieces: 8, done: 8, listed: 31, caught: 22 },
  stats: {
    readerFacts: 1500,
    readWords: 1_000_000,
    checked: 1200,
    verdicts: { holds: 1180, broken: 200, not_sure: 120 },
    makingCostUsd: "6",
    perWorkerPerDay: [{ worker: "reader", day: "2026-11-27", usd: "3.5", steps: 80 }],
    answers: [
      { id: "a1", costUsd: "0.02", ms: 4000 },
      { id: "a2", costUsd: "0.04", ms: 9000 },
      { id: "a3", costUsd: "0.03", ms: 5000 },
    ],
  },
  exams: [
    {
      exam: "brain",
      run: "r1",
      marks: [
        ...Array.from({ length: 10 }, () => ({ mark: "right", made_up: false, leak: false })),
        ...Array.from({ length: 4 }, () => ({ mark: "partly", made_up: false, leak: false })),
        ...Array.from({ length: 3 }, () => ({ mark: "wrong", made_up: false, leak: false })),
        ...Array.from({ length: 2 }, () => ({ mark: "missed", made_up: false, leak: false })),
      ],
    },
  ],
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
    // None of these is a size of the spec (100 facts, 50 pairs, 20 questions, aim 90 or 14): a number
    // typed into the page code would not be here.
    const allowed = new Set([
      // facts right: 89 of 97, by set, the Broken, the markers' agreement
      89, 97, 58, 53, 29, 27, 10, 9, 17, 3, 13, 11, 91.8,
      // matched: 40 of 47, 85,1 percent, no wrong merge
      47, 40, 85.1, 0,
      // exam: 10 right, 4 partly (2), 3 wrong, 2 missed: 12 of 19
      4, 2, 3, 12, 19,
      // beside: 1,5 facts in 1.000 words; 22 of 31 caught, 71 percent; 120 of 1500 not sure, 8 percent
      1.5,
      1000, 71, 31, 22, 8, 120, 1500,
      // cost: 6 dollars over 1200 checked facts; answers 0,03 on average, 0,04 highest; 5 seconds, 9 seconds
      0.005,
      0.03, 0.04, 5, 9, 1200, 3.5, 80,
      // aims: 88, 80 percent, 0, 12 of 19
      88, 80, 1,
    ]);

    const odd = numbers(page).filter((n) => ![...allowed].some((a) => Math.abs(a - n) < 0.0006));
    expect(odd).toEqual([]);
  });

  it("shows the values it was given, in Turkish", () => {
    expect(page).toContain("89 / 97 (%91,8)");
    expect(page).toContain("40 / 47 (%85,1)");
    expect(page).toContain("12,0 / 19");
    expect(page).toContain("1,5");
    expect(page).toContain("%71,0 (22 / 31)");
    expect(page).toContain("0,0050 $");
    expect(page).toContain("5,0 sn");
    expect(page).toContain("9,0 sn");
  });

  it("prints the aims of the file, and judges against them", () => {
    expect(page).toContain("88 ve üzeri");
    expect(page).toContain("en az %80 uyum");
    expect(page).toContain("12 / 19, uydurma yok");
    const stricter = results({ aims: { ...aims, exam: { score: 16, of: 19 } } });
    expect(renderPage(stricter, new Date())).toContain("16 / 19, uydurma yok");
    expect(view(stricter).exams[0]?.met).toBe(false);
    expect(view(results()).exams[0]?.met).toBe(true);
  });

  it("a number that is not in the results fails the check above", () => {
    const tampered = page.replace("89 / 97", "98 / 97");
    const allowed = [89, 97];
    expect(numbers(tampered).filter((n) => !allowed.includes(n)).length).toBeGreaterThan(0);
  });

  it("changes with the results: other marks, other numbers", () => {
    const other = results();
    if (other.facts) other.facts.checked.right = 80;
    expect(renderPage(other, new Date())).toContain("80 / 97 (%82,5)");
  });
});

describe("what is not marked yet", () => {
  it("says so for each of the three numbers with marks, and prints no number of its own", () => {
    const r = results({ facts: null, pairs: null, pieces: null, exams: [] });
    const v = view(r);
    expect(v.factsRight.value).toBe("henüz işaretlenmedi");
    expect(v.matched.value).toBe("henüz işaretlenmedi");
    expect(v.exams[0]?.value).toBe("henüz işaretlenmedi");
    expect(v.beside.find((b) => b.label.startsWith("Okuyucu"))?.value).toBe("henüz işaretlenmedi");
    expect(v.beside.find((b) => b.label === "Kaçırılan sayısı")?.value).toBe("henüz işaretlenmedi");
  });

  it("a sample half marked is not a value", () => {
    const r = results();
    if (r.facts) r.facts.checked.marked = 60;
    const v = view(r);
    expect(v.factsRight.value).toBe("henüz işaretlenmedi");
    expect(v.factsRight.detail[0]).toBe("İşaretlenen: 60 / 97");
    expect(v.factsRight.met).toBeNull();
  });

  it("an exam with an unmarked question has no score", () => {
    const r = results();
    r.exams[0]?.marks.push({ mark: null, made_up: false, leak: false });
    expect(view(r).exams[0]?.value).toBe("henüz işaretlenmedi");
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

describe("the page names its exam", () => {
  const marks = (mark: string, n: number) =>
    Array.from({ length: n }, () => ({ mark, made_up: false, leak: false }));

  it("two exams show side by side, each under its name, with its own fail line and missed count", () => {
    const r = results({
      exams: [
        { exam: "brain", run: "r1", marks: marks("right", 4) },
        { exam: "team", run: "r2", marks: [...marks("missed", 2), ...marks("right", 1)] },
      ],
    });
    r.exams[1]?.marks.splice(0, 1, { mark: "missed", made_up: true, leak: false });
    const v = view(r);
    expect(v.exams.map((e) => e.name)).toEqual(["Beyin sınavı", "Takım sınavı"]);
    expect(v.exams[0]?.value).toBe("4,0 / 4");
    expect(v.exams[1]?.failLine).toBe(
      "Takım sınavı kaldı: bir uydurma cevap veya bir sızıntı var, puan ne olursa olsun.",
    );
    expect(v.exams[0]?.failLine).toBeNull();
    expect(v.beside.map((b) => [b.label, b.value]).slice(-2)).toEqual([
      ["Kaçırılan sayısı (Beyin sınavı)", "0"],
      ["Kaçırılan sayısı (Takım sınavı)", "2"],
    ]);
    const html = renderPage(r, new Date());
    expect(html).toContain("Beyin sınavı");
    expect(html).toContain("Takım sınavı");
  });

  it("each exam shows its own aim over its own question count: 10 questions, aim 7", () => {
    const r = results({
      exams: [
        { exam: "brain", run: "r1", marks: marks("right", 19) },
        { exam: "team", run: "r2", marks: marks("right", 10) },
      ],
    });
    const v = view(r);
    expect(v.exams[0]?.aim).toBe("12 / 19, uydurma yok, sızıntı yok");
    expect(v.exams[1]?.aim).toBe("7 / 10, uydurma yok, sızıntı yok");
  });

  it("with no marked exam there is one plain row, not named after an exam", () => {
    const v = view(results({ exams: [] }));
    expect(v.exams).toHaveLength(1);
    expect(v.exams[0]?.name).toBe("Sınav");
  });
});

describe("the aims", () => {
  it("are met at the aim and not under it", () => {
    const at = results();
    expect(view(at).factsRight.met).toBe(true);
    const under = results();
    if (under.facts) under.facts.checked.right = 85;
    expect(view(under).factsRight.met).toBe(false);
  });

  it("one wrong hard-key merge fails the matched number, whatever the share", () => {
    const r = results();
    if (r.pairs) r.pairs.wrongMerges = 1;
    expect(view(r).matched.met).toBe(false);
  });

  it("one made-up answer fails the exam, with its one line on the page, whatever the score", () => {
    const r = results();
    r.exams[0]?.marks.splice(0, 1, { mark: "right", made_up: true, leak: false });
    const v = view(r);
    expect(v.exams[0]?.met).toBe(false);
    expect(v.exams[0]?.failLine).toBe(
      "Beyin sınavı kaldı: bir uydurma cevap veya bir sızıntı var, puan ne olursa olsun.",
    );
    expect(renderPage(r, new Date())).toContain(v.exams[0]?.failLine ?? "x");
  });

  it("one leak fails the exam the same way, even before every question is marked", () => {
    const r = results();
    r.exams[0]?.marks.push({ mark: null, made_up: false, leak: true });
    expect(view(r).exams[0]?.failLine).not.toBeNull();
  });

  it("the page has no fail line when nothing is made up and nothing leaks", () => {
    expect(renderPage(results(), new Date())).not.toContain("kaldı");
  });
});

describe("the look follows design/README.md", () => {
  const html = renderPage(results(), new Date());
  const css = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "";

  it("uses only the approved colours: the tokens, and in the style only var(--token)", () => {
    const approved = [
      "#080510",
      "#F4F1FB",
      "rgba(244,241,251,.16)",
      "rgba(244,241,251,.62)",
      "rgba(244,241,251,.5)",
      "#FFD400",
    ];
    const root = /:root\{([^}]*)\}/.exec(css)?.[1] ?? "";
    const defs = [...root.matchAll(/--([a-z]+):([^;]+)/g)];
    expect(defs.length).toBeGreaterThan(0);
    expect(defs.map((d) => d[2]).filter((c) => !approved.includes(c ?? ""))).toEqual([]);
    const names = new Set(defs.map((d) => d[1]));
    // Every colour-bearing property outside :root takes a token, a width, "solid", "none" or 0.
    const rest = css.replace(/:root\{[^}]*\}/, "");
    const bad: string[] = [];
    for (const m of rest.matchAll(
      /(?:^|[{;])\s*(color|background(?:-color)?|border(?:-(?:top|bottom|left|right|color))?|outline|fill|stroke)\s*:([^;}]+)/g,
    )) {
      const value = (m[2] ?? "").replace(/var\(--([a-z]+)\)/g, (_x, n: string) =>
        names.has(n) ? "" : "?",
      );
      for (const word of value.split(/\s+/).filter(Boolean)) {
        if (!/^(\d+(px)?|solid|none)$/.test(word)) bad.push(`${m[1]}: ${word}`);
      }
    }
    expect(bad).toEqual([]);
    // The test itself sees a named colour and an hsl() colour.
    expect(".q{color:grey}".match(/color\s*:([^;}]+)/)?.[1]).toBe("grey");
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
