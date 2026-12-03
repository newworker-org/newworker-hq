// POST ask: a clash on the turn number (answer_turn, migration 0013) is tried once more, then answers
// "turn_taken" (the route sends 409), never a 500. queueTurn also waits on a lock per conversation, so the
// clash cannot be made to happen on a real database on purpose: the retry is held here.

import { describe, expect, it } from "vitest";
import { isTurnTaken, withTurnRetry } from "../src/routes/api.js";

const clash = () =>
  Object.assign(new Error("duplicate key"), { code: "23505", constraint: "answer_turn" });

describe("the turn-number retry of POST ask", () => {
  it("one clash: tried again, and the second try's result is the answer", async () => {
    let tries = 0;
    const out = await withTurnRetry(async () => {
      tries += 1;
      if (tries === 1) throw clash();
      return "queued";
    });
    expect(out).toBe("queued");
    expect(tries).toBe(2);
  });

  it("two clashes: turn_taken, and no third try", async () => {
    let tries = 0;
    const out = await withTurnRetry(async () => {
      tries += 1;
      throw clash();
    });
    expect(out).toBe("turn_taken");
    expect(tries).toBe(2);
  });

  it("any other failure is passed on at once", async () => {
    const other = Object.assign(new Error("x"), { code: "23505", constraint: "conversation_pkey" });
    expect(isTurnTaken(other)).toBe(false);
    let tries = 0;
    await expect(
      withTurnRetry(async () => {
        tries += 1;
        throw other;
      }),
    ).rejects.toThrow("x");
    expect(tries).toBe(1);
  });
});
