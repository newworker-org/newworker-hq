// Ask's calls of migration 0013 (api.md, "Phase 2"), against a real database, signed in as hq_access.
// Rows are written as the owner here, past the seal, so each test decides exactly what is there.
// Three people: a Yönetici (founder) who asks, an engineer who asks, and an engineer who only looks.
// Contract line B-S4 (esad, 15 Dec 2026 2:43 PM): a conversation is its starter's only. The founder reads nothing
// of another person's conversation (404), exactly as the looker reads nothing of it.

import {
  answerReply,
  answersReply,
  apiError,
  conversationsReply,
  countsReply,
  markReply,
  meReply,
  pickReply,
  todayReply,
  turnsReply,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { plainQuestion, searchPattern } from "../../src/data/ask.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

type H = ReturnType<typeof harness>;
let founder: H;
let asker: H;
let looker: H;
let founderId: string;
let askerId: string;
let lookerId: string;
let a: { id: string; slug: string };
let b: { id: string; slug: string };
let task: string;
let taskB: string;

const errorOf = (json: unknown) => apiError.parse(json).error;

async function brain(name: string) {
  const slug = unique("ornek-ask");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name) values ('company', $1, $2) returning id",
    [slug, name],
  );
  return { id: rows[0]?.id ?? "", slug };
}

