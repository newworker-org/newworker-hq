import { describe, expect, it } from "vitest";
import {
  answer,
  answerFact,
  BRAIN_TYPE_STATES,
  brain,
  brainProblems,
  CHANGE_KINDS,
  CLAIM_CHANGE_KINDS,
  CLAIM_TIES,
  CLAIM_TRUST,
  CLAIM_TRUST_SHAREABLE,
  claim,
  claimProblems,
  DANGER_ACT_ACTIONS,
  DANGER_ACTIONS,
  DECISIONS_OF,
  dangerAct,
  dangerRequest,
  dangerRequestProblems,
  examMark,
  examMarkProblems,
  examQuestion,
  FILE_CHANGE_KINDS,
  guestCapsBody,
  isNormalKey,
  linkerReply,
  MAX_FILE_BYTES,
  MAX_UPLOAD_BYTES,
  PAGE_RANGE_PAGES,
  PII_KINDS,
  QUEUE_ITEM_KINDS,
  R2_PART_MIN_BYTES,
  R2_PARTS_MAX,
  REASON_CODES,
  RECORD_STATES,
  REJECT_REASONS,
  REPORT_SCOPES,
  ROUTING_JOBS,
  RUN_STEP_VERBS,
  recordProblems,
  relationKindProblems,
  SEEN_MAX_HASHES,
  SORT_REASONS,
  TALLY_ROWS_MAX,
  TASK_KINDS,
  THING_KINDS,
  task,
  thingMatch,
  thingMatchProblems,
  UPLOAD_ABORT_DAYS,
  UPLOAD_PART_BYTES,
  UPLOAD_PARTS_AT_ONCE,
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
  quote: "Örnek Danışmanlık is registered as a joint-stock company",
  trust: "checked",
  checked_by_worker: "checker",
  checked_by_version: 1,
  checked_task_id: id(8),
  checked_at: "2026-11-26T10:05:00.000Z",
  check_verdict: "holds",
  confirmed_by: null,
  confirmed_at: null,
  retired_reason: null,
  key_kind: null,
  key_value: null,
  scope: null,
  rule_status: null,
  time_kind: null,
  words: "",
  words_plain: "",
  meaning: null,
  retired_at: null,
  change_kind: null,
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
      phase: "P0",
      card: null,
      pack: null,
      hold_level3: false, // 0026, contract PR 3
      sections_version: 1, // 0039
      life: "active", // 0037
      delete_after: null,
      copy_of: null,
      copy_ends_on: null,
      person_wait_days: 7, // 0049
      domain: null, // 0051
      identity_state: "none",
      identity_at: null,
      identity_by: null,
      legal_name: null,
      legal_read_at: null,
      legal_outside: null,
      unit: null,
      since: null,
      team_pauses: {}, // 0053
      color: "data-2", // 0077
      guest_questions: 20, // 0083
      guest_usd: "2.00",
      guest_month_usd: "10.00",
    });
    expect(row.created_at).toBeInstanceOf(Date);
    expect(brainProblems({ kind: "own", phase: "P0" })).toHaveLength(1);
    expect(brainProblems({ kind: "own", phase: null, pack: "ulasim" })).toHaveLength(1);
    expect(brainProblems({ kind: "company", phase: "P3", pack: "ulasim" })).toEqual([]);
    expect(brainProblems({ kind: "own", phase: null, color: "data-1" })).toHaveLength(1);
    expect(brainProblems({ kind: "company", phase: "P0", color: null })).toHaveLength(1);
    expect(brainProblems({ kind: "company", phase: "P0", color: "data-6" })).toEqual([]);
    expect(() => brain.parse({ ...row, color: "data-7" })).toThrow();
    expect(brainProblems({ kind: "own", phase: null })).toEqual([]);
    expect(brainProblems({ kind: "company", phase: "P3" })).toEqual([]);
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
      made_by: "hq_ingest",
      root_id: id(5), // 0040
      wait_reason: null,
      wait_since: null,
      wait_until: null,
      wait_item: null,
      stop_reason: null,
      ended_by: null,
      result_kind: null, // 0042
      result_id: null,
    });
    expect(row.budget_usd).toBe(12);
    expect(row.spent_usd).toBe(0.25);
    expect(row.held_usd).toBe(0.0003);
    expect(task.safeParse({ ...row, held_usd: "-0.01" }).success).toBe(false);
    expect(task.safeParse({ ...row, held_usd: undefined }).success).toBe(false);
    expect(task.safeParse({ ...row, made_by: null }).success).toBe(false);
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
  it("has the 19 verbs and the 15 routing jobs, each once", () => {
    expect(new Set(RUN_STEP_VERBS).size).toBe(19);
    expect(new Set(ROUTING_JOBS).size).toBe(15);
    expect(ROUTING_JOBS).toContain("link"); // 0055: the link step
    expect(ROUTING_JOBS).toContain("search"); // contract PR 2: the search job
    expect(ROUTING_JOBS).toContain("fix"); // contract PR 3, change 10: the Düzeltici's job
  });

  it("has the four jobs the engine uses, and no job for the Matcher, which calls no model", () => {
    for (const job of ["read", "check", "sort", "answer"]) {
      expect(ROUTING_JOBS).toContain(job);
    }
    expect(ROUTING_JOBS).not.toContain("match");
  });
});

