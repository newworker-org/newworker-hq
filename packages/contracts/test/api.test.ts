import { describe, expect, it } from "vitest";
import {
  ANALYSIS_WEEKS_MAX,
  analysisReply,
  apiError,
  batchBody,
  batchesQuery,
  batchRead,
  batchReply,
  brainCard,
  brainsReply,
  cardReply,
  cardRubric,
  changeDismissReply,
  changeLine,
  changeLinesQuery,
  changeRead,
  changeSetView,
  changeStarted,
  changesBody,
  changesQuery,
  clashDecideBody,
  clashDecideReply,
  clashGroupReply,
  clashItemsQuery,
  clashItemsReply,
  companyCard,
  DECISION_WORDS,
  DECISIONS_OF,
  decideBody,
  decideBodyFor,
  decisionsOf,
  fileLine,
  filesQuery,
  filesReply,
  goldQuery,
  goldReply,
  gradeScores,
  gradesQuery,
  gradesReply,
  groupsReply,
  groupThingsQuery,
  groupThingsReply,
  LIVE_CURSOR,
  linkReply,
  liveReply,
  liveStep,
  MAX_FILE_BYTES,
  mapReply,
  markBody,
  meetingBody,
  meReply,
  monthReply,
  moveBody,
  moveReply,
  newBrain,
  PARTS_MISSING_LISTED,
  partParams,
  partReply,
  partsMissing,
  phaseReply,
  pickBody,
  pickReply,
  piiSpans,
  type QueueItemKind,
  questionPayload,
  queueLine,
  queueQuery,
  REJECT_REASONS,
  removeReply,
  replaceBody,
  reportsReply,
  researchBody,
  researchInput,
  resortBody,
  SEEN_MAX_HASHES,
  seenBody,
  seenReply,
  sharedCard,
  signOutReply,
  slug,
  sortItemPayload,
  spotCheckPayload,
  tasksQuery,
  tasksReply,
  teamMessageReply,
  tickBody,
  traceStep,
  UPLOAD_PART_BYTES,
  unlockBody,
  uploadFields,
  uploadFinishReply,
  uploadReply,
  uploadStartBody,
  uploadStartReply,
  uploadView,
} from "../src/index.js";

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

describe("the shapes under /api", () => {
  it("a person, as the screen gets it", () => {
    const reply = {
      person: { id: id(1), name: "Örnek Kişi", email: "ornek@example.com", role: "founder" },
      own_brain: { slug: "ornek", name: "Örnek" },
    };
    expect(meReply.parse(reply)).toEqual(reply);
    expect(meReply.parse({ ...reply, own_brain: null }).own_brain).toBeNull();
    expect(meReply.safeParse({ person: reply.person }).success).toBe(false);
  });

  it("a refusal has a fixed code", () => {
    expect(apiError.safeParse({ error: "not_on_the_list" }).success).toBe(true);
    expect(apiError.safeParse({ error: "something else" }).success).toBe(false);
  });

  it("a Brain card carries text dates and counts", () => {
    const card = {
      id: id(2),
      kind: "company",
      slug: "ornek-danismanlik",
      name: "Örnek Danışmanlık",
      state: "prospect",
      life: "active",
      sector: null,
      phase: "P1",
      next_meeting: "2026-12-01",
      claims: 76,
      gaps: 3,
      updated_at: "2026-11-26T20:00:00.000Z",
    };
    expect(brainsReply.parse({ brains: [card] }).brains[0]).toEqual(card);
    expect(brainsReply.safeParse({ brains: [{ ...card, claims: -1 }] }).success).toBe(false);
    expect(brainsReply.safeParse({ brains: [{ ...card, next_meeting: "1 Dec" }] }).success).toBe(
      false,
    );
  });

  it("a Brain card's phase is P0 to P5 or null", () => {
    const card = {
      id: id(2),
      kind: "own",
      slug: "ornek-biz",
      name: "Örnek Biz",
      state: "ours",
      life: "active",
      sector: null,
      phase: null,
      next_meeting: null,
      claims: 0,
      gaps: 0,
      updated_at: "2026-11-26T20:00:00.000Z",
    };
    expect(brainCard.parse(card).phase).toBeNull();
    expect(brainCard.safeParse({ ...card, phase: "P6" }).success).toBe(false);
    expect(brainCard.safeParse({ ...card, phase: undefined }).success).toBe(false);
  });

  it("the Map: ties have a < b, counts are never below zero", () => {
    const map = {
      brain: { slug: "ornek-gida", name: "Örnek Gıda", kind: "company", phase: "P0" },
      sections: [
        { code: "B", name: "Örnek", color: "#000000", pos: 1, us_only: false, claims: 2, holes: 1 },
      ],
      things: [
        { id: id(3), name: "Örnek", section_code: "B", kind: "org", claims: 2, latest_at: null },
      ],
      ties: [{ a: id(3), b: id(4), n: 1 }],
      holes: [{ section_code: "B", question_code: "B1", label: "Örnek" }],
      total: { claims: 2, ties: 1, holes: 1 },
    };
    expect(mapReply.parse(map)).toEqual(map);
    expect(mapReply.safeParse({ ...map, ties: [{ a: id(4), b: id(3), n: 1 }] }).success).toBe(
      false,
    );
    expect(mapReply.safeParse({ ...map, total: { ...map.total, holes: -1 } }).success).toBe(false);
  });

  it("the card: field states and group keys are fixed words", () => {
    const card = {
      title: null,
      tags: [],
      groups: [{ key: "who", fields: [{ label: "Örnek", value: null, state: "found" }] }],
      voice: null,
      for_us: [],
    };
    expect(cardReply.parse({ phase: "P2", card })).toEqual({ phase: "P2", card });
    expect(companyCard.safeParse({ ...card, groups: [{ key: "other", fields: [] }] }).success).toBe(
      false,
    );
    const field = { label: "Örnek", value: "x", state: "guessed" };
    expect(companyCard.safeParse({ ...card, voice: field }).success).toBe(false);
  });

  it("a slug is safe inside an address", () => {
    for (const bad of ["..", ".", "a/b", "A", "a--b", "-a", "a-", "örnek", ""]) {
      expect(slug.safeParse(bad).success, bad).toBe(false);
    }
    expect(slug.safeParse("ornek-danismanlik-2").success).toBe(true);
  });

  it("after sign-out the screen is sent to an address on this site, or nowhere", () => {
    expect(signOutReply.safeParse({ next: "/cdn-cgi/access/logout" }).success).toBe(true);
    expect(signOutReply.safeParse({ next: null }).success).toBe(true);
    expect(signOutReply.safeParse({ next: "https://example.com/" }).success).toBe(false);
  });

  it("a new Brain is a company or a sector, never our own", () => {
    expect(newBrain.parse({ name: "  Örnek Enerji ", kind: "company" }).name).toBe("Örnek Enerji");
    expect(newBrain.safeParse({ name: "Örnek", kind: "own" }).success).toBe(false);
    expect(newBrain.safeParse({ name: " ", kind: "company" }).success).toBe(false);
  });

  it("a live step has no kept message", () => {
    const step = {
      seq: 7,
      task_id: id(3),
      n: 1,
      brain_id: id(2),
      worker: "reader",
      worker_version: 1,
      kind: "model",
      verb: "wrote",
      target: "Örnek rapor",
      state: "ok",
      model: null,
      tokens_in: null,
      tokens_out: null,
      tokens_cache_read: null,
      tokens_cache_write: null,
      cost_usd: 0.02,
      ms: 900,
      claims: 2,
      error: null,
      at: "2026-11-26T20:00:00.000Z",
      brain_slug: "ornek-danismanlik",
      brain_name: "Örnek Danışmanlık",
    };
    const parsed = liveReply.parse({
      steps: [{ ...step, message: { secret: true } }],
      cursor: "7",
      reset: false,
    });
    expect(parsed.steps[0]).toEqual(step);
    expect(
      liveReply.safeParse({ steps: [{ ...step, seq: undefined }], cursor: "7", reset: false })
        .success,
    ).toBe(false);
    const split = { ...step, tokens_cache_write: 40, tokens_cache_write_1h: 2000 };
    expect(liveReply.parse({ steps: [split], cursor: "7", reset: false }).steps[0]).toEqual(split);
    expect(
      liveReply.safeParse({
        steps: [{ ...step, tokens_cache_write_1h: -1.5 }],
        cursor: "7",
        reset: false,
      }).success,
    ).toBe(false);
  });

  it("the month's money: a month as YYYY-MM, money as numbers, the cap may be missing", () => {
    const month = { month: "2026-11", spent_usd: 37.59, cap_usd: 150 };
    expect(monthReply.parse(month)).toEqual(month);
    expect(monthReply.parse({ ...month, cap_usd: null }).cap_usd).toBeNull();
    for (const bad of ["2026-13", "2026-1", "26-11", "2026-11-01", ""]) {
      expect(monthReply.safeParse({ ...month, month: bad }).success).toBe(false);
    }
    expect(monthReply.safeParse({ ...month, spent_usd: -1 }).success).toBe(false);
    expect(monthReply.safeParse({ ...month, spent_usd: "37.59" }).success).toBe(false);
    expect(monthReply.safeParse({ month: "2026-11", spent_usd: 0 }).success).toBe(false);
  });

  it("Ask (0013): a mark body, a tap, and the live cursor", () => {
    expect(markBody.safeParse({ kind: "keep", answer_id: id(1) }).success).toBe(true);
    expect(markBody.safeParse({ kind: "flag", reason: "wrong", claim_id: id(1) }).success).toBe(
      true,
    );
    expect(markBody.safeParse({ kind: "flag", reason: "wrong" }).success).toBe(false);
    expect(markBody.safeParse({ kind: "flag", reason: "nice", answer_id: id(1) }).success).toBe(
      false,
    );
    expect(pickBody.safeParse({ n: 0 }).success).toBe(true);
    expect(pickBody.safeParse({ n: 6 }).success).toBe(false);
    // The tap replies with the question back only: nothing is queued (F3-1).
    const view = { question: "Hangi?", choices: [], picked: 1, picked_at: null, open: false };
    expect(pickReply.parse({ ask_back: view, next: {} })).toEqual({ ask_back: view });
    expect(LIVE_CURSOR.test("0")).toBe(true);
    expect(LIVE_CURSOR.test(`12.3.${id(5)}.4`)).toBe(true);
    expect(LIVE_CURSOR.test("12.3")).toBe(false);
    expect(LIVE_CURSOR.test(`12.3.${id(5)}`)).toBe(false);
  });
});

