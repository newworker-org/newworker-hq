// 0042 (contract line C6): what the database refuses in an upload task and a job's result, as taskProblems says it.
import { describe, expect, it } from "vitest";
import { taskProblems } from "../src/tables.js";

const batch = "00000000-0000-4000-8000-0000000c6001";
const base = {
  state: "done",
  wait_reason: null,
  wait_since: null,
  wait_until: null,
  wait_item: null,
  lease_until: null,
  stop_reason: null,
  ended_by: null,
  kind: "upload",
  worker: "upload",
  parent_id: null,
  budget_usd: "0",
  input: { batch_id: batch },
  dedupe: `upload:${batch}`,
  result_kind: "batch",
  result_id: batch,
} as const;
type Row = Parameters<typeof taskProblems>[0];
const row = (over: Partial<Record<keyof Row, unknown>> = {}) => ({ ...base, ...over }) as Row;

describe("an upload task and a job's result", () => {
  it("takes a drop's job as the access service writes it", () => {
    expect(taskProblems(row())).toEqual([]);
  });
  it("refuses an upload task that is open, has a parent, money, another worker, or names another drop", () => {
    expect(taskProblems(row({ state: "queued" }))).toContain("an upload task is never open");
    expect(taskProblems(row({ parent_id: batch, result_kind: null, result_id: null }))).toContain(
      "an upload task is a first task",
    );
    expect(taskProblems(row({ budget_usd: "1" }))).toContain("an upload task holds no money");
    expect(taskProblems(row({ worker: "parser" }))).toContain(
      'kind "upload" exactly with worker "upload"',
    );
    expect(taskProblems(row({ dedupe: "upload:x" }))).toContain(
      "an upload task names its drop, once",
    );
    expect(taskProblems(row({ result_id: null }))).toContain("an upload task's result is its drop");
  });
  it("puts a result on a first task only, with a kind and an id", () => {
    const research = { kind: "research", worker: "research-plan", input: {}, dedupe: null };
    expect(taskProblems(row({ ...research, result_kind: "report", result_id: batch }))).toEqual([]);
    expect(taskProblems(row({ ...research, result_kind: null, result_id: null }))).toEqual([]);
    expect(taskProblems(row({ ...research, result_kind: "report", result_id: null }))).toContain(
      "a result has a kind and an id, or neither",
    );
    expect(
      taskProblems(row({ ...research, parent_id: batch, result_kind: "report", result_id: batch })),
    ).toContain("a result is on a first task only");
  });
});