describe("the engine's values (0006)", () => {
  it("adds product and brand, three kinds of task and a match card", () => {
    expect(THING_KINDS).toEqual(expect.arrayContaining(["product", "brand"]));
    expect(TASK_KINDS).toEqual(expect.arrayContaining(["check", "match", "exam"]));
    expect(QUEUE_ITEM_KINDS).toContain("match");
  });

  it("a share link reads only checked and confirmed facts, never a draft", () => {
    expect(CLAIM_TRUST).toEqual(["draft", "checked", "confirmed"]);
    expect(CLAIM_TRUST_SHAREABLE).not.toContain("draft");
  });
});

describe("the writer is never the approver (0006)", () => {
  const fact = {
    kind: "fact",
    origin: "worker",
    about_id: null,
    to_id: null,
    relation: null,
    record_id: id(3),
    passage_id: id(4),
    quote: "Örnek: the words of the source",
    worker: "reader",
    created_by: null,
  } as const;
  const holds = {
    trust: "checked",
    check_verdict: "holds",
    checked_by_worker: "checker",
    checked_at: new Date(2026, 10, 26, 10, 5),
  } as const;

  it("a worker's claim with a passage needs its quote", () => {
    expect(claimProblems(fact)).toEqual([]);
    expect(claimProblems({ ...fact, quote: "" })).toHaveLength(1);
    expect(claimProblems({ ...fact, quote: null })).toHaveLength(1);
    expect(claimProblems({ ...fact, origin: "hand", quote: null })).toEqual([]);
  });

  it("checked needs the verdict holds from another worker, with its time", () => {
    expect(claimProblems({ ...fact, ...holds })).toEqual([]);
    expect(claimProblems({ ...fact, ...holds, checked_by_worker: "reader" })).toEqual([
      "The checker is never the worker that wrote the claim.",
    ]);
    expect(claimProblems({ ...fact, ...holds, check_verdict: "broken" })).toHaveLength(1);
    expect(claimProblems({ ...fact, ...holds, check_verdict: "not_sure" })).toHaveLength(1);
    expect(claimProblems({ ...fact, ...holds, checked_at: null })).toHaveLength(1);
    expect(claimProblems({ ...fact, trust: "checked" })).toHaveLength(1);
  });

  it("confirmed needs a person; a person may confirm their own fact, never one an agent wrote (0047)", () => {
    const told = {
      ...fact,
      origin: "hand",
      worker: null,
      created_by: id(9),
      trust: "confirmed",
    } as const;
    expect(
      claimProblems({ ...told, confirmed_by: id(10), confirmed_at: new Date(2026, 10, 27) }),
    ).toEqual([]);
    expect(
      claimProblems({ ...told, confirmed_by: id(9), confirmed_at: new Date(2026, 10, 27) }),
    ).toEqual([]);
    expect(
      claimProblems({
        ...told,
        worker: "reader",
        confirmed_by: id(9),
        confirmed_at: new Date(2026, 10, 27),
      }),
    ).toEqual(["A claim an agent wrote is never confirmed by its writer."]);
    expect(claimProblems({ ...told, confirmed_by: null, confirmed_at: null })).toHaveLength(1);
    expect(claimProblems({ ...told, confirmed_by: id(10), confirmed_at: null })).toHaveLength(1);
  });

  it("a claim rejected after the verdict broken says why", () => {
    const broken = { ...fact, ...holds, trust: "draft", check_verdict: "broken" } as const;
    expect(claimProblems({ ...broken, state: "rejected", retired_reason: null })).toHaveLength(1);
    expect(claimProblems({ ...broken, state: "rejected", retired_reason: "Örnek: no" })).toEqual(
      [],
    );
  });

  it("a hard key has both parts, one written form, and an e-mail key is level 3", () => {
    const hand = { ...fact, origin: "hand" } as const;
    expect(claimProblems({ ...hand, key_kind: "tax_no", key_value: "1234567890" })).toEqual([]);
    expect(claimProblems({ ...hand, key_kind: "tax_no", key_value: null })).toHaveLength(1);
    expect(claimProblems({ ...hand, key_kind: "tax_no", key_value: "12 34" })).toHaveLength(1);
    const mail = { ...hand, key_kind: "email", key_value: "ornek@example.com" } as const;
    expect(claimProblems(mail)).toHaveLength(1);
    expect(claimProblems({ ...mail, sensitivity_stated: 3 })).toEqual([]);
    expect(isNormalKey("ornek@example.com")).toBe(true);
    expect(isNormalKey("Ornek@example.com")).toBe(false);
    expect(isNormalKey("")).toBe(false);
  });
});

