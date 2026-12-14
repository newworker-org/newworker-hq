// The rule of the four steps and the fixed answers of every kind (sitting 2, C1).

import { queueLine } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { answersOf, sharedAnswers, stepOf } from "./steps.js";
import { sentenceOf } from "./words.js";

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const line = (rest: object) =>
  queueLine.parse({
    id: guid(1),
    kind: "approve",
    title: "Örnek",
    state: "open",
    created_at: "2026-12-14T09:00:00Z",
    brain: { slug: "ornek-market", name: "Örnek Market" },
    points_at: null,
    ...rest,
  });
const who = { mayRaise: true, askedByMe: false, group: false };

describe("the steps", () => {
  it("puts caps, questions and danger acts first, outward approvals second, the Brain's own third, notices last", () => {
    expect(stepOf(line({ kind: "spend" }))).toBe("stop");
    expect(stepOf(line({ kind: "question" }))).toBe("stop");
    expect(stepOf(line({ kind: "danger" }))).toBe("stop");
    expect(stepOf(line({ points_at: { type: "report", id: guid(2) } }))).toBe("approve");
    expect(stepOf(line({ points_at: { type: "change_set", id: guid(2) } }))).toBe("approve");
    expect(stepOf(line({ points_at: { type: "claim", id: guid(2) } }))).toBe("ask");
    expect(stepOf(line({ kind: "clash" }))).toBe("ask");
    expect(stepOf(line({ kind: "match" }))).toBe("ask");
    expect(stepOf(line({ kind: "score" }))).toBe("ask");
    expect(stepOf(line({ kind: "allowance" }))).toBe("note");
    expect(stepOf(line({ kind: "danger_day" }))).toBe("note");
  });
});

describe("the answers", () => {
  it("a cap: Bitir first; 3 $ ekle only for a role that sees money, on a cap a number lifts", () => {
    const cap = line({
      kind: "spend",
      cap: { cap: "round", raisable: true, waiting: 1, cap_usd: 12, spent_usd: 12 },
    });
    expect(answersOf(cap, who).map((a) => a.word)).toEqual(["Bitir, raporu yaz", "3 $ ekle"]);
    expect(answersOf(cap, who)[1]?.act).toEqual({
      type: "decide",
      body: { decision: "approve", cap_usd: 15 },
    });
    expect(answersOf(cap, { ...who, mayRaise: false }).map((a) => a.word)).toEqual([
      "Bitir, raporu yaz",
    ]);
  });

  it("a danger act: Reddet on the card, Onayla a risk answer only in the window; the asker may only step back", () => {
    const d = line({
      kind: "danger",
      danger: {
        request_id: guid(3),
        action: "flush",
        asked_by: { id: guid(4), name: "Örnek Kişi" },
      },
    });
    const a = answersOf(d, who);
    expect(a.map((x) => x.word)).toEqual(["Reddet", "Onayla"]);
    expect(a[1]).toMatchObject({ risk: true, windowOnly: true });
    expect(answersOf(d, { ...who, askedByMe: true }).map((x) => x.word)).toEqual(["Vazgeç"]);
  });

  it("a waiting fact's Reddet asks a reason and is never given in bulk", () => {
    const fact = line({ points_at: { type: "claim", id: guid(2) } });
    const no = answersOf(fact, who).find((a) => a.key === "dismiss");
    expect(no).toMatchObject({ reason: true, bulk: false });
  });

  it("ticked cards share only the answers every one of them takes", () => {
    const score = answersOf(line({ kind: "score" }), who);
    const seen = answersOf(line({ kind: "allowance" }), who);
    expect(sharedAnswers([score, score])).toEqual([{ word: "Doğru", count: 2 }]);
    expect(sharedAnswers([score, seen])).toEqual([]);
  });
});

describe("the sentence", () => {
  it("never shows a cap's stored English title", () => {
    const cap = line({
      kind: "spend",
      title: "A model call by researcher was not made: cap",
      cap: { cap: "job", raisable: false, waiting: 0, cap_usd: null, spent_usd: null },
    });
    expect(sentenceOf(cap)).toBe("Bir iş harcama sınırına geldi.");
  });
});