async function newTask(brainId: string, state = "done") {
  const rows = await asOwner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, state) values ($1, 'answerer', 'ask', 'ask', $2)
     returning id`,
    [brainId, state],
  );
  return rows[0]?.id ?? "";
}

async function conversation(brainId: string, by: string, at?: string) {
  const rows = await asOwner<{ id: string }>(
    `insert into conversation (brain_id, started_by, created_at) values ($1, $2, coalesce($3::timestamptz, now()))
     returning id`,
    [brainId, by, at ?? null],
    true,
  );
  return rows[0]?.id ?? "";
}

/** One answer as the owner. With no conversation it is an exam or command-line answer. */
async function answer(
  brainId: string,
  o: {
    task?: string;
    question: string;
    by: string | null;
    conversation?: string;
    turn?: number;
    thinking?: string;
    askBack?: string;
    known?: unknown[];
  },
) {
  const rows = await asOwner<{ id: string }>(
    `insert into answer (brain_id, task_id, question, asked_by, found, sensitivity, conversation_id, turn,
                         thinking, ask_back, known)
     values ($1, $2, $3, $4, true, 2, $5, $6, $7, $8, $9::jsonb) returning id`,
    [
      brainId,
      o.task ?? (brainId === a.id ? task : taskB),
      o.question,
      o.by,
      o.conversation ?? null,
      o.turn ?? null,
      o.thinking ?? null,
      o.askBack ?? null,
      JSON.stringify(o.known ?? []),
    ],
    true,
  );
  return rows[0]?.id ?? "";
}

async function thing(brainId: string, name: string) {
  const rows = await asOwner<{ id: string }>(
    "insert into thing (brain_id, kind, name, section_code) values ($1, 'org', $2, 'B') returning id",
    [brainId, name],
    true,
  );
  return rows[0]?.id ?? "";
}

async function fact(brainId: string, extra: { trust?: boolean; from?: string; to?: string } = {}) {
  const rows = await asOwner<{ id: string }>(
    `insert into claim (brain_id, kind, section_code, short, body, origin, seen_by, true_from, true_to)
     values ($1, 'fact', 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'room', $2, $3) returning id`,
    [brainId, extra.from ?? null, extra.to ?? null],
    true,
  );
  const id = rows[0]?.id ?? "";
  if (extra.trust) {
    await asOwner(
      "update claim set trust = 'confirmed', confirmed_by = $2, confirmed_at = now() where id = $1",
      [id, founderId],
      true,
    );
  }
  return id;
}

/** A question back on a turn, with "hepsi" and one choice per thing. */
async function choices(brainId: string, answerId: string, things: string[]) {
  await asOwner(
    "insert into ask_back_choice (brain_id, answer_id, n, label, thing_id) values ($1, $2, 0, 'hepsi', null)",
    [brainId, answerId],
    true,
  );
  for (const [i, t] of things.entries()) {
    await asOwner(
      "insert into ask_back_choice (brain_id, answer_id, n, label, thing_id) values ($1, $2, $3, $4, $5)",
      [brainId, answerId, i + 1, `Örnek ${i + 1}`, t],
      true,
    );
  }
}

beforeAll(async () => {
  const emails = [unique("kurucu"), unique("soran"), unique("bakan")].map(
    (e) => `${e}@example.com`,
  );
  founder = harness(devSettings(emails[0] ?? ""));
  asker = harness(devSettings(emails[1] ?? ""));
  looker = harness(devSettings(emails[2] ?? ""));
  founderId = (
    await addPerson(founder.data, { email: emails[0], name: "Örnek Kurucu", role: "founder" })
  ).id;
  askerId = (
    await addPerson(founder.data, { email: emails[1], name: "Örnek Soran", role: "engineer" })
  ).id;
  lookerId = (
    await addPerson(founder.data, { email: emails[2], name: "Örnek Bakan", role: "engineer" })
  ).id;
  a = await brain("Örnek Alfa");
  b = await brain("Örnek Beta");
  task = await newTask(a.id);
  taskB = await newTask(b.id);
});
afterAll(async () => {
  await founder.end();
  await asker.end();
  await looker.end();
});

describe("the folded question (answer.question_plain)", () => {
  it("the database's column equals its code twin, on any server, and makes É small", async () => {
    const samples = [
      "İSTANBUL Işık fiyatı?",
      "SOCIÉTÉ ŞĞÜÖÇ âîû",
      "ılık IĞDIR",
      "Örnek_%\\",
      "ÇAĞRI SOCIÉTÉ",
    ];
    for (const q of samples) {
      const id = await answer(a.id, { question: q, by: askerId });
      const rows = await asOwner<{ p: string }>(
        "select question_plain as p from answer where id = $1",
        [id],
        true,
      );
      expect(rows[0]?.p, q).toBe(plainQuestion(q));
    }
    expect(plainQuestion("SOCIÉTÉ")).toBe("société");
    expect(plainQuestion("ÇAĞRI SOCIÉTÉ")).toBe("cagri société");
    const stored = await answer(a.id, { question: "SOCIÉTÉ", by: askerId });
    const rows = await asOwner<{ p: string }>(
      "select question_plain as p from answer where id = $1",
      [stored],
      true,
    );
    expect(rows[0]?.p).toBe("société");
    expect(plainQuestion("İSTANBUL Işık")).toBe("istanbul isik");
  });

  it("a search pattern escapes \\ % and _", () => {
    expect(searchPattern("a%b_c\\d")).toBe("%a\\%b\\_c\\\\d%");
  });
});

describe("GET /api/brains/:slug/conversations and …/turns", () => {
  let mine: string;
  let older: string;
  let turn2: string;

  beforeAll(async () => {
    older = await conversation(a.id, founderId, "2026-11-26T20:30:00Z"); // 23:30 in Istanbul, on the 26th
    await answer(a.id, {
      question: "Örnek: kurucunun sorusu",
      by: founderId,
      conversation: older,
      turn: 1,
    });
    mine = await conversation(a.id, askerId, "2026-11-26T21:30:00Z"); // 00:30 in Istanbul, on the 27th
    await answer(a.id, { question: "Örnek: ilk soru", by: askerId, conversation: mine, turn: 1 });
    turn2 = await answer(a.id, {
      question: "Örnek: ikinci soru",
      by: askerId,
      conversation: mine,
      turn: 2,
    });
    // An exam answer in the same Brain: never listed.
    await answer(a.id, { question: "Örnek: sınav sorusu", by: null });
  });

  it("lists only the viewer's own conversations, newest first, by Istanbul day, with the title", async () => {
    const reply = await asker.call(`/api/brains/${a.slug}/conversations`);
    expect(reply.status).toBe(200);
    const got = conversationsReply.parse(reply.json);
    expect(got.total).toBe(1);
    expect(got.conversations.map((x) => x.id)).toEqual([mine]);
    expect(got.conversations[0]).toMatchObject({
      day: "2026-11-27",
      turns: 2,
      title: "Örnek: ilk soru",
      mine: true,
    });
    expect(JSON.stringify(reply.json)).not.toContain("sınav");
    expect(JSON.stringify(reply.json)).not.toContain("kurucunun");
  });

  it("B-S4: a Yönetici lists and counts only their own; another person lists none of others", async () => {
    const own = conversationsReply.parse(
      (await founder.call(`/api/brains/${a.slug}/conversations`)).json,
    );
    expect(own.conversations.map((x) => [x.id, x.title, x.mine])).toEqual([
      [older, "Örnek: kurucunun sorusu", true],
    ]);
    expect(own.total).toBe(1);
    expect(JSON.stringify(own)).not.toContain("ilk soru");
    const none = conversationsReply.parse(
      (await looker.call(`/api/brains/${a.slug}/conversations`)).json,
    );
    expect(none.conversations).toEqual([]);
    expect(none.total).toBe(0);
  });

  it("pages with limit and before", async () => {
    const later = await conversation(a.id, askerId, "2026-11-28T09:00:00Z");
    await answer(a.id, {
      question: "Örnek: sonraki soru",
      by: askerId,
      conversation: later,
      turn: 1,
    });
    const one = conversationsReply.parse(
      (await asker.call(`/api/brains/${a.slug}/conversations?limit=1`)).json,
    );
    expect(one.conversations.map((x) => x.id)).toEqual([later]);
    expect(one.next).not.toBeNull();
    const two = conversationsReply.parse(
      (
        await asker.call(
          `/api/brains/${a.slug}/conversations?limit=1&before=${encodeURIComponent(one.next ?? "")}`,
        )
      ).json,
    );
    expect(two.conversations.map((x) => x.id)).toEqual([mine]);
    expect(two.total).toBe(2);
  });

  it.each(["limit=0", "limit=51", "limit=x", "before=yesterday", "limit=1&limit=2"])(
    "a wrong page %s: 400",
    async (query) => {
      const reply = await asker.call(`/api/brains/${a.slug}/conversations?${query}`);
      expect(reply.status).toBe(400);
    },
  );

  it("an unknown Brain: 404", async () => {
    expect((await asker.call("/api/brains/ornek-yok-boyle/conversations")).status).toBe(404);
  });

  it("reads a conversation's turns, newest first, with how many are older", async () => {
    const reply = await asker.call(`/api/brains/${a.slug}/conversations/${mine}/turns?limit=1`);
    expect(reply.status).toBe(200);
    const got = turnsReply.parse(reply.json);
    expect(got.turns.map((t) => [t.turn, t.answer_id, t.question, t.state])).toEqual([
      [2, turn2, "Örnek: ikinci soru", "ready"],
    ]);
    expect(got.older).toBe(1);
    const rest = turnsReply.parse(
      (await asker.call(`/api/brains/${a.slug}/conversations/${mine}/turns?before_turn=2`)).json,
    );
    expect(rest.turns.map((t) => t.turn)).toEqual([1]);
    expect(rest.older).toBe(0);
  });

  it("B-S4: someone else's conversation is 404 not_found, for a Yönetici too; its starter reads it", async () => {
    for (const who of [looker, founder]) {
      const reply = await who.call(`/api/brains/${a.slug}/conversations/${mine}/turns`);
      expect(reply.status).toBe(404);
      expect(errorOf(reply.json)).toBe("not_found");
      expect(reply.text).not.toContain("ilk soru");
    }
    expect((await asker.call(`/api/brains/${a.slug}/conversations/${older}/turns`)).status).toBe(
      404,
    );
    expect((await founder.call(`/api/brains/${a.slug}/conversations/${older}/turns`)).status).toBe(
      200,
    );
  });

  it("B-S4: a Yönetici cannot read an answer of someone else's conversation, nor its task's steps (404)", async () => {
    // A Brain of its own, so its one task is this turn's alone (a later test counts the tasks of Brain a).
    const own = await brain("Örnek Adımlar");
    const t = await newTask(own.id);
    const conv = await conversation(own.id, askerId);
    const turn = await answer(own.id, {
      task: t,
      question: "Örnek: adımlı soru",
      by: askerId,
      conversation: conv,
      turn: 1,
    });
    for (const who of [looker, founder]) {
      const read = await who.call(`/api/brains/${own.slug}/answers/${turn}`);
      expect(read.status).toBe(404);
      expect(errorOf(read.json)).toBe("not_found");
      expect(read.text).not.toContain("adımlı soru");
      const steps = await who.call(`/api/brains/${own.slug}/tasks/${t}/steps`);
      expect(steps.status).toBe(404);
      expect(errorOf(steps.json)).toBe("not_found");
    }
    const read = await asker.call(`/api/brains/${own.slug}/answers/${turn}`);
    expect(read.status).toBe(200);
    expect(answerReply.parse(read.json).answer.question).toBe("Örnek: adımlı soru");
    expect((await asker.call(`/api/brains/${own.slug}/tasks/${t}/steps`)).status).toBe(200);
  });

  it("B-S4: a Yönetici cannot ask on in someone else's conversation: not_found (the route's 404), not 403", async () => {
    // The data call itself: this harness has no model, so the route would stop at 503 model_down first.
    const queued = await founder.data.queueTurn(a.slug, {
      question: "Örnek: araya girme",
      personId: founderId,
      conversationId: mine,
      budgetUsd: "0.5",
    });
    expect(queued).toEqual({ kind: "not_found" });
    const tasks = await asOwner<{ n: number }>(
      "select count(*)::int as n from answer where conversation_id = $1",
      [mine],
      true,
    );
    expect(tasks[0]?.n).toBe(2);
  });

  it("a conversation of another Brain, or no id: 404", async () => {
    expect((await asker.call(`/api/brains/${b.slug}/conversations/${mine}/turns`)).status).toBe(
      404,
    );
    expect((await asker.call(`/api/brains/${a.slug}/conversations/not-an-id/turns`)).status).toBe(
      404,
    );
  });
});

describe("GET /api/brains/:slug/answers: search and the three lists, turns only", () => {
  let c: string;
  let isik: string;
  let percent: string;
  let thought: string;

  beforeAll(async () => {
    c = await conversation(a.id, askerId);
    isik = await answer(a.id, {
      question: "Örnek Işık fiyatı ne?",
      by: askerId,
      conversation: c,
      turn: 1,
    });
    percent = await answer(a.id, {
      question: "Örnek oran %50 mi?",
      by: askerId,
      conversation: c,
      turn: 2,
    });
    thought = await answer(a.id, {
      question: "Örnek yorumlu soru",
      by: askerId,
      conversation: c,
      turn: 3,
      thinking: "Örnek: bir düşünce\nÖrnek: ikinci düşünce",
    });
    // The same words in an exam answer and in someone else's turn: never found.
    await answer(a.id, { question: "Örnek Işık fiyatı ne?", by: null });
    const other = await conversation(a.id, lookerId);
    await answer(a.id, {
      question: "Örnek Işık başka",
      by: lookerId,
      conversation: other,
      turn: 1,
    });
  });

  const search = async (who: H, query: string) => {
    const reply = await who.call(`/api/brains/${a.slug}/answers?${query}`);
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    return answersReply.parse(reply.json).answers;
  };

  it("finds the asker's own turns by folded words: isik finds Işık", async () => {
    const found = await search(asker, "q=isik");
    expect(found.map((x) => x.answer_id)).toEqual([isik]);
    expect(found[0]).toMatchObject({
      question: "Örnek Işık fiyatı ne?",
      conversation_id: c,
      turn: 1,
    });
  });

  it("a wildcard is a plain letter: % finds only a question that holds %", async () => {
    expect((await search(asker, `q=${encodeURIComponent("%5")}`)).map((x) => x.answer_id)).toEqual([
      percent,
    ]);
    expect(await search(asker, `q=${encodeURIComponent("__")}`)).toEqual([]);
  });

  it("another person's search does not find these questions, a Yönetici's neither (B-S4)", async () => {
    for (const who of [looker, founder]) {
      const found = await search(who, "q=isik");
      expect(found.every((x) => x.answer_id !== isik)).toBe(true);
      const all = await search(who, "limit=50");
      expect(all.some((x) => [isik, percent, thought].includes(x.answer_id))).toBe(false);
    }
    // The looker's own turn holds the same word: their search finds it, and only theirs.
    const theirs = await search(looker, "q=isik");
    expect(theirs.map((x) => x.question)).toEqual(["Örnek Işık başka"]);
  });

  it("Yorumlu: turns with thinking, and its count of lines", async () => {
    const found = await search(asker, "filter=thinking");
    expect(found.map((x) => x.answer_id)).toContain(thought);
    expect(found.find((x) => x.answer_id === thought)?.thinking).toBe(2);
    expect(found.every((x) => x.thinking > 0)).toBe(true);
  });

  it.each(["q=a", `q=${"x".repeat(201)}`, "filter=pinned", "q=ab&q=cd", "limit=99"])(
    "a wrong search %s: 400",
    async (query) => {
      expect((await asker.call(`/api/brains/${a.slug}/answers?${query}`)).status).toBe(400);
    },
  );

  it("never lists an exam answer", async () => {
    const all = await search(founder, "limit=50");
    const exam = await asOwner<{ id: string }>(
      "select id from answer where brain_id = $1 and conversation_id is null",
      [a.id],
      true,
    );
    const shown = new Set(all.map((x) => x.answer_id));
    expect(exam.length).toBeGreaterThan(0);
    expect(exam.some((r) => shown.has(r.id))).toBe(false);
  });
});

describe("B-S4: the lists hold only the viewer's own turns; nobody else, a Yönetici included, gets a line", () => {
  let shown: { slug: string };
  let turn: string;
  const SECRET = "Örnek gizli soru metni";

  beforeAll(async () => {
    const own = await brain("Örnek Gizli");
    shown = own;
    const t = await newTask(own.id);
    const c = await conversation(own.id, askerId);
    turn = await answer(own.id, {
      task: t,
      question: SECRET,
      by: askerId,
      conversation: c,
      turn: 1,
      thinking: "Örnek: bir düşünce",
    });
    for (const [kind, reason] of [
      ["keep", null],
      ["flag", "wrong"],
    ] as const) {
      await asOwner(
        "insert into mark (brain_id, kind, answer_id, reason, by_person) values ($1, $2, $3, $4, $5)",
        [own.id, kind, turn, reason, askerId],
        true,
      );
    }
  });

  const lineOf = async (who: H, query: string) => {
    const reply = await who.call(`/api/brains/${shown.slug}/answers${query}`);
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    return answersReply.parse(reply.json).answers.find((x) => x.answer_id === turn);
  };

  it.each(["", "?filter=kept", "?filter=flagged", "?filter=thinking"])(
    "the list %j: the asker reads their line; the looker and a Yönetici get no line at all",
    async (query) => {
      expect((await lineOf(asker, query))?.question).toBe(SECRET);
      expect(await lineOf(looker, query)).toBeUndefined();
      expect(await lineOf(founder, query)).toBeUndefined();
    },
  );
});

describe("keep, flag and undo (POST …/marks, …/marks/:id/undo)", () => {
  let c: string;
  let turn: string;
  let back: string;
  let exam: string;

  beforeAll(async () => {
    c = await conversation(a.id, askerId);
    turn = await answer(a.id, {
      question: "Örnek: tutulacak",
      by: askerId,
      conversation: c,
      turn: 1,
    });
    back = await answer(a.id, {
      question: "Örnek: hangisi?",
      by: askerId,
      conversation: c,
      turn: 2,
      askBack: "Hangisi?",
    });
    exam = await answer(a.id, { question: "Örnek: sınav", by: null });
  });

  const mark = (who: H, body: unknown, slug = a.slug) =>
    who.call(`/api/brains/${slug}/marks`, { method: "POST", body });

  it("a keep: 201 with who and when; a second keep answers 200 with the same mark", async () => {
    const first = await mark(asker, { kind: "keep", answer_id: turn });
    expect(first.status).toBe(201);
    const made = markReply.parse(first.json).mark;
    expect(made).toMatchObject({
      kind: "keep",
      answer_id: turn,
      by: { id: askerId, name: "Örnek Soran" },
      undone_at: null,
    });
    const again = await mark(asker, { kind: "keep", answer_id: turn });
    expect(again.status).toBe(200);
    expect(markReply.parse(again.json).mark.id).toBe(made.id);
    const list = answersReply.parse(
      (await asker.call(`/api/brains/${a.slug}/answers?filter=kept`)).json,
    );
    expect(list.answers.map((x) => x.answer_id)).toContain(turn);
  });

  it("two keeps at the same moment leave one keep", async () => {
    const t = await answer(a.id, {
      question: "Örnek: aynı anda",
      by: askerId,
      conversation: c,
      turn: 3,
    });
    const replies = await Promise.all([
      mark(asker, { kind: "keep", answer_id: t }),
      mark(asker, { kind: "keep", answer_id: t }),
    ]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 201]);
    const rows = await asOwner(
      "select 1 from mark where answer_id = $1 and kind = 'keep'",
      [t],
      true,
    );
    expect(rows).toHaveLength(1);
  });

  it("a question back is never kept (400), but can be flagged (201)", async () => {
    expect((await mark(asker, { kind: "keep", answer_id: back })).status).toBe(400);
    const flag = await mark(asker, { kind: "flag", reason: "badly_told", answer_id: back });
    expect(flag.status).toBe(201);
    expect(markReply.parse(flag.json).mark).toMatchObject({ kind: "flag", reason: "badly_told" });
  });

  it("an exam answer, another Brain's answer or fact, or a missing one: 404", async () => {
    expect((await mark(asker, { kind: "keep", answer_id: exam })).status).toBe(404);
    expect((await mark(asker, { kind: "keep", answer_id: turn }, b.slug)).status).toBe(404);
    const factB = await fact(b.id);
    expect((await mark(asker, { kind: "flag", reason: "wrong", claim_id: factB })).status).toBe(
      404,
    );
    expect((await mark(asker, { kind: "keep", answer_id: crypto.randomUUID() })).status).toBe(404);
  });

  it.each([
    {},
    { kind: "keep" },
    { kind: "flag", reason: "wrong" },
    { kind: "flag", reason: "other", answer_id: "00000000-0000-4000-8000-000000000001" },
    { kind: "pin", answer_id: "00000000-0000-4000-8000-000000000001" },
  ])("a wrong body %j: 400", async (body) => {
    expect((await mark(asker, body)).status).toBe(400);
  });

  it("a flag on a fact; undo by its author 201, again 200; nobody else, a Yönetici neither (403)", async () => {
    const f = await fact(a.id);
    const made = markReply.parse(
      (await mark(asker, { kind: "flag", reason: "missing", claim_id: f })).json,
    ).mark;
    const notYours = await looker.call(`/api/brains/${a.slug}/marks/${made.id}/undo`, {
      method: "POST",
    });
    expect(notYours.status).toBe(403);
    expect(errorOf(notYours.json)).toBe("not_allowed");
    const undone = await asker.call(`/api/brains/${a.slug}/marks/${made.id}/undo`, {
      method: "POST",
    });
    expect(undone.status).toBe(201);
    expect(markReply.parse(undone.json).mark.undone_at).not.toBeNull();
    const again = await asker.call(`/api/brains/${a.slug}/marks/${made.id}/undo`, {
      method: "POST",
    });
    expect(again.status).toBe(200);

    const other = markReply.parse(
      (await mark(asker, { kind: "flag", reason: "wrong", claim_id: f })).json,
    ).mark;
    const founders = await founder.call(`/api/brains/${a.slug}/marks/${other.id}/undo`, {
      method: "POST",
    });
    expect(founders.status).toBe(403);
    expect(errorOf(founders.json)).toBe("not_allowed");
  });

  it("B-S4: a Yönetici cannot keep, flag, see or undo the marks of someone else's turn (404)", async () => {
    const t = await answer(a.id, {
      question: "Örnek: başkasının işareti",
      by: askerId,
      conversation: c,
      turn: 5,
    });
    const kept = markReply.parse((await mark(asker, { kind: "keep", answer_id: t })).json).mark;
    for (const who of [founder, looker]) {
      for (const body of [
        { kind: "keep", answer_id: t },
        { kind: "flag", reason: "wrong", answer_id: t },
      ]) {
        const made = await mark(who, body);
        expect(made.status).toBe(404);
        expect(errorOf(made.json)).toBe("not_found");
      }
      const undo = await who.call(`/api/brains/${a.slug}/marks/${kept.id}/undo`, {
        method: "POST",
      });
      expect(undo.status).toBe(404);
      expect(errorOf(undo.json)).toBe("not_found");
      const read = await who.call(`/api/brains/${a.slug}/answers/${t}`);
      expect(read.status).toBe(404);
      expect(read.text).not.toContain(kept.id);
      const list = answersReply.parse(
        (await who.call(`/api/brains/${a.slug}/answers?filter=kept`)).json,
      );
      expect(list.answers.map((x) => x.answer_id)).not.toContain(t);
    }
    // The starter sees the keep and may take it back.
    const own = answerReply.parse((await asker.call(`/api/brains/${a.slug}/answers/${t}`)).json);
    expect(own.answer.kept?.id).toBe(kept.id);
    expect(
      (await asker.call(`/api/brains/${a.slug}/marks/${kept.id}/undo`, { method: "POST" })).status,
    ).toBe(201);
  });

  it("after an undo the answer is not kept; keeping again adds a new mark", async () => {
    const t = await answer(a.id, {
      question: "Örnek: geri al",
      by: askerId,
      conversation: c,
      turn: 4,
    });
    const first = markReply.parse((await mark(asker, { kind: "keep", answer_id: t })).json).mark;
    await asker.call(`/api/brains/${a.slug}/marks/${first.id}/undo`, { method: "POST" });
    const turns = turnsReply.parse(
      (await asker.call(`/api/brains/${a.slug}/conversations/${c}/turns`)).json,
    );
    expect(turns.turns.find((x) => x.answer_id === t)?.kept).toBe(false);
    const second = await mark(asker, { kind: "keep", answer_id: t });
    expect(second.status).toBe(201);
    expect(markReply.parse(second.json).mark.id).not.toBe(first.id);
  });

  it("an undo of another Brain's mark, or of a missing one: 404", async () => {
    const made = markReply.parse(
      (await mark(asker, { kind: "flag", reason: "wrong", answer_id: turn })).json,
    ).mark;
    expect(
      (await asker.call(`/api/brains/${b.slug}/marks/${made.id}/undo`, { method: "POST" })).status,
    ).toBe(404);
    expect(
      (
        await asker.call(`/api/brains/${a.slug}/marks/${crypto.randomUUID()}/undo`, {
          method: "POST",
        })
      ).status,
    ).toBe(404);
  });
});

describe("changed: a fact in the packet left live after the answer", () => {
  it("a fact retired after the answer marks it; one retired before does not", async () => {
    const c = await conversation(a.id, askerId);
    const early = await fact(a.id);
    await asOwner("update claim set state = 'superseded' where id = $1", [early], true);
    const t1 = await answer(a.id, {
      question: "Örnek: eski",
      by: askerId,
      conversation: c,
      turn: 1,
    });
    await asOwner(
      "insert into answer_fact (brain_id, answer_id, claim_id, use) values ($1, $2, $3, 'seen')",
      [a.id, t1, early],
      true,
    );
    const late = await fact(a.id);
    const t2 = await answer(a.id, {
      question: "Örnek: yeni",
      by: askerId,
      conversation: c,
      turn: 2,
    });
    await asOwner(
      "insert into answer_fact (brain_id, answer_id, claim_id, use, sentence) values ($1, $2, $3, 'used', 0)",
      [a.id, t2, late],
      true,
    );
    await asOwner(
      "update claim set state = 'rejected', retired_reason = 'Örnek' where id = $1",
      [late],
      true,
    );
    const got = turnsReply.parse(
      (await asker.call(`/api/brains/${a.slug}/conversations/${c}/turns`)).json,
    );
    const changed = Object.fromEntries(got.turns.map((t) => [t.answer_id, t.changed]));
    expect(changed).toEqual({ [t1]: false, [t2]: true });
  });
});

describe("POST …/answers/:answer_id/pick: a tap stores the choice only", () => {
  let c: string;
  let back: string;
  let things: string[];

  beforeAll(async () => {
    things = [await thing(a.id, "Örnek Şirket Bir"), await thing(a.id, "Örnek Şirket İki")];
    c = await conversation(a.id, askerId);
    await answer(a.id, {
      question: "Örnek: kâğıt ne diyor?",
      by: askerId,
      conversation: c,
      turn: 1,
    });
    back = await answer(a.id, {
      question: "Örnek: kâğıt ne diyor?",
      by: askerId,
      conversation: c,
      turn: 2,
      askBack: "Hangi şirketin kâğıdı?",
    });
    await choices(a.id, back, things);
  });

  const pick = (who: H, id: string, body: unknown, slug = a.slug) =>
    who.call(`/api/brains/${slug}/answers/${id}/pick`, { method: "POST", body });

  it("B-S4: not the starter, even a Yönetici: 404 not_found", async () => {
    const reply = await pick(founder, back, { n: 1 });
    expect(reply.status).toBe(404);
    expect(errorOf(reply.json)).toBe("not_found");
  });

  it.each([{}, { n: 6 }, { n: -1 }, { n: 1.5 }, { n: "1" }])(
    "a wrong body %j: 400 bad_request",
    async (body) => {
      const reply = await pick(asker, back, body);
      expect(reply.status).toBe(400);
      expect(errorOf(reply.json)).toBe("bad_request");
    },
  );

  it("a number that is not a choice of this turn: 400 wrong_choice", async () => {
    const reply = await pick(asker, back, { n: 3 });
    expect(reply.status).toBe(400);
    expect(errorOf(reply.json)).toBe("wrong_choice");
  });

  it("a tap: 200 with the choice stored, no turn added and no task queued; a second tap: 409 already_tapped", async () => {
    const before = await asOwner<{ tasks: number; answers: number }>(
      `select (select count(*)::int from task) as tasks,
              (select count(*)::int from answer where conversation_id = $1) as answers`,
      [c],
      true,
    );
    const reply = await pick(asker, back, { n: 2 });
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    const got = pickReply.parse(reply.json).ask_back;
    expect(Object.keys(reply.json as object)).toEqual(["ask_back"]);
    expect(got).toMatchObject({ question: "Hangi şirketin kâğıdı?", picked: 2, open: false });
    expect(got.picked_at).not.toBeNull();
    expect(got.choices.map((x) => [x.n, x.thing_id])).toEqual([
      [0, null],
      [1, things[0]],
      [2, things[1]],
    ]);
    const after = await asOwner<{ tasks: number; answers: number }>(
      `select (select count(*)::int from task) as tasks,
              (select count(*)::int from answer where conversation_id = $1) as answers`,
      [c],
      true,
    );
    expect(after[0]?.answers).toBe(before[0]?.answers);
    // Other test files may add tasks at the same moment; none of them is in this Brain.
    const mine = await asOwner<{ n: number }>(
      "select count(*)::int as n from task where brain_id = $1",
      [a.id],
    );
    expect(mine[0]?.n).toBe(1);
    const again = await pick(asker, back, { n: 1 });
    expect(again.status).toBe(409);
    expect(errorOf(again.json)).toBe("already_tapped");
  });

  it("two taps at the same moment store one", async () => {
    const c2 = await conversation(a.id, askerId);
    const q = await answer(a.id, {
      question: "Örnek: iki dokunuş",
      by: askerId,
      conversation: c2,
      turn: 1,
      askBack: "Hangisi?",
    });
    await choices(a.id, q, things);
    const replies = await Promise.all([pick(asker, q, { n: 1 }), pick(asker, q, { n: 2 })]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    const rows = await asOwner<{ p: number }>(
      "select ask_back_pick as p from answer where id = $1",
      [q],
      true,
    );
    const won = replies.find((r) => r.status === 200);
    expect(rows[0]?.p).toBe(pickReply.parse(won?.json).ask_back.picked);
  });

  it("passed by a newer turn, or a turn that does not ask back: 409 not_a_question_back", async () => {
    const c3 = await conversation(a.id, askerId);
    const q = await answer(a.id, {
      question: "Örnek: geçildi",
      by: askerId,
      conversation: c3,
      turn: 1,
      askBack: "Hangisi?",
    });
    await choices(a.id, q, things);
    const plain = await answer(a.id, {
      question: "Örnek: yeni soru",
      by: askerId,
      conversation: c3,
      turn: 2,
    });
    for (const id of [q, plain]) {
      const reply = await pick(asker, id, { n: 1 });
      expect(reply.status).toBe(409);
      expect(errorOf(reply.json)).toBe("not_a_question_back");
    }
  });

  it("an exam answer, another Brain, or no id: 404", async () => {
    const exam = await answer(a.id, { question: "Örnek: sınav", by: null });
    expect((await pick(asker, exam, { n: 1 })).status).toBe(404);
    expect((await pick(asker, back, { n: 1 }, b.slug)).status).toBe(404);
    expect((await pick(asker, "not-an-id", { n: 1 })).status).toBe(404);
  });
});

describe("the frame: counts, own_brain, today", () => {
  it("GET …/counts: live facts, the checked ones, those in clash, and the newest", async () => {
    const z = await brain("Örnek Sayım");
    const empty = countsReply.parse((await asker.call(`/api/brains/${z.slug}/counts`)).json);
    expect(empty).toEqual({ facts: 0, checked: 0, in_clash: 0, latest_at: null });
    const one = await fact(z.id, { trust: true, from: "2026-01-01", to: "2026-06-30" });
    const two = await fact(z.id, { from: "2026-03-01" });
    const three = await fact(z.id, { from: "2025-01-01", to: "2025-12-31" });
    const gone = await fact(z.id);
    await asOwner("update claim set state = 'superseded' where id = $1", [gone], true);
    await asOwner(
      `insert into claim_tie (from_id, to_id, tie) values ($1, $2, 'clashes'), ($1, $3, 'clashes'), ($2, $4, 'clashes')`,
      [one, two, three, gone],
      true,
    );
    const reply = await asker.call(`/api/brains/${z.slug}/counts`);
    expect(reply.status).toBe(200);
    const got = countsReply.parse(reply.json);
    // one and two overlap; three's period does not meet one's; gone is not live.
    expect(got).toMatchObject({ facts: 3, checked: 1, in_clash: 2 });
    expect(got.latest_at).not.toBeNull();
    expect((await asker.call("/api/brains/ornek-yok-boyle/counts")).status).toBe(404);
  });

  it("GET /api/me carries our own Brain", async () => {
    const got = meReply.parse((await asker.call("/api/me")).json);
    expect(got.own_brain).toEqual({ slug: "newworker", name: "newworker" });
    expect(got.person.id).toBe(askerId);
  });

  it("GET /api/live/today: the day in Istanbul, and the steps since its midnight", async () => {
    // The test clock says 2026-11-27 09:00 UTC, which is 12:00 in Istanbul.
    const t = await newTask(a.id, "running");
    const before = todayReply.parse((await asker.call("/api/live/today")).json);
    expect(before.day).toBe("2026-11-27");
    await asOwner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, at) values
         ($1, 1, $2, 'ornek-worker', 'note', 'queued', '2026-11-26T20:59:00Z'),
         ($1, 2, $2, 'ornek-worker', 'note', 'queued', '2026-11-26T21:01:00Z'),
         ($1, 3, $2, 'ornek-worker', 'note', 'queued', '2026-11-27T08:59:00Z')`,
      [t, a.id],
    );
    const after = todayReply.parse((await asker.call("/api/live/today")).json);
    expect(after.lines - before.lines).toBe(2);
  });

  it("an address that is not a person is refused at the door", async () => {
    const out = harness(devSettings("ornek-yok@example.com"));
    try {
      expect((await out.call("/api/live/today")).status).toBe(403);
    } finally {
      await out.end();
    }
  });
});