describe("the v1 calls (migrations 0016 to 0018)", () => {
  it("an upload is one file with its batch and its own time", () => {
    const fields = { batch_id: id(1), path: "Teklifler/2026", last_modified: 1764000000000 };
    expect(uploadFields.parse(fields)).toEqual(fields);
    expect(uploadFields.safeParse({ ...fields, batch_id: "x" }).success).toBe(false);
    expect(uploadFields.safeParse({ ...fields, doc_kind: "invoice" }).success).toBe(false);
    expect(uploadFields.safeParse({ ...fields, doc_kind: "transcript" }).success).toBe(true);
    expect(uploadReply.safeParse({ id: id(2), state: "received" }).success).toBe(true);
    expect(uploadReply.safeParse({ skipped: "seen" }).success).toBe(true);
    expect(uploadReply.safeParse({ skipped: "no" }).success).toBe(false);
  });

  it("a replacement keeps the period in order", () => {
    expect(
      replaceBody.safeParse({ body: "Örnek", true_from: "2026-01-01", true_to: "2026-02-01" })
        .success,
    ).toBe(true);
    expect(
      replaceBody.safeParse({ body: "Örnek", true_from: "2026-03-01", true_to: "2026-02-01" })
        .success,
    ).toBe(false);
    expect(replaceBody.safeParse({ body: "Örnek", short: "x".repeat(49) }).success).toBe(false);
  });

  it("a report has one body form, and a room edition shows no people at the page", () => {
    const line = { text: "Örnek", claims: [id(3)] };
    const body = { lead: line, notable: [line], people: [], changed: [], gaps: [], next: [] };
    const view = {
      id: id(4),
      scope: "brain",
      scope_key: "",
      edition: 1,
      room: true,
      frozen: true,
      written_at: "2026-12-05T10:00:00.000Z",
      written_by: "reporter",
      body,
    };
    expect(reportsReply.parse({ latest: view, editions: [] }).latest?.body.lead.text).toBe("Örnek");
    expect(
      reportsReply.safeParse({ latest: { ...view, scope: "team" }, editions: [] }).success,
    ).toBe(false);
    expect(
      reportsReply.safeParse({
        latest: { ...view, body: { ...body, lead: undefined } },
        editions: [],
      }).success,
    ).toBe(false);
  });

  it("a round names its depth, and a deck needs more than the light one", () => {
    expect(researchBody.safeParse({ depth: "light" }).success).toBe(true);
    expect(researchBody.safeParse({ depth: "light", make_deck: true }).success).toBe(false);
    expect(
      researchBody.safeParse({ depth: "deep", make_deck: true, note: "Örnek not" }).success,
    ).toBe(true);
    expect(researchBody.safeParse({ depth: "heavy" }).success).toBe(false);
    expect(
      researchInput.safeParse({ depth: "standard", note_record_id: null, make_deck: false })
        .success,
    ).toBe(true);
    // ids only in a task's input (rule 8): the note's words never travel in it; `only` holds question keys (R3.2)
    expect(Object.keys(researchInput.shape).sort()).toEqual([
      "depth",
      "make_deck",
      "note_record_id",
      "only",
    ]);
    expect(researchBody.safeParse({ depth: "light", only: ["I1", "gap-0a1b2c3d"] }).success).toBe(
      true,
    );
    expect(researchBody.safeParse({ depth: "light", only: [] }).success).toBe(false);
    expect(researchBody.safeParse({ depth: "light", only: ["Şirket kim?"] }).success).toBe(false);
  });

  it("a message that would start a task asks first", () => {
    expect(
      teamMessageReply.safeParse({ confirm: { depth: "standard", cap_usd: 12 } }).success,
    ).toBe(true);
    expect(
      teamMessageReply.safeParse({ confirm: { depth: "standard", cap_usd: null } }).success,
    ).toBe(true);
    expect(teamMessageReply.safeParse({ confirm: { depth: "huge", cap_usd: 1 } }).success).toBe(
      false,
    );
  });

  it("a decision is approve or dismiss; a meeting has a day and a text", () => {
    expect(decideBody.safeParse({ decision: "approve" }).success).toBe(true);
    expect(decideBody.safeParse({ decision: "later" }).success).toBe(false);
    expect(
      meetingBody.safeParse({ title: "Örnek toplantı", day: "2026-12-04", text: "Örnek" }).success,
    ).toBe(true);
    expect(meetingBody.safeParse({ title: "x", day: "4 Dec", text: "Örnek" }).success).toBe(false);
  });

  it("a share link shows the code once, and the card has no Kim and no for_us", () => {
    const link = {
      id: id(5),
      report_id: id(4),
      sections: ["B"],
      expires_at: "2026-12-10T10:00:00.000Z",
      revoked_at: null,
      locked: false,
      tries: 0,
    };
    expect(linkReply.safeParse({ link, path: "/p/abc", code: "K7M2QX" }).success).toBe(true);
    expect(linkReply.safeParse({ link, path: "/x/abc", code: "K7M2QX" }).success).toBe(false);
    expect(unlockBody.safeParse({ code: "" }).success).toBe(false);
    const card = { title: "Örnek A.Ş.", tags: ["t"], groups: [{ key: "shape", fields: [] }] };
    expect(sharedCard.safeParse(card).success).toBe(true);
    expect(sharedCard.safeParse({ ...card, groups: [{ key: "who", fields: [] }] }).success).toBe(
      false,
    );
    expect(Object.keys(sharedCard.shape).sort()).toEqual(["groups", "tags", "title"]);
  });

  it("money is null for a role that may not see it", () => {
    const week = {
      week: "2026-11-30",
      runs: 3,
      well: 2,
      stops: [{ station: "reader", reason: "cap", n: 1 }],
    };
    expect(analysisReply.safeParse({ weeks: [{ ...week, cost_usd: null }] }).success).toBe(true);
    expect(analysisReply.safeParse({ weeks: [{ ...week, cost_usd: 1.5 }] }).success).toBe(true);
    expect(analysisReply.safeParse({ weeks: [{ ...week, cost_usd: -1 }] }).success).toBe(false);
    expect(ANALYSIS_WEEKS_MAX).toBe(52);
  });
});