describe("the engine's tables (0006)", () => {
  it("a match: only a person merges a suggestion or refuses one", () => {
    const m = {
      a_id: id(1),
      b_id: id(2),
      basis: "suggested",
      state: "suggested",
      decided_by: null,
      decided_at: null,
    } as const;
    expect(thingMatchProblems(m)).toEqual([]);
    expect(thingMatchProblems({ ...m, state: "merged" })).toHaveLength(1);
    expect(thingMatchProblems({ ...m, state: "merged", basis: "hard_key" })).toEqual([]);
    expect(thingMatchProblems({ ...m, state: "refused" })).toHaveLength(1);
    const at = new Date();
    expect(
      thingMatchProblems({ ...m, state: "refused", decided_by: id(9), decided_at: at }),
    ).toEqual([]);
    expect(thingMatchProblems({ ...m, b_id: id(1) })).toHaveLength(1);
    const row = thingMatch.parse({
      ...m,
      id: id(3),
      brain_id: id(4),
      evidence: [id(5)],
      by_worker: "matcher",
      created_at: at,
    });
    expect(row.evidence).toEqual([id(5)]);
  });

  it("an answer, its packet, a question and a mark read as rows", () => {
    const at = new Date();
    const a = answer.parse({
      id: id(1),
      brain_id: id(2),
      task_id: id(3),
      question: "Örnek: who decides?",
      asked_by: null,
      known: [{ text: "Örnek Kişi decides.", fact: id(4) }],
      thinking: null,
      found: true,
      ms_total: 1200,
      oldest_fact: new Date(2026, 0, 2),
      from_kept: false,
      sensitivity: 2,
      created_at: at,
      conversation_id: null,
      turn: null,
      question_plain: "ornek: who decides?",
      asked_as_level: null,
      asked_as_sections: null,
      unchecked: [],
      searched: null,
      ask_back: null,
      ask_back_pick: null,
      ask_back_picked_at: null,
      link_id: null, // 0083
    });
    expect(a.oldest_fact).toBe("2026-01-02");
    expect(answer.safeParse({ ...a, known: {} }).success).toBe(false);
    expect(answer.safeParse({ ...a, ms_total: -1 }).success).toBe(false);
    // 0013: a turn counts from 1, a question back is 1 to 300 characters, a tap is 0 to 5.
    expect(answer.safeParse({ ...a, conversation_id: id(6), turn: 1 }).success).toBe(true);
    expect(answer.safeParse({ ...a, turn: 0 }).success).toBe(false);
    expect(answer.safeParse({ ...a, ask_back: "" }).success).toBe(false);
    expect(answer.safeParse({ ...a, ask_back_pick: 6 }).success).toBe(false);
    expect(answer.safeParse({ ...a, unchecked: {} }).success).toBe(false);
    const f = { id: id(5), brain_id: id(2), answer_id: id(1), claim_id: id(4), created_at: at };
    expect(answerFact.safeParse({ ...f, use: "used", sentence: 0 }).success).toBe(true);
    expect(answerFact.safeParse({ ...f, use: "liked", sentence: 0 }).success).toBe(false);
    expect(answerFact.safeParse({ ...f, use: "seen", sentence: -1 }).success).toBe(false);
    const q = {
      id: id(6),
      brain_id: id(2),
      exam: "brain",
      kind: "over_time",
      body: "Örnek: how did it change?",
      true_answer: "Örnek: it grew.",
      true_by: id(9),
      true_at: at,
      asked_as_level: 2,
      asked_as_sections: ["B"],
      frozen: true,
      sensitivity_stated: 2,
      created_at: at,
    };
    expect(examQuestion.safeParse(q).success).toBe(true);
    expect(examQuestion.safeParse({ ...q, kind: "opinion" }).success).toBe(false);
    const mark = {
      id: id(7),
      brain_id: id(2),
      run_id: id(8),
      question_id: id(6),
      answer_id: id(1),
      code_check: {},
      mark: "missed",
      made_up: false,
      leak: false,
      why: "wording",
      marked_by: id(9),
      marked_at: at,
    } as const;
    expect(examMark.safeParse(mark).success).toBe(true);
    expect(examMarkProblems(mark)).toEqual([]);
    expect(examMarkProblems({ ...mark, marked_by: null, marked_at: null })).toHaveLength(1);
    expect(examMarkProblems({ mark: null, marked_by: null, marked_at: null })).toEqual([]);
    expect(examMark.safeParse({ ...mark, mark: "maybe" }).success).toBe(false);
  });
});