describe("GET …/answers/:id: a Known sentence with no fact is kept, also when it repeats its quote (task C3a)", () => {
  it("sends every Known sentence: the one that repeats its quote, the Brain's own, the one with a fact", async () => {
    const c = await conversation(a.id, askerId);
    const passage = "00000000-0000-4000-8000-00000000c3a1";
    const factId = await fact(a.id);
    const id = await answer(a.id, {
      question: "Örnek kurulum kaç hafta?",
      by: askerId,
      conversation: c,
      turn: 1,
      thinking: "Örnek: bir düşünce.",
      known: [
        {
          n: 0,
          sentence: "El sıkıştığımız gün 0. gündür.",
          facts: [],
          passages: [{ id: passage, quote: "El sıkıştığımız gün 0. gündür." }],
        },
        {
          n: 1,
          sentence: "Kurulum on iki haftada biter.",
          facts: [],
          passages: [{ id: passage, quote: "El sıkıştığımız gün 0. gündür." }],
        },
        {
          n: 2,
          sentence: "El sıkıştığımız gün 0. gündür.",
          facts: [factId],
          passages: [{ id: passage, quote: "El sıkıştığımız gün 0. gündür." }],
        },
      ],
    });
    const res = await asker.call(`/api/brains/${a.slug}/answers/${id}`);
    expect(res.status).toBe(200);
    const view = answerReply.parse(res.json).answer;
    // It passed the quote check, so it is checked content: the screen shows it under Yorum, never drops it.
    expect(view.known.map((k) => [k.n, k.facts.length])).toEqual([
      [0, 0],
      [1, 0],
      [2, 1],
    ]);
    expect(view.thinking).toEqual(["Örnek: bir düşünce."]);
  });
});

