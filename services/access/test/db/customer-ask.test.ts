// Task C2.4: a customer asks their own Brain (design page 5, step 8; the lead's rulings of 11 Dec). POST ask opens to a
// real customer only, in the Brain of their membership; the question is answered from what they see (no H, no F; the
// Answerer's fence is tested in answerer.ts); the Brain's Ask reserve is its cap, and no package means no question; the
// reads of Sor carry no money, no marks of ours, no source we made and nobody else's conversation. Örnek data only.

import {
  answerReply,
  askReply,
  conversationsReply,
  customerSignInReply,
  newBrainReply,
  startersReply,
  stepsReply,
  turnsReply,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VIEW_HEADER } from "../../src/auth/face.js";
import { workersSync } from "../../src/cli/workers-sync.js";
import { FakeMail } from "../../src/mail/index.js";
import type { AskRunner } from "../../src/platform/types.js";
import { devSettings, TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, cookieFrom, harness, unique } from "./support.js";

const founderEmail = `${unique("ornek-kurucu")}@example.com`;
const mail = new FakeMail();
/** The runner is a stub: these tests are about the door, not the answer. It records what it was asked to start. */
const started: string[] = [];
const asks: AskRunner = {
  start: async (id) => {
    started.push(id);
  },
};
let h: ReturnType<typeof harness>;
let withReserve: { id: string; slug: string };
let noPackage: { id: string; slug: string };
let ayse = "";
let ayseId = "";
let mehmet = "";
/** A Brain whose Ask reserve is 1 USD, and its customer: the reserve tests hold little money, so other tests on the
 * shared database never see a full house. */
let small: { id: string; slug: string };
let zeynep = "";

async function brain(name: string) {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name, kind: "company", state: "customer" },
  });
  expect(reply.status).toBe(201);
  const made = newBrainReply.parse(reply.json).brain;
  return { id: made.id, slug: made.slug };
}

const lastTo = (to: string) => mail.sent.filter((m) => m.to === to).at(-1);
const tokenIn = (text: string) => /\/c\/davet\/([A-Za-z0-9_-]{43})/.exec(text)?.[1] ?? "";
const codeIn = (text: string) => /Giriş kodunuz: (\d{6})/.exec(text)?.[1] ?? "";

/** Invitation, code, sign-in: answers the customer's cookie and person. */
async function walkIn(slug: string, email: string, role: "owner" | "member" = "owner") {
  const invited = await h.call(`/api/brains/${slug}/invitations`, {
    method: "POST",
    body: { email, role },
  });
  expect(invited.status, invited.text).toBe(201);
  const token = tokenIn(lastTo(email)?.text ?? "");
  const code = await h.call("/api/c/code", {
    method: "POST",
    body: { email, invitation: token },
  });
  expect(code.status).toBe(200);
  const signed = await h.call("/api/c/sign-in", {
    method: "POST",
    body: { email, code: codeIn(lastTo(email)?.text ?? "") },
  });
  expect(signed.status, signed.text).toBe(200);
  customerSignInReply.parse(signed.json);
  const cookie = cookieFrom(signed.setCookie) as string;
  const people = await asOwner<{ id: string }>("select id::text from person where email = $1", [
    email,
  ]);
  return { cookie, id: people[0]?.id ?? "" };
}

const asCustomer = (
  cookie: string,
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown } = {},
) => h.call(`/api/c${path}`, { ...options, cookie });

const ask = (cookie: string, slug: string, question = "Örnek sözleşme ne zaman bitiyor?") =>
  asCustomer(cookie, `/brains/${slug}/ask`, { method: "POST", body: { question } });

/** A record of the Brain, of one origin, with one passage; answers both ids. */
async function source(brainId: string, origin: string, title: string, fetchedAt: string) {
  const rec = await asOwner<{ id: string }>(
    // A file of theirs has passed the sorter (0002: an unsorted upload is personal).
    `insert into record (brain_id, kind, origin, title, state, sensitivity, fetched_at, sorted_by)
     values ($1, 'note', $2, $3, 'parsed', 1, $4, case when $2 = 'upload' then 'rule' end)
     returning id::text`,
    [brainId, origin, title, fetchedAt],
    true,
  );
  const recordId = rec[0]?.id ?? "";
  const pas = await asOwner<{ id: string }>(
    `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
     values ($1, $2, 1, 0, 20, $3, 1) returning id::text`,
    [recordId, brainId, `${title} metni.`],
    true,
  );
  return { recordId, passageId: pas[0]?.id ?? "" };
}

