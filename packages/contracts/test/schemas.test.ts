import { describe, expect, it } from "vitest";
import {
  brain,
  claim,
  claimProblems,
  ROUTING_JOBS,
  RUN_STEP_VERBS,
  recordProblems,
  task,
} from "../src/index.js";

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

const sampleClaim = {
  id: id(1),
  brain_id: id(2),
  kind: "fact",
  about_id: null,
  to_id: null,
  relation: null,
  section_code: "I",
  question_code: "I1",
  short: "Legal entity",
  body: "Örnek Danışmanlık is registered as a joint-stock company.",
  grade: "A1",
  likelihood: null,
  seen_by: "room",
  origin: "worker",
  record_id: id(3),
  passage_id: id(4),
  task_id: id(5),
  worker: "reader",
  worker_version: 1,
  created_by: null,
  due: null,
  state: "live",
  replaces: null,
  created_at: "2026-11-26T10:00:00.000Z",
  true_from: "2024-03-01",
  true_to: null,
  date_basis: "stated",
  sensitivity_stated: null,
  sensitivity: 1,
};

describe("row schemas", () => {
  it("reads a brain row and turns the timestamp into a Date", () => {
    const row = brain.parse({
      id: id(2),
      kind: "company",
      slug: "ornek-danismanlik",
      name: "Örnek Danışmanlık",
      state: "target",
      sector: null,
      next_meeting: "2026-12-01",
      summary: null,
      created_at: "2026-11-26T10:00:00.000Z",
    });
    expect(row.created_at).toBeInstanceOf(Date);
    expect(row.next_meeting).toBe("2026-12-01");
  });

  it("reads numeric columns that the driver returns as text", () => {
    const row = task.parse({
      id: id(5),
      brain_id: id(2),
      worker: "reader",
      kind: "research",
      asked_by: null,
      trigger: "event",
      input: { record_id: id(3) },
      parent_id: null,
      handover: null,
      state: "queued",
      wake_at: new Date(),
      attempts: 0,
      lease_until: null,
      budget_usd: "12",
      spent_usd: "0.25",
      dry_run: false,
      dedupe: null,
      created_at: new Date(),
      held_usd: "0.0003",
    });
    expect(row.budget_usd).toBe(12);
    expect(row.spent_usd).toBe(0.25);
    expect(row.held_usd).toBe(0.0003);
    expect(task.safeParse({ ...row, held_usd: "-0.01" }).success).toBe(false);
    expect(task.safeParse({ ...row, held_usd: undefined }).success).toBe(false);
  });

  it("reads a claim and refuses a short text over 48 characters or an unknown kind", () => {
    expect(claim.safeParse(sampleClaim).success).toBe(true);
    expect(claim.safeParse({ ...sampleClaim, short: "x".repeat(49) }).success).toBe(false);
    expect(claim.safeParse({ ...sampleClaim, kind: "rumour" }).success).toBe(false);
    expect(claim.safeParse({ ...sampleClaim, grade: "D4" }).success).toBe(false);
  });

  it("does not take an empty value where the column is required", () => {
    expect(claim.safeParse({ ...sampleClaim, created_at: null }).success).toBe(false);
    expect(claim.safeParse({ ...sampleClaim, body: null }).success).toBe(false);
  });
});

describe("claim rules", () => {
  const base = {
    kind: "fact",
    origin: "worker",
    about_id: null,
    to_id: null,
    relation: null,
    record_id: null,
    passage_id: null,
  } as const;

  it("a worker's fact needs its passage, a worker's guess does not", () => {
    expect(claimProblems(base)).toHaveLength(1);
    expect(claimProblems({ ...base, record_id: id(3), passage_id: id(4) })).toEqual([]);
    expect(claimProblems({ ...base, passage_id: id(4) })).toHaveLength(1);
    expect(claimProblems({ ...base, kind: "guess" })).toEqual([]);
    expect(claimProblems({ ...base, origin: "hand" })).toEqual([]);
  });

  it("a guess, an idea and an objection are for us, never for the room", () => {
    for (const kind of ["guess", "idea", "objection"] as const) {
      const ours = { ...base, kind, origin: "hand", seen_by: "room" } as const;
      expect(claimProblems(ours)).toEqual([`A ${kind} is for us, never for the room.`]);
      expect(claimProblems({ ...ours, seen_by: "us" })).toEqual([]);
    }
    expect(claimProblems({ ...base, kind: "need", origin: "hand", seen_by: "room" })).toEqual([]);
  });

  it("a relation needs both ends and its name", () => {
    const line = { ...base, kind: "relation", origin: "hand" } as const;
    expect(claimProblems(line)).toHaveLength(1);
    expect(claimProblems({ ...line, about_id: id(6), to_id: id(7), relation: "funds" })).toEqual(
      [],
    );
  });
});

describe("a file from outside", () => {
  it("is level 3 or more until somebody or something has sorted it", () => {
    const dropped = { origin: "upload", sorted_by: null, sensitivity: 2 } as const;
    expect(recordProblems(dropped)).toHaveLength(1);
    expect(recordProblems({ ...dropped, origin: "share_link" })).toHaveLength(1);
    expect(recordProblems({ ...dropped, origin: "import" })).toHaveLength(1);
    expect(recordProblems({ ...dropped, sensitivity: 3 })).toEqual([]);
    expect(recordProblems({ ...dropped, sorted_by: "rule" })).toEqual([]);
    expect(recordProblems({ ...dropped, origin: "typed" })).toEqual([]);
    expect(recordProblems({ ...dropped, origin: "crawl", sensitivity: 1 })).toEqual([]);
  });
});

describe("claim dates and levels", () => {
  it("a claim cannot stop being true before it started", () => {
    const dated = {
      kind: "guess",
      origin: "hand",
      about_id: null,
      to_id: null,
      relation: null,
      record_id: null,
      passage_id: null,
    } as const;
    expect(
      claimProblems({ ...dated, true_from: "2026-06-01", true_to: "2026-01-01" }),
    ).toHaveLength(1);
    expect(claimProblems({ ...dated, true_from: "2026-01-01", true_to: "2026-06-01" })).toEqual([]);
    expect(claimProblems({ ...dated, true_from: "2026-01-01", true_to: null })).toEqual([]);
  });

  it("takes levels 1 to 4 and nothing else", () => {
    expect(claim.safeParse({ ...sampleClaim, sensitivity: 3 }).success).toBe(true);
    expect(claim.safeParse({ ...sampleClaim, sensitivity: 0 }).success).toBe(false);
    expect(claim.safeParse({ ...sampleClaim, sensitivity: 5 }).success).toBe(false);
    expect(claim.safeParse({ ...sampleClaim, date_basis: "guessed" }).success).toBe(false);
  });
});

describe("lists from the events contract", () => {
  it("has the 19 verbs and the 10 routing jobs, each once", () => {
    expect(new Set(RUN_STEP_VERBS).size).toBe(19);
    expect(new Set(ROUTING_JOBS).size).toBe(10);
  });
});
