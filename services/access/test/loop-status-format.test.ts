// The text of pnpm loop:status: counts and times in, plain lines out. No database here.

import { describe, expect, it } from "vitest";
import { age, code, errorWords, statusLines } from "../src/cli/loop-status.js";
import { errorClass, type LoopStatus, safeTarget } from "../src/data/status.js";

const empty: LoopStatus = {
  beatWindowSeconds: 300,
  beats: [],
  cards: { current: 0, queuedWithout: 0 },
  tasks: [],
  queued: { count: 0, due: 0, oldestSeconds: null },
  oldestRunning: null,
  createdLastHour: 0,
  endedLastHour: 0,
  failed: [],
  files: { states: [], oldestQueuedSeconds: null },
  rounds: { states: [], oldestOpenSeconds: null },
  files6h: [],
};

describe("loop status lines", () => {
  it("says plainly that no worker has beaten, also for an empty database", () => {
    const text = statusLines(empty).join("\n");
    expect(text).toContain("no worker has written a beat in the last 5 minutes");
    expect(text).toContain("no task exists");
    expect(text).toContain("queued: none");
    expect(text).toContain("running: none");
    expect(text).toContain("no file task exists");
    expect(text).toContain("no round exists");
  });

  it("says it too when every beat is older than the window", () => {
    const lines = statusLines({
      ...empty,
      beats: [{ worker: "reader", rows: 2, secondsSince: 4000 }],
    });
    const text = lines.join("\n");
    expect(text).toContain("no worker has written a beat in the last 5 minutes");
    expect(text).toContain("reader: last beat 1 h 6 min ago, 2 beat rows");
  });

  it("prints counts, ages and the lease", () => {
    const text = statusLines({
      ...empty,
      beats: [{ worker: "reader", rows: 1, secondsSince: 7 }],
      tasks: [
        { worker: "parser", state: "queued", count: 3 },
        { worker: "parser", state: "done", count: 9 },
      ],
      queued: { count: 3, due: 2, oldestSeconds: 125 },
      oldestRunning: { ageSeconds: 30, leaseRanOut: true },
      createdLastHour: 4,
      endedLastHour: 2,
      failed: [
        {
          worker: "reader",
          kind: "work",
          ageSeconds: 90,
          reason: "timeout",
          errorClass: "Error file_gate_411",
          steps: [
            { verb: "failed", kind: "note", state: "failed", target: null },
            { verb: "queued", kind: "note", state: "ok", target: "round pass 1" },
          ],
        },
      ],
      files: { states: [{ state: "queued", count: 3 }], oldestQueuedSeconds: 125 },
      rounds: { states: [{ state: "running", count: 1 }], oldestOpenSeconds: 61 },
    }).join("\n");
    expect(text).not.toContain("no worker has written");
    expect(text).toContain("reader: last beat 7 s ago, 1 beat row");
    expect(text).toContain("parser: queued 3, done 9");
    expect(text).toContain("queued: 3, 2 due now, the oldest due one is 2 min 5 s old");
    expect(text).toContain("its lease has run out");
    expect(text).toContain("made in the last hour: 4");
    expect(text).toContain(
      "reader (work): 1 min 30 s ago, reason timeout, error Error file_gate_411",
    );
    expect(text).toContain("    step: failed, note, failed");
    expect(text).toContain("    step: queued, note, ok, round pass 1");
    expect(text).toContain("the oldest waiting is 2 min 5 s old");
    expect(text).toContain("the oldest open one is 1 min 1 s old");
  });

  it("prints no free text: a reason or a worker name that is not a plain code is hidden", () => {
    const text = statusLines({
      ...empty,
      beats: [{ worker: "Örnek Şirket A.Ş.", rows: 1, secondsSince: 1 }],
      failed: [
        {
          worker: "Örnek dosya.pdf",
          kind: "Örnek tür",
          ageSeconds: 1,
          reason: "Örnek: dosya açılamadı",
          errorClass: "Örnek hata",
          steps: [{ verb: "Örnek", kind: "Örnek", state: "Örnek", target: null }],
        },
      ],
    }).join("\n");
    expect(text).not.toContain("Örnek");
    expect(text).toContain("reason other");
    expect(text).toContain("error other");
    expect(code(null)).toBe("no code");
    expect(code("hash_mismatch")).toBe("hash_mismatch");
  });

  it("sorts an error into a fixed code and never passes its text", () => {
    expect(errorClass("The worker's code failed: Error: The file gate answered 411.", null)).toBe(
      "Error file_gate_411",
    );
    expect(
      errorClass(
        "The worker's code failed: Error: the plan named no question with a query the code could keep",
        null,
      ),
    ).toBe("Error plan_kept_no_question");
    expect(errorClass("The worker's code failed: TypeError: fetch failed", null)).toBe(
      "TypeError fetch_failed",
    );
    expect(errorClass("The worker's code failed: error: permission denied for table x", null)).toBe(
      "DatabaseError database",
    );
    expect(
      errorClass("The worker's code failed: Error: Örnek Şirket ornek.example.com", null),
    ).toBe("Error other");
    expect(
      errorClass(null, "Taken 3 times and its runner stopped each time; not taken again."),
    ).toBe("taken_too_often");
    expect(errorClass(null, null)).toBe("no error written");
    expect(errorClass("Örnek gizli metin", "Örnek not")).toBe("other");
    expect(safeTarget("round pass 2 PICK")).toBe("round pass 2 PICK");
    expect(safeTarget("Örnek arama sorgusu")).toBeNull();
    expect(errorWords("Örnek hata")).toBe("other");
  });

  it("prints each recent file's tasks step by step, in seconds (J3)", () => {
    const text = statusLines({
      ...empty,
      files6h: [
        {
          tasks: [
            {
              worker: "parser",
              depth: 0,
              state: "done",
              waitSeconds: 4,
              workSeconds: 12,
              sinceFileSeconds: 16,
              modelCalls: 0,
              modelSeconds: null,
              tokensOut: null,
            },
            {
              worker: "reader",
              depth: 1,
              state: "done",
              waitSeconds: 20,
              workSeconds: 721,
              sinceFileSeconds: 774,
              modelCalls: 14,
              modelSeconds: 600,
              tokensOut: 56000,
            },
            {
              worker: "sorter",
              depth: 1,
              state: "queued",
              waitSeconds: null,
              workSeconds: null,
              sinceFileSeconds: null,
              modelCalls: 0,
              modelSeconds: null,
              tokensOut: null,
            },
          ],
          firstFactsSeconds: 95,
        },
        { tasks: [], firstFactsSeconds: null },
      ],
    }).join("\n");
    expect(text).toContain("  file 1");
    // Thread M: when the file's first facts were written (its text is found by search before, since 0045).
    expect(text).toContain("  file 1: first facts written 1 min 35 s after the file");
    expect(text).toContain("  file 2: no facts written yet in the steps shown");
    expect(text).toContain("    parser: done, waited 4 s, worked 12 s, 16 s after the file");
    expect(text).toContain("      sorter: queued, waited -, worked -, - after the file");
    // Thread L: a task that called a model says how many calls, their time added up and the tokens they wrote.
    expect(text).toContain(
      "      reader: done, waited 20 s, worked 12 min 1 s, 12 min 54 s after the file; 14 model calls, 10 min 0 s of model time added up, 56000 tokens written",
    );
  });

  it("writes ages in plain words", () => {
    expect(age(0)).toBe("0 s");
    expect(age(59)).toBe("59 s");
    expect(age(3600)).toBe("1 h 0 min");
    expect(age(90000)).toBe("1 d 1 h");
  });
});