describe("the Sorter's queue items (contract PR 2, part 1)", () => {
  const item = {
    claim_id: id(1),
    record_id: id(2),
    task_id: id(3),
    reasons: ["clash", "low_confidence"],
    other_claim_ids: [id(4)],
    area: "B",
  };
  it("a waiting fact holds ids, fixed reasons and an area", () => {
    expect(sortItemPayload.safeParse(item).success).toBe(true);
    expect(sortItemPayload.safeParse({ ...item, other_claim_ids: [] }).success).toBe(true);
  });
  it("refuses no reason, a reason twice, an unknown reason and more than 5 other facts", () => {
    expect(sortItemPayload.safeParse({ ...item, reasons: [] }).success).toBe(false);
    expect(sortItemPayload.safeParse({ ...item, reasons: ["clash", "clash"] }).success).toBe(false);
    expect(sortItemPayload.safeParse({ ...item, reasons: ["boring"] }).success).toBe(false);
    const six = [1, 2, 3, 4, 5, 6].map((n) => id(n));
    expect(sortItemPayload.safeParse({ ...item, other_claim_ids: six }).success).toBe(false);
    expect(sortItemPayload.safeParse({ ...item, other_claim_ids: six.slice(0, 5) }).success).toBe(
      true,
    );
    expect(sortItemPayload.safeParse({ ...item, claim_id: "x" }).success).toBe(false);
  });
  it("a spot check names its batch and no reasons", () => {
    const spot = {
      claim_id: id(1),
      record_id: id(2),
      batch_id: id(5),
      task_id: id(3),
      area: "D",
    };
    expect(spotCheckPayload.safeParse(spot).success).toBe(true);
    expect(spotCheckPayload.safeParse({ ...spot, batch_id: undefined }).success).toBe(false);
  });
});