/** A thing of one area with `n` checked facts read from one source. */
async function thingWithFacts(
  brainId: string,
  name: string,
  section: string,
  n: number,
  src: { recordId: string; passageId: string },
) {
  const t = await asOwner<{ id: string }>(
    "insert into thing (brain_id, kind, name, section_code) values ($1, 'company', $2, $3) returning id::text",
    [brainId, name, section],
    true,
  );
  const thingId = t[0]?.id ?? "";
  for (let i = 0; i < n; i++) {
    await asOwner(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, passage_id, worker,
                          worker_version, quote, trust, state, check_verdict, checked_by_worker, checked_by_version,
                          checked_at)
       values ($1, 'fact', $2, $3, $4, $4, 'worker', $5, $6, 'ornek-reader', 1, $4, 'checked', 'live', 'holds',
               'ornek-checker', 1, now())`,
      [brainId, thingId, section, `${name} bilgisi ${i}`, src.recordId, src.passageId],
      true,
    );
  }
  return thingId;
}

beforeAll(async () => {
  h = harness(devSettings(founderEmail), { clock: new TestClock(Date.now()), mail, asks });
  await addPerson(h.data, { email: founderEmail, name: "Örnek Kurucu", role: "founder" });
  // The Answerer's card: POST ask reads its budget.
  expect(await workersSync({ ACCESS_DATABASE_URL: ACCESS_URL }, () => {})).toBe(0);
  withReserve = await brain(`Örnek Yapı ${unique("a")}`);
  noPackage = await brain(`Örnek Paketsiz ${unique("b")}`);
  const put = await h.call(`/api/brains/${withReserve.slug}/package`, {
    method: "PUT",
    body: { month_usd: 100, ask_reserve_usd: 50, storage_bytes: 1024 ** 3 },
  });
  expect(put.status, put.text).toBe(200);
  const a = await walkIn(withReserve.slug, `${unique("ornek-ayse")}@ornek.example`);
  ayse = a.cookie;
  ayseId = a.id;
  mehmet = (await walkIn(noPackage.slug, `${unique("ornek-mehmet")}@ornek.example`)).cookie;
  small = await brain(`Örnek Küçük ${unique("c")}`);
  const smallPut = await h.call(`/api/brains/${small.slug}/package`, {
    method: "PUT",
    body: { month_usd: 10, ask_reserve_usd: 1, storage_bytes: 1024 ** 3 },
  });
  expect(smallPut.status, smallPut.text).toBe(200);
  zeynep = (await walkIn(small.slug, `${unique("ornek-zeynep")}@ornek.example`)).cookie;
});

afterAll(async () => {
  await h.end();
});

describe("POST ask, as a customer", () => {
  it("queues their question, answered only from their areas: never H or F, every level", async () => {
    const reply = await ask(ayse, withReserve.slug);
    expect(reply.status, reply.text).toBe(202);
    const queued = askReply.parse(reply.json);
    expect(started).toContain(queued.task_id);
    const rows = await asOwner<{ level: number; sections: string[]; by: string; input: unknown }>(
      `select a.asked_as_level as level, a.asked_as_sections as sections, a.asked_by::text as by, t.input
         from answer a join task t on t.id = a.task_id where a.id = $1`,
      [queued.answer_id],
      true,
    );
    const row = rows[0];
    expect(row?.by).toBe(ayseId);
    expect(row?.level).toBe(4);
    expect(row?.sections.length).toBeGreaterThan(0);
    expect(row?.sections).not.toContain("H");
    expect(row?.sections).not.toContain("F");
    expect(row?.input).toMatchObject({ asked_as: { level: 4, sections: row?.sections } });
    // Ours still asks from the whole Brain.
    const ours = await h.call(`/api/brains/${withReserve.slug}/ask`, {
      method: "POST",
      body: { question: "Örnek soru, bizden" },
    });
    expect(ours.status).toBe(202);
    const oursRow = await asOwner<{ sections: string[] }>(
      "select asked_as_sections as sections from answer where id = $1",
      [askReply.parse(ours.json).answer_id],
      true,
    );
    expect(oursRow[0]?.sections).toEqual(expect.arrayContaining(["H", "F"]));
  });

  it("is refused in a Brain with no package: no reserve, no question, nothing queued", async () => {
    const before = await asOwner<{ n: number }>(
      "select count(*)::int as n from answer where brain_id = $1",
      [noPackage.id],
      true,
    );
    const reply = await ask(mehmet, noPackage.slug);
    expect(reply.status).toBe(429);
    expect(reply.json).toEqual({ error: "budget_reached" });
    const after = await asOwner<{ n: number }>(
      "select count(*)::int as n from answer where brain_id = $1",
      [noPackage.id],
      true,
    );
    expect(after[0]?.n).toBe(before[0]?.n);
  });

  it("stops at the Brain's Ask reserve for the month: what Ask holds counts", async () => {
    // The reserve is 1 USD; the card's budget is 0.5. One ask not started leaves 0.5.
    const queued = askReply.parse((await ask(zeynep, small.slug)).json);
    // A hold of 1 USD on it spends the reserve.
    await asOwner("update task set held_usd = 1 where id = $1", [queued.task_id]);
    try {
      const reply = await ask(zeynep, small.slug);
      expect(reply.status).toBe(429);
      expect(reply.json).toEqual({ error: "budget_reached" });
    } finally {
      await asOwner("update task set held_usd = 0 where id = $1", [queued.task_id]);
    }
    expect((await ask(zeynep, small.slug)).status).toBe(202);
  });

  it("counts the budget of asks not started yet, so asks sent at once cannot pass the reserve", async () => {
    // The two asks of the test before are still queued and hold nothing (the stub runner starts nothing): their
    // budgets, 2 x 0.5, are the whole reserve of 1 USD.
    const reply = await ask(zeynep, small.slug);
    expect(reply.status).toBe(429);
    expect(reply.json).toEqual({ error: "budget_reached" });
  });

  it("F5.10: asks sent at the same moment are weighed one after the other under the Brain's Ask lock", async () => {
    // A reserve of 1 USD and the card's budget of 0.5: room for two. Each ask passes the check on our side before any
    // is written, so only the second weighing, under the lock in the write's transaction, holds the reserve.
    const race = await brain(`Örnek Yarış ${unique("r")}`);
    const put = await h.call(`/api/brains/${race.slug}/package`, {
      method: "PUT",
      body: { month_usd: 10, ask_reserve_usd: 1, storage_bytes: 1024 ** 3 },
    });
    expect(put.status, put.text).toBe(200);
    const cookie = (await walkIn(race.slug, `${unique("ornek-yaris")}@ornek.example`)).cookie;
    const replies = await Promise.all(
      Array.from({ length: 6 }, (_, i) => ask(cookie, race.slug, `Örnek soru ${i}`)),
    );
    const statuses = replies.map((r) => r.status).sort();
    expect(statuses, replies.map((r) => r.text).join(" | ")).toEqual([
      202, 202, 429, 429, 429, 429,
    ]);
    for (const r of replies.filter((x) => x.status === 429)) {
      expect(r.json).toEqual({ error: "budget_reached" });
    }
    const written = await asOwner<{ n: number }>(
      "select count(*)::int as n from answer where brain_id = $1",
      [race.id],
      true,
    );
    expect(written[0]?.n).toBe(2);
  });

  it("is refused for another Brain, to one of us looking as them, and every other write stays ours", async () => {
    expect((await ask(ayse, noPackage.slug)).status).toBe(404);
    const onlar = await h.call(`/api/brains/${withReserve.slug}/ask`, {
      method: "POST",
      body: { question: "Örnek soru" },
      headers: { [VIEW_HEADER]: "owner" },
    });
    expect(onlar.status).toBe(403);
    const queued = askReply.parse((await ask(ayse, withReserve.slug)).json);
    const mark = await asCustomer(ayse, `/brains/${withReserve.slug}/marks`, {
      method: "POST",
      body: { kind: "keep", answer_id: queued.answer_id },
    });
    expect(mark.status).toBe(403);
    const pick = await asCustomer(
      ayse,
      `/brains/${withReserve.slug}/answers/${queued.answer_id}/pick`,
      { method: "POST", body: { n: 1 } },
    );
    expect(pick.status).toBe(403);
    expect((await asCustomer(ayse, `/brains/${withReserve.slug}/answers`)).status).toBe(403);
  });
});

describe("the reads of Sor, as a customer", () => {
  it("lists only their own conversations, and counts only theirs", async () => {
    const reply = await asCustomer(ayse, `/brains/${withReserve.slug}/conversations`);
    expect(reply.status, reply.text).toBe(200);
    const list = conversationsReply.parse(reply.json);
    expect(list.conversations.length).toBeGreaterThan(0);
    expect(list.conversations.every((c) => c.mine)).toBe(true);
    expect(list.total).toBe(list.conversations.length);
    // B-S4: one of us, a founder, lists only their own: none of the customer's, and does not count them.
    const ours = conversationsReply.parse(
      (await h.call(`/api/brains/${withReserve.slug}/conversations`)).json,
    );
    const theirs = new Set(list.conversations.map((c) => c.id));
    expect(ours.conversations.some((c) => theirs.has(c.id))).toBe(false);
    expect(ours.conversations.every((c) => c.mine)).toBe(true);
    expect(ours.total).toBe(ours.conversations.length);
  });

  it("gives three starters made from their own files and their areas, never from a source we made or from H", async () => {
    const own = await source(withReserve.id, "upload", "Örnek sözleşme", "2026-11-01T09:00:00Z");
    // Newer, but ours: a page our agents fetched.
    const crawl = await source(
      withReserve.id,
      "crawl",
      "Örnek web sayfası",
      "2026-12-01T09:00:00Z",
    );
    // H has the most checked facts; B fewer.
    await thingWithFacts(withReserve.id, "Örnek iç not konusu", "H", 5, own);
    const theirs = await thingWithFacts(withReserve.id, "Örnek proje", "B", 2, own);
    const reply = await asCustomer(ayse, `/brains/${withReserve.slug}/starters`);
    expect(reply.status, reply.text).toBe(200);
    const got = startersReply.parse(reply.json);
    expect(got.starters.length).toBeGreaterThan(0);
    expect(got.starters.length).toBeLessThanOrEqual(3);
    const text = JSON.stringify(got);
    expect(text).not.toContain("Örnek web sayfası");
    expect(text).not.toContain(crawl.recordId);
    expect(text).not.toContain("Örnek iç not konusu");
    // The record that feeds an H fact is hidden from them too, so their newest file of their own is none here; the
    // topic of their area is there.
    expect(got.starters.some((s) => s.ref.id === theirs)).toBe(true);
    // Ours sees the newest source, the page we fetched.
    const ours = startersReply.parse(
      (await h.call(`/api/brains/${withReserve.slug}/starters`)).json,
    );
    expect(JSON.stringify(ours)).toContain("Örnek web sayfası");
  });

  it("gives their answer with no money, no marks of ours and no source we made; and no other's answer", async () => {
    const queued = askReply.parse((await ask(ayse, withReserve.slug)).json);
    const own = await source(withReserve.id, "upload", "Örnek teklif", "2026-11-02T09:00:00Z");
    const crawl = await source(withReserve.id, "crawl", "Örnek haber", "2026-11-03T09:00:00Z");
    // An answer written as if it had read both (one before the fence): the face drops ours and its sentence.
    await asOwner(
      `update answer set found = true, known = $2::jsonb where id = $1`,
      [
        queued.answer_id,
        JSON.stringify([
          {
            n: 1,
            sentence: "Teklif onaylandı.",
            facts: [],
            passages: [{ id: own.passageId, quote: "Örnek teklif" }],
          },
          {
            n: 2,
            sentence: "Haberde şirket satıldı.",
            facts: [],
            passages: [{ id: crawl.passageId, quote: "Örnek haber" }],
          },
        ]),
      ],
      true,
    );
    await asOwner(
      `insert into run_step (task_id, brain_id, n, worker, kind, verb, target, state, model, cost_usd, error)
       values ($1, $2, 1, 'answerer', 'tool', 'asked', 'answer', 'failed', 'ornek-model', 0.01, 'Örnek iç hata')`,
      [queued.task_id, withReserve.id],
      true,
    );
    const reply = await asCustomer(ayse, `/brains/${withReserve.slug}/answers/${queued.answer_id}`);
    expect(reply.status, reply.text).toBe(200);
    const { answer } = answerReply.parse(reply.json);
    expect(answer.sources.map((s) => s.title)).toEqual(["Örnek teklif"]);
    expect(answer.sources[0]?.n).toBe(1);
    expect(answer.known.map((k) => k.sentence)).toEqual(["Teklif onaylandı."]);
    expect(answer.cost_usd).toBe(0);
    expect(answer.kept).toBeNull();
    expect(answer.flags).toEqual([]);
    expect(answer.from_kept).toBe(false);
    expect(reply.text).not.toContain("Örnek haber");
    expect(reply.text).not.toContain("satıldı");

    const steps = await asCustomer(
      ayse,
      `/brains/${withReserve.slug}/tasks/${queued.task_id}/steps`,
    );
    expect(steps.status, steps.text).toBe(200);
    const got = stepsReply.parse(steps.json);
    expect(got.steps.length).toBe(1);
    expect(got.steps[0]).toMatchObject({ model: null, cost_usd: null, error: null });
    expect(steps.text).not.toContain("ornek-model");

    // One of ours: not theirs to read.
    const ours = askReply.parse(
      (
        await h.call(`/api/brains/${withReserve.slug}/ask`, {
          method: "POST",
          body: { question: "Örnek soru, bizden" },
        })
      ).json,
    );
    // B-S4: not theirs, so not there (404, not 403).
    const theirs = await asCustomer(ayse, `/brains/${withReserve.slug}/answers/${ours.answer_id}`);
    expect(theirs.status).toBe(404);
    // Nor is their answer ours to read: a founder gets 404 for it too.
    expect(
      (await h.call(`/api/brains/${withReserve.slug}/answers/${queued.answer_id}`)).status,
    ).toBe(404);
    // Nor the steps of our question's task.
    const oursSteps = await asCustomer(
      ayse,
      `/brains/${withReserve.slug}/tasks/${ours.task_id}/steps`,
    );
    expect(oursSteps.status).toBe(404);
  });

  it("gives the lines of their conversation without our keep or flag marks", async () => {
    const queued = askReply.parse((await ask(ayse, withReserve.slug)).json);
    // A keep and a flag stand on it (as one of ours would set them; who set them does not matter here).
    await asOwner(
      `insert into mark (brain_id, kind, answer_id, reason, by_person) values
         ($1, 'keep', $2, null, $3), ($1, 'flag', $2, 'wrong', $3)`,
      [withReserve.id, queued.answer_id, ayseId],
      true,
    );
    // B-S4: a founder does not read a customer's conversation (404). The marks stand in the database.
    const ours = await h.call(
      `/api/brains/${withReserve.slug}/conversations/${queued.conversation_id}/turns`,
    );
    expect(ours.status).toBe(404);
    const marks = await asOwner<{ n: number }>(
      "select count(*)::int as n from mark where answer_id = $1",
      [queued.answer_id],
      true,
    );
    expect(marks[0]?.n).toBe(2);
    const reply = await asCustomer(
      ayse,
      `/brains/${withReserve.slug}/conversations/${queued.conversation_id}/turns`,
    );
    expect(reply.status, reply.text).toBe(200);
    const got = turnsReply.parse(reply.json);
    expect(got.turns.length).toBe(1);
    expect(got.turns[0]).toMatchObject({ kept: false, flagged: false, changed: false });
  });
});
