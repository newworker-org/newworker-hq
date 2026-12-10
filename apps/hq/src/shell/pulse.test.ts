import { describe, expect, it } from "vitest";
import { queuedSum, waitingNow } from "./Deck.js";

const NOW = Date.parse("2026-12-10T20:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

describe("the strip's wait (GET /api/queues)", () => {
  const queues = [
    {
      worker: "reader",
      queued: 10,
      queued_since: ago(2),
      money: 2,
      money_since: ago(1),
      person: 1,
      person_since: ago(30),
    },
    {
      worker: "sorter",
      queued: 2,
      queued_since: ago(1),
      money: 0,
      money_since: null,
      person: 0,
      person_since: null,
    },
    {
      worker: "grader",
      queued: 0,
      queued_since: null,
      money: 0,
      money_since: null,
      person: 3,
      person_since: ago(90),
    },
  ];
  it("counts what waits for its turn or its money, never what waits for a person", () => {
    expect(queuedSum(queues)).toEqual({ n: 14, oldest: ago(2) });
    expect(waitingNow(queues).map((w) => w.worker)).toEqual(["reader", "sorter"]);
  });
  it("nothing queued: zero and no oldest", () => {
    expect(queuedSum([])).toEqual({ n: 0, oldest: null });
  });
});
