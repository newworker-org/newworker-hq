import { describe, expect, it } from "vitest";
import { afterAnswer } from "../../src/customer/after-answer.js";

describe("what one answer makes of the points", () => {
  // 59 points of 72, the line at 70. Three questions are open: +5, +4 and +4.
  const now = { proven: 59, possible: 72, line: 70 };

  it("the best one: what the points become at once, and how many others are needed", () => {
    const after = afterAnswer({ gives: 10, has: 5, could: 10 }, [4, 4], now);
    expect(after).toEqual({ points: 64, outcome: "one_answer", needs: 2, canReach: true });
  });

  it("the one that is counted already: nothing moves, and the line is out of reach", () => {
    const after = afterAnswer({ gives: 5, has: 5, could: 10 }, [4, 4], now);
    expect(after).toEqual({ points: 59, outcome: "under_line", needs: 0, canReach: false });
  });

  it("a no takes away what was counted", () => {
    const after = afterAnswer({ gives: 0, has: 5, could: 10 }, [4, 4], now);
    expect(after).toMatchObject({ points: 54, outcome: "under_line", canReach: false });
  });

  it("reaching the line is enough: it needn't be more", () => {
    const after = afterAnswer({ gives: 16, has: 5, could: 16 }, [], { ...now, possible: 70 });
    expect(after).toMatchObject({ points: 70, outcome: "passed", needs: 0 });
  });

  it("asks for the fewest others, the strongest first", () => {
    const after = afterAnswer({ gives: 10, has: 5, could: 10 }, [2, 6, 1], now);
    expect(after).toMatchObject({ points: 64, outcome: "one_answer", needs: 1 });
  });

  it("what only a program can still find out isn't asked for, but the line is not out of reach", () => {
    const after = afterAnswer({ gives: 0, has: 5, could: 10 }, [], { ...now, possible: 90 });
    expect(after).toMatchObject({ outcome: "under_line", canReach: true });
  });

  it("a no that takes another answer along costs the points of both", () => {
    const after = afterAnswer({ gives: 0, has: 5, could: 10, takes: 12 }, [4, 4], now);
    expect(after).toMatchObject({ points: 42, outcome: "under_line" });
  });
});
