import { describe, expect, it } from "vitest";
import { queuedSum, stuckJobs, waitingNow } from "./Deck.js";
import type { JobLine } from "./jobs.js";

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

const job = (id: string, mins: number, by: string | null, state: JobLine["state"] = "running") =>
  ({
    id,
    worker: "reader",
    kind: "intake",
    brain: { slug: "ornek-gida", name: "Örnek Gıda" },
    started_by: by === null ? null : { id: by, name: "Örnek Kişi" },
    state,
    wait: null,
    stop_reason: null,
    ended_by: null,
    started_at: ago(60),
    ended_at: null,
    cost_usd: null,
    at: { step_id: id, worker: "reader", state: "running", since: ago(mins), done: 1, total: 3 },
  }) as unknown as JobLine;

describe("the strip's stuck jobs", () => {
  it("are the stuck ones that are not the person's own (those are on the left), longest first", () => {
    const list = stuckJobs(
      [job("a", 20, "me"), job("b", 12, null), job("c", 3, null), job("d", 40, "other")],
      NOW,
      "me",
    );
    expect(list.map((j) => j.id)).toEqual(["d", "b"]);
  });
  it("a job waiting for a person is not stuck", () => {
    expect(stuckJobs([job("a", 90, null, "person")], NOW, "me")).toEqual([]);
  });
});