describe("steps, the queue and Sırada (contract PR 2, part 2)", () => {
  const step = {
    task_id: id(1),
    n: 1,
    brain_id: null,
    worker: "reader",
    worker_version: 1,
    kind: "model",
    verb: "read",
    target: null,
    state: "failed",
    model: null,
    tokens_in: null,
    tokens_out: null,
    tokens_cache_read: null,
    tokens_cache_write: null,
    cost_usd: 0,
    ms: null,
    claims: 0,
    error: "Örnek: the model was down",
    seq: 1,
    at: "2026-12-06T10:00:00.000Z",
    brain_slug: null,
    brain_name: null,
  };
  it("a live step with a reason, with none, and with a code that is not one", () => {
    expect(liveStep.safeParse({ ...step, reason: "model_down" }).success).toBe(true);
    expect(liveStep.safeParse({ ...step, reason: null }).success).toBe(true);
    expect(liveStep.safeParse(step).success).toBe(true); // an older service sends none
    expect(liveStep.safeParse({ ...step, reason: "it was sad" }).success).toBe(false);
  });
  it("a trace step takes a reason and parses without one", () => {
    const trace = {
      n: 1,
      station: "reader",
      verb: "read",
      state: "failed",
      target: null,
      ms: 5,
      claims: 0,
      cost_usd: null,
      at: "2026-12-06T10:00:00.000Z",
    };
    expect(traceStep.safeParse(trace).success).toBe(true);
    expect(traceStep.safeParse({ ...trace, reason: "cap" }).success).toBe(true);
    expect(traceStep.safeParse({ ...trace, reason: "x" }).success).toBe(false);
  });
  it("a queue line may point at a clash group or a change set, and may name its group", () => {
    const line = {
      id: id(1),
      kind: "clash",
      title: "Çelişki",
      state: "open",
      created_at: "2026-12-06T10:00:00.000Z",
      brain: null,
      points_at: { type: "clash_group", id: id(2) },
    };
    expect(queueLine.safeParse(line).success).toBe(true);
    expect(queueLine.safeParse({ ...line, group_id: id(2) }).success).toBe(true);
    expect(
      queueLine.safeParse({ ...line, points_at: { type: "change_set", id: id(3) } }).success,
    ).toBe(true);
    expect(
      queueLine.safeParse({ ...line, points_at: { type: "nothing", id: id(3) } }).success,
    ).toBe(false);
  });
  it("the queue query: only open, a limit of 1 to 50", () => {
    expect(queueQuery.parse({}).limit).toBe(50);
    expect(queueQuery.safeParse({ state: "done" }).success).toBe(false);
    // the key is (created_at, id): a page sends both back, so items that share a millisecond are never skipped
    expect(
      queueQuery.safeParse({ before: "2026-12-06T10:00:00.000Z", before_id: id(5) }).success,
    ).toBe(true);
    expect(queueQuery.safeParse({ before_id: "x" }).success).toBe(false);
    expect(queueQuery.safeParse({ limit: "50", kind: "clash", brain: "ornek-a" }).success).toBe(
      true,
    );
    expect(queueQuery.safeParse({ limit: "51" }).success).toBe(false);
    expect(queueQuery.safeParse({ limit: "0" }).success).toBe(false);
    expect(queueQuery.safeParse({ kind: "nope" }).success).toBe(false);
  });
  it("the tasks query: queued or waiting, an opaque cursor, a limit of 1 to 50", () => {
    expect(tasksQuery.parse({ state: "queued" }).limit).toBe(50);
    expect(
      tasksQuery.safeParse({ state: "waiting", after: "abc_DEF-1.2~3", limit: "1" }).success,
    ).toBe(true);
    for (const bad of [
      {},
      { state: "running" },
      { state: "done" },
      { state: "queued", after: "has space" },
      { state: "queued", after: "x".repeat(201) },
      { state: "queued", limit: "0" },
      { state: "queued", limit: "51" },
    ]) {
      expect(tasksQuery.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
  it("the tasks reply holds task lines and a next, or null", () => {
    const task = {
      id: id(1),
      worker: "reader",
      kind: "intake",
      state: "queued",
      brain: null,
      started_at: "2026-12-06T10:00:00.000Z",
      ended_at: null,
      cost_usd: null,
    };
    expect(tasksReply.safeParse({ tasks: [task], next: "abc" }).success).toBe(true);
    expect(tasksReply.safeParse({ tasks: [], next: null }).success).toBe(true);
    expect(tasksReply.safeParse({ tasks: [task] }).success).toBe(false);
  });
});

describe("phases (contract PR 2, part 2)", () => {
  const item = { id: "p0-dis-beyin", auto: true, exam: false, tick: null };
  it("a phase reply holds the gate's items with their ticks and at most 20 moves", () => {
    const reply = {
      phase: "P0",
      items: [
        item,
        {
          id: "p0-gorusme",
          auto: false,
          exam: false,
          tick: {
            by: { id: id(1), name: "Örnek Kişi" },
            at: "2026-12-06T10:00:00.000Z",
            source: null,
          },
        },
        {
          id: "p0-not",
          auto: true,
          exam: false,
          tick: { by: null, at: "2026-12-06T10:00:00.000Z", source: { code: "claim", id: id(2) } },
        },
      ],
      moves: [],
    };
    expect(phaseReply.safeParse(reply).success).toBe(true);
    const move = {
      id: id(3),
      at: "2026-12-06T10:00:00.000Z",
      from: "P0",
      to: "P2",
      missing: ["p0-gorusme"],
      by: null,
      note: null,
    };
    expect(
      phaseReply.safeParse({ ...reply, moves: Array.from({ length: 20 }, () => move) }).success,
    ).toBe(true);
    expect(
      phaseReply.safeParse({ ...reply, moves: Array.from({ length: 21 }, () => move) }).success,
    ).toBe(false);
    expect(phaseReply.safeParse({ ...reply, phase: "P9" }).success).toBe(false);
    expect(phaseReply.safeParse({ ...reply, items: [{ ...item, id: "p9-x" }] }).success).toBe(
      false,
    );
  });
  it("a hand tick takes a hand item, a boolean and a short note", () => {
    expect(tickBody.safeParse({ item: "p0-gorusme", on: true }).success).toBe(true);
    expect(
      tickBody.safeParse({ item: "p0-gorusme", on: false, note: "x".repeat(500) }).success,
    ).toBe(true);
    expect(
      tickBody.safeParse({ item: "p0-gorusme", on: true, note: "x".repeat(501) }).success,
    ).toBe(false);
    expect(tickBody.safeParse({ item: "p0-dis-beyin", on: true }).success).toBe(false); // an auto item
    expect(tickBody.safeParse({ item: "p9-nothing", on: true }).success).toBe(false); // unknown
    expect(tickBody.safeParse({ item: "p0-gorusme", on: "yes" }).success).toBe(false);
    expect(tickBody.safeParse({ item: "p0-gorusme" }).success).toBe(false);
  });
  it("a move names a phase, and answers the phase and the items it left open", () => {
    expect(moveBody.safeParse({ to: "P3" }).success).toBe(true);
    expect(moveBody.safeParse({ to: "P3", note: "Örnek" }).success).toBe(true);
    expect(moveBody.safeParse({ to: "P6" }).success).toBe(false);
    expect(moveBody.safeParse({ to: "P3", note: "x".repeat(501) }).success).toBe(false);
    expect(moveReply.safeParse({ phase: "P3", missing: ["p1-siparis"] }).success).toBe(true);
    expect(moveReply.safeParse({ phase: "P3", missing: ["nothing"] }).success).toBe(false);
  });
});

describe("decisions, groups and clash groups (contract PR 2, part 3)", () => {
  it("every kind of item takes its own decisions and no others", () => {
    for (const kind of Object.keys(DECISIONS_OF)) {
      // A3.2: an approval that is not a team's gate takes approve and dismiss only.
      const words = decisionsOf(kind as QueueItemKind);
      for (const word of DECISION_WORDS) {
        const body = decideBodyFor(kind as QueueItemKind, false);
        const needsReason = kind === "score" && word === "wrong";
        // A1.1: a question's answer names its choice.
        const sent = needsReason
          ? { decision: word, reason: "misread" }
          : kind === "question"
            ? { decision: word, choice: "evet" }
            : { decision: word };
        expect(body.safeParse(sent).success, `${kind} ${word}`).toBe(
          (words as readonly string[]).includes(word),
        );
      }
    }
  });
  it("A3.2: a team's gate takes its four answers, each with what it needs, and nothing else", () => {
    const gate = decideBodyFor("approve", false, true);
    const ok = (body: Record<string, unknown>) => gate.safeParse(body).success;
    expect(ok({ decision: "approve" })).toBe(true);
    expect(ok({ decision: "dismiss" })).toBe(false);
    expect(ok({ decision: "fix", draft: "Örnek: düzeltilmiş taslak." })).toBe(true);
    expect(ok({ decision: "fix" })).toBe(false);
    expect(ok({ decision: "send_back", back_to: "debrief", note: "Örnek: yalnız 2025." })).toBe(
      true,
    );
    expect(ok({ decision: "send_back", back_to: "debrief" })).toBe(false);
    expect(ok({ decision: "send_back", note: "Örnek" })).toBe(false);
    expect(ok({ decision: "send_back", back_to: "Geri", note: "Örnek" })).toBe(false);
    expect(ok({ decision: "reject", reason: "misread" })).toBe(true);
    expect(ok({ decision: "reject" })).toBe(false);
    // What one answer carries is refused on another.
    expect(ok({ decision: "approve", draft: "Örnek" })).toBe(false);
    expect(ok({ decision: "approve", back_to: "debrief" })).toBe(false);
    expect(ok({ decision: "reject", reason: "misread", fix: { body: "Örnek" } })).toBe(false);
    // An approval that is no gate takes none of them.
    const plain = decideBodyFor("approve", false);
    for (const decision of ["fix", "send_back", "reject"]) {
      expect(
        plain.safeParse({ decision, draft: "x", back_to: "a", note: "x", reason: "misread" })
          .success,
      ).toBe(false);
    }
  });
  it("A1.1: a question takes one choice; a new cap only on approve of a spend item", () => {
    const q = decideBodyFor("question");
    expect(q.safeParse({ decision: "choose", choice: "y2025" }).success).toBe(true);
    expect(q.safeParse({ decision: "choose" }).success).toBe(false);
    expect(q.safeParse({ decision: "choose", choice: "Büyük Harf" }).success).toBe(false);
    expect(
      decideBodyFor("approve", false).safeParse({ decision: "approve", choice: "a" }).success,
    ).toBe(false);
    const spend = decideBodyFor("spend");
    expect(spend.safeParse({ decision: "approve", cap_usd: 5 }).success).toBe(true);
    expect(spend.safeParse({ decision: "approve" }).success).toBe(true);
    expect(spend.safeParse({ decision: "dismiss", cap_usd: 5 }).success).toBe(false);
    expect(spend.safeParse({ decision: "approve", cap_usd: 0 }).success).toBe(false);
    expect(spend.safeParse({ decision: "approve", cap_usd: 10_001 }).success).toBe(false);
    expect(
      decideBodyFor("approve", false).safeParse({ decision: "approve", cap_usd: 5 }).success,
    ).toBe(false);
  });
  it("A1.1 (R10): a question has one shape: 2 to 6 choices with keys that differ, the pick among them, a reason", () => {
    const good = {
      question: "Örnek?",
      choices: [
        { key: "a", label: "A" },
        { key: "b", label: "B" },
      ],
      pick: "a",
      why: "Örnek.",
    };
    expect(questionPayload.safeParse(good).success).toBe(true);
    expect(questionPayload.safeParse({ ...good, pick: "c" }).success).toBe(false);
    expect(questionPayload.safeParse({ ...good, why: "" }).success).toBe(false);
    expect(questionPayload.safeParse({ ...good, choices: [good.choices[0]] }).success).toBe(false);
    expect(
      questionPayload.safeParse({ ...good, choices: [good.choices[0], good.choices[0]] }).success,
    ).toBe(false);
    expect(questionPayload.safeParse({ ...good, chosen: "b" }).success).toBe(true);
    expect(questionPayload.safeParse({ ...good, chosen: "z" }).success).toBe(false);
  });
  it("dismissing a waiting fact needs a reason of the list; approving it takes none", () => {
    const fact = decideBodyFor("approve", true);
    expect(fact.safeParse({ decision: "approve" }).success).toBe(true);
    expect(fact.safeParse({ decision: "approve", reason: "outdated" }).success).toBe(false);
    expect(fact.safeParse({ decision: "dismiss" }).success).toBe(false);
    for (const reason of REJECT_REASONS) {
      expect(fact.safeParse({ decision: "dismiss", reason }).success, reason).toBe(true);
    }
    expect(fact.safeParse({ decision: "dismiss", reason: "boring" }).success).toBe(false);
  });
  it("a dismiss of another item takes no reason, and a wrong spot check needs one", () => {
    const deck = decideBodyFor("approve", false);
    expect(deck.safeParse({ decision: "dismiss" }).success).toBe(true);
    expect(deck.safeParse({ decision: "dismiss", reason: "misread" }).success).toBe(false);
    expect(decideBodyFor("proposal").safeParse({ decision: "dismiss" }).success).toBe(true);
    const spot = decideBodyFor("score");
    expect(spot.safeParse({ decision: "right" }).success).toBe(true);
    expect(spot.safeParse({ decision: "right", reason: "misread" }).success).toBe(false);
    expect(spot.safeParse({ decision: "wrong" }).success).toBe(false);
    expect(spot.safeParse({ decision: "wrong", reason: "wrong_thing" }).success).toBe(true);
    expect(spot.safeParse({ decision: "approve" }).success).toBe(false);
  });
  it("a clash takes keep_old, take_new and both_true, and no reason", () => {
    const clash = decideBodyFor("clash");
    for (const decision of ["keep_old", "take_new", "both_true"]) {
      expect(clash.safeParse({ decision, note: "Örnek" }).success).toBe(true);
      expect(clash.safeParse({ decision, reason: "misread" }).success).toBe(false);
    }
    expect(clash.safeParse({ decision: "approve" }).success).toBe(false);
  });
  it("a note is at most 2,000 characters", () => {
    expect(decideBody.safeParse({ decision: "approve", note: "x".repeat(2000) }).success).toBe(
      true,
    );
    expect(decideBody.safeParse({ decision: "approve", note: "x".repeat(2001) }).success).toBe(
      false,
    );
  });

  const line = {
    key: "ozel",
    label: "Özel",
    plural: "Özeller",
    area: "D",
    source: "own",
    things: 3,
    claims: 7,
  };
  it("a groups reply holds at most 50 lines, each with a source", () => {
    expect(groupsReply.safeParse({ groups: [line] }).success).toBe(true);
    expect(groupsReply.safeParse({ groups: [] }).success).toBe(true);
    expect(groupsReply.safeParse({ groups: Array.from({ length: 50 }, () => line) }).success).toBe(
      true,
    );
    expect(groupsReply.safeParse({ groups: Array.from({ length: 51 }, () => line) }).success).toBe(
      false,
    );
    expect(groupsReply.safeParse({ groups: [{ ...line, source: "pack2" }] }).success).toBe(false);
    expect(groupsReply.safeParse({ groups: [{ ...line, things: -1 }] }).success).toBe(false);
  });
  it("the things of a group are read by a cursor and a limit of 1 to 100", () => {
    expect(groupThingsQuery.parse({}).limit).toBe(100);
    expect(groupThingsQuery.safeParse({ limit: "100", after: "abc" }).success).toBe(true);
    expect(groupThingsQuery.safeParse({ limit: "101" }).success).toBe(false);
    expect(groupThingsQuery.safeParse({ limit: "0" }).success).toBe(false);
    expect(
      groupThingsReply.safeParse({ things: [{ id: id(1), name: "Örnek", claims: 2 }], next: null })
        .success,
    ).toBe(true);
  });

  const queue = {
    id: id(1),
    kind: "clash",
    title: "Çelişki",
    state: "open",
    created_at: "2026-12-06T10:00:00.000Z",
    brain: null,
    points_at: null,
    group_id: id(9),
  };
  const group = {
    id: id(9),
    records: [
      { id: id(2), title: "Örnek A" },
      { id: id(3), title: "Örnek B" },
    ],
    state: "open",
    decision: null,
    open: 12,
    created_at: "2026-12-06T10:00:00.000Z",
  };
  it("a clash group has two files, its state and its first 10 items", () => {
    expect(clashGroupReply.safeParse({ group, items: [queue] }).success).toBe(true);
    expect(
      clashGroupReply.safeParse({ group, items: Array.from({ length: 10 }, () => queue) }).success,
    ).toBe(true);
    expect(
      clashGroupReply.safeParse({ group, items: Array.from({ length: 11 }, () => queue) }).success,
    ).toBe(false);
    expect(
      clashGroupReply.safeParse({ group: { ...group, records: [group.records[0]] }, items: [] })
        .success,
    ).toBe(false);
    expect(
      clashGroupReply.safeParse({ group: { ...group, decision: "maybe" }, items: [] }).success,
    ).toBe(false);
  });
  it("the rest of a group's items come by a cursor", () => {
    expect(clashItemsQuery.safeParse({ limit: "100" }).success).toBe(true);
    expect(clashItemsQuery.safeParse({ limit: "101" }).success).toBe(false);
    expect(clashItemsReply.safeParse({ items: [queue], next: "abc" }).success).toBe(true);
  });
  it("a group is decided once; except holds at most 100 items", () => {
    expect(clashDecideBody.safeParse({ decision: "keep_old" }).success).toBe(true);
    expect(
      clashDecideBody.safeParse({ decision: "both_true", note: "Örnek", except: [id(1)] }).success,
    ).toBe(true);
    expect(clashDecideBody.safeParse({ decision: "approve" }).success).toBe(false);
    const many = (n: number) => Array.from({ length: n }, (_, i) => id(i + 1));
    expect(clashDecideBody.safeParse({ decision: "take_new", except: many(100) }).success).toBe(
      true,
    );
    expect(clashDecideBody.safeParse({ decision: "take_new", except: many(101) }).success).toBe(
      false,
    );
    expect(clashDecideBody.safeParse({ decision: "take_new", except: ["x"] }).success).toBe(false);
    expect(
      clashDecideReply.safeParse({
        group: { ...group, state: "decided", decision: "take_new", open: 0 },
        closed: 12,
      }).success,
    ).toBe(true);
  });
});

describe("drops and uploads (migration 0022)", () => {
  const sha = "a".repeat(64);
  const start = {
    batch_id: id(1),
    name: "örnek.pdf",
    path: "Teklifler",
    bytes: 1000,
    last_modified: 1764000000000,
    sha256: sha,
  };
  it("a drop has a hint of 200 characters at most and estimates that are counts", () => {
    expect(batchBody.safeParse({ batch_id: id(1) }).success).toBe(true);
    expect(
      batchBody.safeParse({ batch_id: id(1), hint: "x".repeat(200), files: 3, bytes: 5, pages: 9 })
        .success,
    ).toBe(true);
    expect(batchBody.safeParse({ batch_id: id(1), hint: "x".repeat(201) }).success).toBe(false);
    expect(batchBody.safeParse({ batch_id: id(1), files: -1 }).success).toBe(false);
    expect(batchBody.safeParse({ hint: "x" }).success).toBe(false);
    const view = {
      id: id(1),
      hint: null,
      files: null,
      bytes: null,
      pages: null,
      made_at: "2026-12-06T10:00:00Z",
    };
    expect(batchReply.safeParse({ batch: view }).success).toBe(true);
    expect(batchesQuery.parse({}).limit).toBe(20);
    expect(batchesQuery.safeParse({ limit: "50" }).success).toBe(true);
    expect(batchesQuery.safeParse({ limit: "51" }).success).toBe(false);
    expect(batchesQuery.safeParse({ limit: "0" }).success).toBe(false);
  });
  it("a drop is read with its counts, never its rows, and with a summary or none", () => {
    const view = {
      id: id(1),
      hint: "Örnek",
      files: 2,
      bytes: 5,
      pages: 9,
      made_at: "2026-12-06T10:00:00Z",
    };
    const read = {
      batch: view,
      settled: false,
      counts: { files: 2, "file:read": 1, "upload:refused:never_load": 1 },
      summary: null,
    };
    expect(batchRead.safeParse(read).success).toBe(true);
    expect(batchRead.safeParse({ ...read, counts: { "Not A Key": 1 } }).success).toBe(false);
    expect(batchRead.safeParse({ ...read, counts: { files: -1 } }).success).toBe(false);
  });
  it("the lines of a drop are bounded: 500 at most, a filter, a cursor", () => {
    expect(filesQuery.parse({ batch: id(1) })).toMatchObject({ limit: 500, filter: "all" });
    expect(filesQuery.safeParse({ batch: id(1), limit: "500", filter: "problems" }).success).toBe(
      true,
    );
    expect(filesQuery.safeParse({ batch: id(1), limit: "501" }).success).toBe(false);
    expect(filesQuery.safeParse({ batch: id(1), filter: "everything" }).success).toBe(false);
    expect(filesQuery.safeParse({ batch: id(1), after: "a b" }).success).toBe(false);
  });
  it("a line without the new fields still parses, and a line with them does too", () => {
    const old = {
      id: id(2),
      name: "a.pdf",
      state: "received",
      doc_kind: null,
      claims: 0,
      needs_you: false,
    };
    expect(fileLine.safeParse(old).success).toBe(true);
    expect(filesReply.safeParse({ files: [old] }).success).toBe(true);
    const more = {
      ...old,
      upload_id: id(3),
      reason: "never_load",
      summary: "Örnek özet",
      bytes: 10,
      pages: 2,
    };
    expect(fileLine.safeParse(more).success).toBe(true);
    expect(fileLine.safeParse({ ...more, reason: "nope" }).success).toBe(false);
    expect(fileLine.safeParse({ ...more, summary: "x".repeat(241) }).success).toBe(false);
    expect(filesReply.safeParse({ files: [more], next: "abc" }).success).toBe(true);
  });
  it("which files the Brain has: 1 to 1,000 hashes, at their edges", () => {
    const many = (n: number) => Array.from({ length: n }, () => sha);
    expect(seenBody.safeParse({ sha256: many(1) }).success).toBe(true);
    expect(seenBody.safeParse({ sha256: many(SEEN_MAX_HASHES) }).success).toBe(true);
    expect(seenBody.safeParse({ sha256: many(SEEN_MAX_HASHES + 1) }).success).toBe(false);
    expect(seenBody.safeParse({ sha256: [] }).success).toBe(false);
    expect(seenBody.safeParse({ sha256: ["A".repeat(64)] }).success).toBe(false);
    expect(seenReply.safeParse({ seen: [{ sha256: sha, record_id: id(4) }] }).success).toBe(true);
  });
  it("a file starts with a name, a path, its size up to 2 GiB and its hash", () => {
    expect(uploadStartBody.safeParse(start).success).toBe(true);
    expect(uploadStartBody.safeParse({ ...start, bytes: 0 }).success).toBe(true);
    expect(uploadStartBody.safeParse({ ...start, bytes: MAX_FILE_BYTES }).success).toBe(true);
    expect(uploadStartBody.safeParse({ ...start, bytes: MAX_FILE_BYTES + 1 }).success).toBe(false);
    expect(uploadStartBody.safeParse({ ...start, name: "" }).success).toBe(false);
    expect(uploadStartBody.safeParse({ ...start, name: "x".repeat(256) }).success).toBe(false);
    expect(uploadStartBody.safeParse({ ...start, name: "a\nb.pdf" }).success).toBe(false);
    // Contract PR 3, change 2: a slash and NUL are refused, a Turkish name passes.
    expect(uploadStartBody.safeParse({ ...start, name: "Örnek/teklif.pdf" }).success).toBe(false);
    expect(uploadStartBody.safeParse({ ...start, name: "a\u0000b.pdf" }).success).toBe(false);
    expect(uploadStartBody.safeParse({ ...start, name: "Örnek teklif.pdf" }).success).toBe(true);
    expect(uploadStartBody.safeParse({ ...start, path: "x".repeat(1001) }).success).toBe(false);
    expect(uploadStartBody.safeParse({ ...start, sha256: "x" }).success).toBe(false);
    expect(uploadStartBody.safeParse({ ...start, doc_kind: "transcript" }).success).toBe(true);
  });
  it("the parts of a 2 GiB file are 256, and a part number is 1 to 10,000", () => {
    expect(Math.ceil(MAX_FILE_BYTES / UPLOAD_PART_BYTES)).toBe(256);
    expect(partParams.safeParse({ n: "1" }).success).toBe(true);
    expect(partParams.safeParse({ n: "256" }).success).toBe(true);
    expect(partParams.safeParse({ n: "10000" }).success).toBe(true);
    expect(partParams.safeParse({ n: "0" }).success).toBe(false);
    expect(partParams.safeParse({ n: "10001" }).success).toBe(false);
    expect(partReply.safeParse({ n: 1, bytes: UPLOAD_PART_BYTES }).success).toBe(true);
    expect(partReply.safeParse({ n: 1, bytes: UPLOAD_PART_BYTES + 1 }).success).toBe(false);
  });
  it("an upload is read with the parts kept, and answered with a skip when the Brain has the file", () => {
    const view = {
      id: id(5),
      batch_id: id(1),
      name: "a.pdf",
      bytes: 20000000,
      state: "sending",
      reason: null,
      part_bytes: UPLOAD_PART_BYTES,
      parts: 3,
      done: [1, 2],
      record_id: null,
    };
    expect(uploadView.safeParse(view).success).toBe(true);
    expect(uploadView.safeParse({ ...view, done: [0] }).success).toBe(false);
    expect(uploadView.safeParse({ ...view, state: "lost" }).success).toBe(false);
    expect(uploadStartReply.safeParse({ upload: view }).success).toBe(true);
    expect(uploadStartReply.safeParse({ skipped: "seen", record_id: id(6) }).success).toBe(true);
    expect(uploadFinishReply.safeParse({ id: id(6), state: "received" }).success).toBe(true);
    expect(uploadFinishReply.safeParse({ skipped: "seen", record_id: id(6) }).success).toBe(true);
  });
  it("a missing part answers with the numbers, at most 100", () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
    expect(
      partsMissing.safeParse({ error: "parts_missing", missing: list(PARTS_MISSING_LISTED) })
        .success,
    ).toBe(true);
    expect(
      partsMissing.safeParse({ error: "parts_missing", missing: list(PARTS_MISSING_LISTED + 1) })
        .success,
    ).toBe(false);
    for (const code of ["never_load", "upload_closed", "parts_missing"]) {
      expect(apiError.safeParse({ error: code }).success).toBe(true);
    }
  });
  it("the spans of personal data have a kind and offsets", () => {
    expect(
      piiSpans.safeParse([
        { kind: "phone", start: 0, end: 10 },
        { kind: "iban", start: 12, end: 38 },
      ]).success,
    ).toBe(true);
    expect(piiSpans.safeParse([]).success).toBe(true);
    expect(piiSpans.safeParse([{ kind: "name", start: 0, end: 4 }]).success).toBe(false);
    expect(piiSpans.safeParse([{ kind: "phone", start: 5, end: 5 }]).success).toBe(false);
    expect(piiSpans.safeParse([{ kind: "phone", start: -1, end: 5 }]).success).toBe(false);
  });
});

describe("rubrics, grades, gold cases and change sets (migration 0023)", () => {
  const item = (n: number, over = {}) => ({
    key: `item_${"abcdefghijklmnop"[n]}`,
    says: "Örnek cümle.",
    weight: 3,
    ...over,
  });
  const items = (n: number) => Array.from({ length: n }, (_, i) => item(i));
  it("a rubric has 2 to 12 items, each with a weight of 1 to 5, and a pass mark of 0 to 1", () => {
    expect(cardRubric.safeParse({ pass: 0.7, items: items(2) }).success).toBe(true);
    expect(cardRubric.safeParse({ pass: 0.7, items: items(12) }).success).toBe(true);
    expect(cardRubric.safeParse({ pass: 0.7, items: items(1) }).success).toBe(false);
    expect(cardRubric.safeParse({ pass: 0.7, items: items(13) }).success).toBe(false);
    expect(
      cardRubric.safeParse({ pass: 0.7, items: [item(0, { weight: 0 }), item(1)] }).success,
    ).toBe(false);
    expect(
      cardRubric.safeParse({ pass: 0.7, items: [item(0, { weight: 6 }), item(1)] }).success,
    ).toBe(false);
    expect(
      cardRubric.safeParse({ pass: 0.7, items: [item(0, { weight: 1.5 }), item(1)] }).success,
    ).toBe(false);
    expect(cardRubric.safeParse({ pass: 1.1, items: items(2) }).success).toBe(false);
    expect(cardRubric.safeParse({ pass: -0.1, items: items(2) }).success).toBe(false);
    expect(cardRubric.safeParse({ pass: 0, items: items(2) }).success).toBe(true);
  });
  it("a rubric key is small letters and underscores, 2 to 30, once; a sentence is 300 characters at most", () => {
    expect(
      cardRubric.safeParse({ pass: 0.5, items: [item(0, { key: "A" }), item(1)] }).success,
    ).toBe(false);
    expect(
      cardRubric.safeParse({ pass: 0.5, items: [item(0, { key: "x".repeat(31) }), item(1)] })
        .success,
    ).toBe(false);
    expect(
      cardRubric.safeParse({ pass: 0.5, items: [item(0, { key: "aa" }), item(1, { key: "aa" })] })
        .success,
    ).toBe(false);
    expect(
      cardRubric.safeParse({ pass: 0.5, items: [item(0, { says: "x".repeat(300) }), item(1)] })
        .success,
    ).toBe(true);
    expect(
      cardRubric.safeParse({ pass: 0.5, items: [item(0, { says: "x".repeat(301) }), item(1)] })
        .success,
    ).toBe(false);
    expect(
      cardRubric.safeParse({ pass: 0.5, items: [item(0, { says: "" }), item(1)] }).success,
    ).toBe(false);
  });
  it("a grade scores each item 0, 1 or 2, with its reason of 500 characters at most", () => {
    const one = (o = {}) => ({ key: "item_a", score: 2, why: "Örnek", ...o });
    expect(gradeScores.safeParse([one(), one({ key: "item_b", score: 0 })]).success).toBe(true);
    expect(gradeScores.safeParse([one({ score: 1 }), one({ key: "item_b" })]).success).toBe(true);
    expect(gradeScores.safeParse([one({ score: 3 }), one({ key: "item_b" })]).success).toBe(false);
    expect(gradeScores.safeParse([one({ score: -1 }), one({ key: "item_b" })]).success).toBe(false);
    expect(
      gradeScores.safeParse([one({ why: "x".repeat(501) }), one({ key: "item_b" })]).success,
    ).toBe(false);
    expect(gradeScores.safeParse([one()]).success).toBe(false);
    const view = {
      id: id(1),
      task_id: id(2),
      report_id: id(3),
      output_id: null,
      worker: "reporter",
      card_n: 2,
      total: 0.8,
      passed: true,
      scores: [one(), one({ key: "item_b" })],
      created_at: "2026-12-06T10:00:00Z",
    };
    expect(gradesReply.safeParse({ grades: [view] }).success).toBe(true);
    expect(gradesReply.safeParse({ grades: [{ ...view, total: 1.2 }] }).success).toBe(false);
    expect(gradesQuery.parse({}).limit).toBe(50);
    expect(gradesQuery.safeParse({ limit: "51" }).success).toBe(false);
  });
  it("a gold case reads newest first, and a decision may carry what the worker should have written", () => {
    expect(goldQuery.safeParse({ worker: "reader", limit: "50" }).success).toBe(true);
    expect(goldQuery.safeParse({ limit: "0" }).success).toBe(false);
    const view = {
      id: id(1),
      worker: "reader",
      card_n: 1,
      queue_item_id: id(2),
      claim_id: id(3),
      record_id: null,
      passage_id: null,
      reason: "misread",
      fix: { body: "Örnek" },
      made_at: "2026-12-06T10:00:00Z",
      state: "active",
    };
    expect(
      goldReply.safeParse({ cases: [view, { ...view, fix: null, state: "retired" }] }).success,
    ).toBe(true);
    expect(goldReply.safeParse({ cases: [{ ...view, reason: "because" }] }).success).toBe(false);
    const fact = decideBodyFor("approve", true);
    expect(
      fact.safeParse({
        decision: "dismiss",
        reason: "misread",
        fix: { body: "Örnek", short: "Örnek" },
      }).success,
    ).toBe(true);
    expect(
      fact.safeParse({ decision: "dismiss", reason: "misread", fix: { body: "" } }).success,
    ).toBe(false);
    expect(
      fact.safeParse({
        decision: "dismiss",
        reason: "misread",
        fix: { body: "x", short: "x".repeat(49) },
      }).success,
    ).toBe(false);
    expect(fact.safeParse({ decision: "approve", fix: { body: "Örnek" } }).success).toBe(false);
    expect(
      decideBodyFor("score").safeParse({
        decision: "wrong",
        reason: "outdated",
        fix: { body: "Örnek" },
      }).success,
    ).toBe(true);
    expect(
      decideBodyFor("score").safeParse({ decision: "right", fix: { body: "Örnek" } }).success,
    ).toBe(false);
    expect(decideBody.safeParse({ decision: "dismiss", reason: "misread" }).success).toBe(true);
  });
  const set = {
    id: id(1),
    kind: "fix",
    state: "proposed",
    record_id: null,
    new_record_id: null,
    lines: 3,
    made_at: "2026-12-06T10:00:00Z",
    decided_at: null,
    applied_at: null,
    undo_until: null,
    undone_at: null,
    note: null,
  };
  const line = {
    n: 1,
    claim_id: id(4),
    action: "retire",
    new_claim_id: null,
    before_state: "live",
    state: "waiting",
  };
  it("a change set is asked for with the person's words, and read with its counts and its first lines", () => {
    expect(changesBody.safeParse({ instruction: "Örnek: eski fiyatları kaldır" }).success).toBe(
      true,
    );
    expect(changesBody.safeParse({ instruction: "Örnek", area: "B" }).success).toBe(true);
    expect(changesBody.safeParse({ instruction: "  " }).success).toBe(false);
    expect(changesBody.safeParse({ instruction: "x".repeat(4001) }).success).toBe(false);
    expect(changeSetView.safeParse(set).success).toBe(true);
    expect(changeSetView.safeParse({ ...set, kind: "delete" }).success).toBe(false);
    expect(changeSetView.safeParse({ ...set, state: "done" }).success).toBe(false);
    const examples = Array.from({ length: 10 }, (_, i) => ({
      ...line,
      n: i + 1,
      claim_id: id(i + 10),
    }));
    expect(
      changeRead.safeParse({ set, by_action: { retire: 3, replace: 0 }, examples }).success,
    ).toBe(true);
    expect(
      changeRead.safeParse({
        set,
        by_action: { retire: 3, replace: 0 },
        examples: [...examples, line],
      }).success,
    ).toBe(false);
    expect(changeLine.safeParse({ ...line, action: "replace", new_claim_id: id(5) }).success).toBe(
      true,
    );
    expect(changeLine.safeParse({ ...line, before_state: "gone" }).success).toBe(false);
    expect(changeLine.safeParse({ ...line, n: 0 }).success).toBe(false);
  });
  it("the lists of change sets and their lines are bounded and keyed", () => {
    expect(changesQuery.safeParse({ state: "applied", limit: "50" }).success).toBe(true);
    expect(changesQuery.safeParse({ limit: "51" }).success).toBe(false);
    expect(changesQuery.safeParse({ state: "finished" }).success).toBe(false);
    expect(changeLinesQuery.parse({})).toEqual({ after: 0, limit: 200 });
    expect(changeLinesQuery.safeParse({ after: "500", limit: "200" }).success).toBe(true);
    expect(changeLinesQuery.safeParse({ limit: "201" }).success).toBe(false);
    expect(changeLinesQuery.safeParse({ after: "-1" }).success).toBe(false);
  });
  it("approve and undo answer with a task, dismiss with the set", () => {
    expect(changeStarted.safeParse({ task_id: id(7) }).success).toBe(true);
    expect(changeStarted.safeParse({}).success).toBe(false);
    expect(changeDismissReply.safeParse({ set: { ...set, state: "dismissed" } }).success).toBe(
      true,
    );
    expect(changeDismissReply.safeParse({ set: { ...set, state: "finished" } }).success).toBe(
      false,
    );
  });
  it("a file is removed or sorted again with one call, and a new version is an upload that replaces", () => {
    expect(removeReply.safeParse({ change_set_id: id(1), task_id: id(2) }).success).toBe(true);
    expect(resortBody.safeParse({ hint: "B" }).success).toBe(true);
    expect(resortBody.safeParse({ hint: "" }).success).toBe(false);
    const fields = { batch_id: id(1), path: "", last_modified: 1764000000000 };
    expect(uploadFields.safeParse({ ...fields, replaces: id(9) }).success).toBe(true);
    expect(uploadFields.safeParse({ ...fields, replaces: "x" }).success).toBe(false);
    expect(uploadFields.safeParse(fields).success).toBe(true);
    expect(apiError.safeParse({ error: "too_late" }).success).toBe(true);
    for (const code of ["too_many_fixes", "storage_full"]) {
      expect(apiError.safeParse({ error: code }).success).toBe(true);
    }
  });
});