describe("the reason codes (0019)", () => {
  it("has no code twice, and each is small letters and underscores", () => {
    expect(new Set(REASON_CODES).size).toBe(REASON_CODES.length);
    for (const code of REASON_CODES) expect(code).toMatch(/^[a-z]+(_[a-z]+)*$/);
  });

  it("holds every code the record service writes when it fetches or reads a page", () => {
    // From services/record/src/record_service: fetching/guard.py, fetching/client.py and runner.py.
    const fetch = [
      "robots",
      "never_listed",
      "refused_address",
      "credentials_in_address",
      "network_error",
      "http_error",
      "too_many_redirects",
      "not_text_or_pdf",
      "encoded",
      "too_large",
      "timeout",
      "duplicate",
      "no_text",
    ];
    for (const code of fetch) expect(REASON_CODES, code).toContain(code);
    expect(REASON_CODES).toContain("other");
  });
});

describe("the summary of one batch", () => {
  it("never has more rows than TALLY_ROWS_MAX, worked out from its key space", () => {
    const areas = 8; // the sections of a company Brain
    const rows =
      3 + // files, bytes, pages
      RECORD_STATES.length + // file:<state>
      3 + // facts, facts:live, facts:proposed
      1 + // links:live (0078)
      CLAIM_CHANGE_KINDS.length + // change:<kind>
      areas + // area:<code>
      3 + // spot, spot:right, spot:wrong
      areas + // spot:area:<code>
      6 + // upload:sent, sending, kept, seen, aborted, failed
      REASON_CODES.length + // upload:refused:<reason>
      1; // pii
    expect(rows).toBeLessThanOrEqual(TALLY_ROWS_MAX);
    expect(TALLY_ROWS_MAX).toBeGreaterThan(60); // a cap of 60 would drop real rows (review of 6 Dec)
  });
});