describe("GET …/answers/:id: a source's page and date (contract line F7.1)", () => {
  async function paper(o: { kind: string; title: string; docDate?: string; fileDate?: string }) {
    return (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity, doc_date, doc_date_basis, file_date)
         values ($1, $2, 'typed', $3, 'parsed', 1, $4::date,
                 case when $4::date is null then null else 'stated' end, $5::timestamptz)
         returning id::text`,
        [a.id, o.kind, o.title, o.docDate ?? null, o.fileDate ?? null],
        true,
      )
    )[0]?.id as string;
  }
  async function passage(record: string, page: number | null, pageLast: number | null) {
    return (
      await asOwner<{ id: string }>(
        `insert into passage (record_id, brain_id, page, page_last, start_char, end_char, body, sensitivity)
         values ($1, $2, $3, $4, 0, 10, 'Örnek metin.', 1) returning id::text`,
        [record, a.id, page, pageLast],
        true,
      )
    )[0]?.id as string;
  }

  it("gives the page (and the last page when it runs on), the stated date, else the file's day in Istanbul", async () => {
    const stated = await paper({
      kind: "file",
      title: "Örnek sözleşme",
      docDate: "2026-03-02",
      fileDate: "2026-05-01T10:00:00Z",
    });
    // 22:30 UTC on 9 Jan is 10 Jan in Istanbul.
    const filed = await paper({
      kind: "file",
      title: "Örnek teklif",
      fileDate: "2026-01-09T22:30:00Z",
    });
    const bare = await paper({ kind: "note", title: "Örnek not" });
    const p1 = await passage(stated, 4, 4);
    const p2 = await passage(filed, 4, 5);
    const p3 = await passage(bare, null, null);
    const c = await conversation(a.id, askerId);
    const id = await answer(a.id, {
      question: "Örnek teslim ne zaman?",
      by: askerId,
      conversation: c,
      turn: 1,
      known: [
        {
          n: 0,
          sentence: "Teslim martta.",
          facts: [],
          passages: [
            { id: p1, quote: "Örnek" },
            { id: p2, quote: "Örnek" },
          ],
        },
        { n: 1, sentence: "Not var.", facts: [], passages: [{ id: p3, quote: "Örnek" }] },
      ],
    });
    const res = await asker.call(`/api/brains/${a.slug}/answers/${id}`);
    expect(res.status).toBe(200);
    const view = answerReply.parse(res.json).answer;
    expect(view.sources.map((s) => [s.n, s.page, s.page_last, s.date, s.date_basis])).toEqual([
      [1, 4, null, "2026-03-02", "stated"],
      [2, 4, 5, "2026-01-10", "file"],
      [3, null, null, null, null],
    ]);
    expect(view.known.map((k) => k.sources)).toEqual([[1, 2], [3]]);
  });
});