describe("the lists of 0020", () => {
  it("has the nine kinds of change of a fact and the two of a file, each word once", () => {
    expect([...CLAIM_CHANGE_KINDS]).toEqual([
      "clash",
      "touches_confirmed",
      "risky_area",
      "low_confidence",
      "updated",
      "confirms",
      "closes_gap",
      "new_thing",
      "new_fact",
    ]);
    expect([...FILE_CHANGE_KINDS]).toEqual(["repeat", "unread"]);
    expect(CHANGE_KINDS).toHaveLength(11);
    expect(new Set(CHANGE_KINDS).size).toBe(11);
  });

  it("names only known kinds of item in DECISIONS_OF, and every kind but a danger request has its decisions", () => {
    expect(Object.keys(DECISIONS_OF).sort()).toEqual([...QUEUE_ITEM_KINDS].sort());
    // 0072: a danger request is decided only by the danger routes (Onayla, Reddet), never by the decide call.
    expect(DECISIONS_OF.danger).toEqual([]);
    for (const [kind, words] of Object.entries(DECISIONS_OF)) {
      if (kind !== "danger") expect(words.length).toBeGreaterThan(0);
      expect(new Set(words).size).toBe(words.length);
    }
  });

  it("has five reasons to reject, six reasons the Sorter holds a fact, a dismissed type and a settled tie", () => {
    expect(new Set(REJECT_REASONS).size).toBe(5);
    expect(new Set(SORT_REASONS).size).toBe(6);
    expect(BRAIN_TYPE_STATES).toContain("dismissed");
    expect(CLAIM_TIES).toContain("settled");
  });

  it("keeps the limits of big files inside what R2 takes (Multipart objects, read 6 Dec 2026)", () => {
    expect(UPLOAD_PART_BYTES).toBeGreaterThanOrEqual(R2_PART_MIN_BYTES);
    expect(MAX_FILE_BYTES / UPLOAD_PART_BYTES).toBeLessThanOrEqual(R2_PARTS_MAX);
    expect(Number.isInteger(MAX_FILE_BYTES / UPLOAD_PART_BYTES)).toBe(true);
    expect(MAX_UPLOAD_BYTES).toBe(50 * 1024 * 1024);
    expect(MAX_UPLOAD_BYTES).toBeLessThan(MAX_FILE_BYTES);
    expect(UPLOAD_PARTS_AT_ONCE).toBe(4);
    expect(UPLOAD_ABORT_DAYS).toBe(7);
    expect(SEEN_MAX_HASHES).toBe(1000);
    expect(PAGE_RANGE_PAGES).toBe(50);
    expect(PII_KINDS).toEqual(["tc_kimlik", "iban", "phone", "email", "plate", "card"]); // contract PR 3, change 16: card
    expect(REPORT_SCOPES).toContain("batch");
  });
});

describe("the danger zone (0041)", () => {
  const request = {
    id: id(1),
    brain_id: id(2),
    action: "erase",
    asked_by: id(91),
    confirmed_by: null,
    confirmed_at: null,
    cancelled_by: null,
    cancelled_at: null,
    counts: { records: 12, facts: 340 },
    snapshot_key: null,
    created_at: "2026-12-10T10:00:00Z",
  };

  it("has the four Yok et actions, and every one is also a line of the log, with the erase's own line", () => {
    expect(DANGER_ACTIONS).toEqual(["flush", "rebuild", "restore", "erase"]);
    for (const a of DANGER_ACTIONS) expect(DANGER_ACT_ACTIONS).toContain(a);
    expect(DANGER_ACT_ACTIONS).toContain("erased");
    expect(new Set(DANGER_ACT_ACTIONS).size).toBe(DANGER_ACT_ACTIONS.length);
  });

  it("takes a request with numbers only, and refuses text, a number below zero or an unknown action", () => {
    expect(dangerRequest.safeParse(request).success).toBe(true);
    expect(dangerRequest.safeParse({ ...request, counts: { records: "12" } }).success).toBe(false);
    expect(dangerRequest.safeParse({ ...request, counts: { records: -1 } }).success).toBe(false);
    expect(dangerRequest.safeParse({ ...request, action: "archive" }).success).toBe(false);
    expect(dangerRequest.safeParse({ ...request, snapshot_key: "" }).success).toBe(false);
  });

  it("says what the database refuses across columns: a self-confirm, a half confirm, a confirm and a cancel", () => {
    expect(dangerRequestProblems(request)).toEqual([]);
    const at = new Date("2026-12-10T11:00:00Z");
    expect(dangerRequestProblems({ ...request, confirmed_by: id(92), confirmed_at: at })).toEqual(
      [],
    );
    expect(dangerRequestProblems({ ...request, confirmed_by: id(91), confirmed_at: at })).toEqual([
      "a founder never confirms their own request",
    ]);
    expect(dangerRequestProblems({ ...request, confirmed_by: id(92) })).toEqual([
      "a confirm names who gave it and when",
    ]);
    expect(
      dangerRequestProblems({
        ...request,
        confirmed_by: id(92),
        confirmed_at: at,
        cancelled_by: id(91),
        cancelled_at: at,
      }),
    ).toEqual(["a request is confirmed or cancelled, never both"]);
  });

  it("takes a line of the log with no content: no name, no reason, only ids, an action, times and numbers", () => {
    const line = {
      id: id(3),
      brain_id: id(2),
      action: "erased",
      done_by: id(91),
      confirmed_by: null,
      at: "2026-12-10T10:00:00Z",
      counts: { records: 12 },
      keep_until: "2029-12-10",
    };
    expect(dangerAct.safeParse(line).success).toBe(true);
    expect(Object.keys(dangerAct.shape).sort()).toEqual(
      ["action", "at", "brain_id", "confirmed_by", "counts", "done_by", "id", "keep_until"].sort(),
    );
    expect(dangerAct.safeParse({ ...line, action: "delete" }).success).toBe(false);
    expect(dangerAct.safeParse({ ...line, counts: { note: "x" } }).success).toBe(false);
  });
});

describe("links (0055)", () => {
  const shared = {
    brain_id: null,
    pack: "core",
    key: "manages",
    code_only: false,
    proposed_by: null,
    approved_by: null,
  };
  const own = {
    ...shared,
    brain_id: "00000000-0000-0000-0000-00000000000a",
    pack: null,
    proposed_by: "linker",
  };
  it("a link word has a Brain or a pack; a code-only word is shared; only a Brain's own names who heard it", () => {
    expect(relationKindProblems(shared)).toEqual([]);
    expect(relationKindProblems(own)).toEqual([]);
    expect(relationKindProblems({ ...own, pack: "core" })).toHaveLength(1);
    expect(relationKindProblems({ ...shared, pack: null })).toHaveLength(1);
    expect(relationKindProblems({ ...own, code_only: true })).toHaveLength(1);
    expect(relationKindProblems({ ...shared, proposed_by: "linker" })).toHaveLength(1);
    expect(relationKindProblems({ ...own, key: " runs on" })).toHaveLength(1);
  });
  it("the link step's reply: names and links with quotes; an empty piece is two empty lists", () => {
    const one = {
      a: "Örnek A.Ş.",
      rel: "runs on",
      b: "PostgreSQL 18",
      quote: "Örnek A.Ş. runs on PostgreSQL 18.",
    };
    expect(
      linkerReply.safeParse({
        things: [
          { name: "Örnek A.Ş.", kind: "company" },
          { name: "PostgreSQL 18", kind: "system" },
        ],
        links: [one],
      }).success,
    ).toBe(true);
    // every thing has one of the Reader's nine kinds: a bare name or another kind is refused
    expect(linkerReply.safeParse({ things: ["Örnek A.Ş."], links: [] }).success).toBe(false);
    expect(
      linkerReply.safeParse({ things: [{ name: "Örnek A.Ş.", kind: "firm" }], links: [] }).success,
    ).toBe(false);
    expect(linkerReply.safeParse({ things: [], links: [] }).success).toBe(true);
    expect(linkerReply.safeParse({ things: [], links: [{ ...one, quote: "" }] }).success).toBe(
      false,
    );
    expect(linkerReply.safeParse({ links: [one] }).success).toBe(false);
  });
});

describe("a Brain's guest caps (task F5.7)", () => {
  const body = (usd: number, month_usd = 10) => ({ questions: 20, usd, month_usd });
  it("takes whole cents, also those a float cannot hold exactly", () => {
    for (const v of [0, 0.5, 1.15, 0.29, 2, 99.99, 100]) {
      expect(guestCapsBody.safeParse(body(v)).success, String(v)).toBe(true);
      expect(guestCapsBody.safeParse(body(1, v * 10)).success, String(v * 10)).toBe(true);
    }
  });
  it("refuses a third decimal, out of range, and a missing month", () => {
    for (const v of [0.501, 1.155, -0.01, 100.01])
      expect(guestCapsBody.safeParse(body(v)).success, String(v)).toBe(false);
    expect(guestCapsBody.safeParse(body(1, 1000.01)).success).toBe(false);
    expect(guestCapsBody.safeParse(body(1, 0.291)).success).toBe(false);
    expect(guestCapsBody.safeParse({ questions: 20, usd: 1 }).success).toBe(false);
  });
});
