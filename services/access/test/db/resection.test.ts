// Plan 6, S3.1 "Önizle": a draft of new section definitions, its price, and its preview (routes/resections.ts,
// data/resection.ts, work/resection.ts; migration 0073). Against a real database, as hq_access. The model is a stub
// that answers from the facts' words: no paid call. Örnek data only.
//
// Done when: the set of moves exists with the right moves, and the live Brain is unchanged (every fact's section,
// sections_version, brain_section rows identical before and after).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  apiError,
  newBrainReply,
  resectionOverCapReply,
  resectionReply,
  resectionsReply,
} from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Answer } from "../../src/model/index.js";
import { readLoopCard } from "../../src/work/card.js";
import { resectionHandler } from "../../src/work/resection.js";
import type { LoopTask, Tools } from "../../src/work/run.js";
import { devSettings, TestClock } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const CARD = load(readFileSync(join(ROOT, "workers", "resection.yaml"), "utf8"), {
  schema: CORE_SCHEMA,
}) as Record<string, unknown>;
const DRAFT = "Örnek: kira, tesis ve ofis giderleri";

const email = `${unique("founder")}@example.com`;
const engineerEmail = `${unique("engineer")}@example.com`;
const customerEmail = `${unique("customer")}@example.com`;
let h: ReturnType<typeof harness>;
let eng: ReturnType<typeof harness>;
let customer: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email), { clock: new TestClock(Date.now()) });
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
  eng = harness(devSettings(engineerEmail));
  await addPerson(eng.data, { email: engineerEmail, name: "Örnek Mühendis", role: "engineer" });
  customer = harness(devSettings(customerEmail));
  await customer.data.addPerson({ email: customerEmail, name: "Örnek Müşteri", role: "customer" });
  // The seed loads no worker card: the one the loop would sync from workers/resection.yaml.
  await asOwner(
    `insert into worker_card (worker, n, card, status)
     select 'resection', 1, $1::jsonb, 'current'
      where not exists (select from worker_card where worker = 'resection' and status = 'current')`,
    [JSON.stringify(CARD)],
  );
});
afterAll(async () => {
  await Promise.all([h.end(), eng.end(), customer.end()]);
});

const owner = <R extends Record<string, unknown>>(sql: string, values: unknown[] = []) =>
  asOwner<R>(sql, values, true);

/** A definition written by hand (the PATCH route refuses one since S3.3): the row and one more sections_version. */
async function setByHand(brainId: string, code: string, definition: string) {
  await owner(
    `insert into brain_section (brain_id, code, definition) values ($1, $2, $3)
     on conflict (brain_id, code) do update set definition = excluded.definition`,
    [brainId, code, definition],
  );
  await owner("update brain set sections_version = sections_version + 1 where id = $1", [brainId]);
}

async function made() {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Alan ${unique("x")}`, kind: "company" },
  });
  expect(reply.status).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

async function fact(brainId: string, section: string, body: string, state = "live") {
  const rows = await owner<{ id: string }>(
    `insert into claim (brain_id, kind, section_code, short, body, origin, state, seen_by)
     values ($1, 'fact', $2, 'Örnek kısa', $3, 'hand', $4, 'us') returning id::text`,
    [brainId, section, body, state],
  );
  return rows[0]?.id as string;
}

/** Rests a fact on a record: with a file's upload and a page, or (no file) on the record's title alone. */
async function sourced(
  brainId: string,
  claimId: string,
  title: string,
  file: string | null,
  page: number | null,
) {
  // At the fact's own level, so the run still reads every fact in one call.
  const [row] = await owner<{ level: number }>(
    "select sensitivity as level from claim where id = $1",
    [claimId],
  );
  const level = row?.level ?? 1;
  const record = (
    await owner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, state, sensitivity)
       values ($1, 'note', 'typed', $2, 'parsed', $3) returning id::text`,
      [brainId, title, level],
    )
  )[0]?.id as string;
  const passage = (
    await owner<{ id: string }>(
      `insert into passage (record_id, brain_id, body, sensitivity, page)
       values ($1, $2, 'Örnek metin.', $4, $3) returning id::text`,
      [record, brainId, page, level],
    )
  )[0]?.id as string;
  if (file) {
    const batch = (
      await owner<{ id: string }>(
        "insert into batch (id, brain_id) values (gen_random_uuid(), $1) returning id::text",
        [brainId],
      )
    )[0]?.id as string;
    await owner(
      `insert into upload (brain_id, batch_id, name, bytes, how, state, record_id, ended_at)
       values ($1, $2, $3, 10, 'one_call', 'kept', $4, now())`,
      [brainId, batch, file, record],
    );
  }
  await owner("update claim set record_id = $2, passage_id = $3 where id = $1", [
    claimId,
    record,
    passage,
  ]);
}

/** Everything live that a preview must not touch, as one comparable value. */
async function liveOf(brainId: string) {
  return {
    facts: await owner(
      `select id::text, section_code, state, trust, seen_by, sensitivity from claim where brain_id = $1 order by id`,
      [brainId],
    ),
    version: await owner("select sections_version from brain where id = $1", [brainId]),
    sections: await owner(
      `select code, name, color, definition, updated_at::text from brain_section where brain_id = $1 order by code`,
      [brainId],
    ),
  };
}

type Reply = "ok" | "malformed" | "held" | "refused" | "down";

/**
 * The stub model: for each fact line "F<n> [<code>] <words>" of the request, N when its words say "kira", else the
 * section it is in. `reply(call, level)` can make a call answer otherwise: words not in the form, held back (level 3),
 * refused for good, or down for now. Keeps the requests, so a test sees what was sent and how many calls.
 */
function stubTools(
  seen: string[],
  reply: (call: number, level: number) => Reply = () => "ok",
): Tools {
  const step = { n: 0, seq: 0, brain_id: null };
  const ask = async (input: Parameters<Tools["ask"]>[0]): Promise<Answer> => {
    const text = String(input.messages.at(-1)?.content ?? "");
    seen.push(text);
    const how = reply(seen.length, input.level ?? 4);
    if (how === "held")
      return { ok: false, why: "held_back", level3: true, reason: "held", step } as Answer;
    if (how === "refused")
      return { ok: false, why: "no_route", reason: "no route", step } as unknown as Answer;
    if (how === "down") return { ok: false, why: "not_counted", reason: "down", step } as Answer;
    const places: Record<string, string> = {};
    for (const line of text.split("\n")) {
      const m = /^F(\d+) \[([A-Z])\] (.*)$/.exec(line);
      if (m) places[`F${m[1]}`] = (m[3] as string).includes("kira") ? "N" : (m[2] as string);
    }
    return {
      ok: true,
      costUsd: "0",
      step: { n: seen.length, seq: seen.length, brain_id: null },
      message: {
        id: "stub",
        model: "stub",
        role: "assistant",
        content: [
          { type: "text", text: how === "malformed" ? "Örnek: not JSON" : JSON.stringify(places) },
        ],
        stop_reason: "end_turn",
        usage: { input_tokens: 10, output_tokens: 10 },
      },
    } as unknown as Answer;
  };
  return { ask, step: async () => step } as unknown as Tools;
}

/** A draft of N for this Brain, its Önizle, and the task held back from any other test's loop. */
async function previewed(slug: string, brainId: string) {
  const drafted = await h.call(`/api/brains/${slug}/resections`, {
    method: "POST",
    body: { definitions: { N: DRAFT } },
  });
  expect(drafted.status, JSON.stringify(drafted.json)).toBe(201);
  const draft = resectionReply.parse(drafted.json).resection;
  const started = await h.call(`/api/brains/${slug}/resections/${draft.id}/preview`, {
    method: "POST",
  });
  expect(started.status, JSON.stringify(started.json)).toBe(202);
  const [task] = await owner<{ id: string }>(
    `update task set wake_at = now() + interval '1 day'
      where id = (select task_id from resection where id = $1) returning id::text`,
    [draft.id],
  );
  const loopTask: LoopTask = {
    id: task?.id as string,
    brainId,
    worker: "resection",
    kind: "manual",
    input: { resection_id: draft.id },
    dryRun: false,
    attempts: 1,
    parentId: null,
  };
  const run = (tools: Tools) =>
    resectionHandler(h.data)(loopTask, readLoopCard("resection", CARD), tools);
  return { draft, run };
}

const stateOf = async (id: string) =>
  (await owner<{ state: string }>("select state from resection where id = $1", [id]))[0]?.state;

describe("a re-sort's preview (S3.1)", () => {
  it("prices a draft, writes the right set of moves on Önizle, and leaves the live Brain as it was", async () => {
    const b = await made();
    // A section's own name, so brain_section has a row to keep.
    const named = await h.call(`/api/brains/${b.slug}/sections/B`, {
      method: "PATCH",
      body: { name: "Örnek İş" },
    });
    expect(named.status).toBe(200);
    const stay = [];
    for (let i = 0; i < 8; i++) stay.push(await fact(b.id, "B", `Örnek satış ${i}`));
    const fromD: string[] = [];
    for (let i = 0; i < 3; i++) fromD.push(await fact(b.id, "D", `Örnek kira sözleşmesi ${i}`));
    const fromB = await fact(b.id, "B", "Örnek ofis kira bedeli");
    // Sources: a file's name and page; a record with no file (its title, no page); a fact typed by hand (none).
    await sourced(b.id, fromD[0] as string, "Örnek kayıt başlığı", "Örnek sözleşme 1.pdf", 2);
    await sourced(b.id, fromD[1] as string, "Örnek not 1", null, null);
    const already = await fact(b.id, "N", "Örnek kira zaten burada");
    // Not live: never read, never moved.
    const proposed = await fact(b.id, "B", "Örnek kira önerisi", "proposed");
    const live = await liveOf(b.id);

    // 1. The draft, priced. A letter the kind does not have is refused.
    const bad = await h.call(`/api/brains/${b.slug}/resections`, {
      method: "POST",
      body: { definitions: { Z: DRAFT } },
    });
    expect(bad.status).toBe(400);
    const drafted = await h.call(`/api/brains/${b.slug}/resections`, {
      method: "POST",
      body: { definitions: { N: DRAFT } },
    });
    expect(drafted.status, JSON.stringify(drafted.json)).toBe(201);
    const draft = resectionReply.parse(drafted.json).resection;
    expect(draft).toMatchObject({
      state: "draft",
      definitions: { N: DRAFT },
      facts: 13,
      stale: false,
      moves: null,
      counts: null,
      examples: [],
      cost_usd: null,
    });
    expect(draft.est_usd).toBeGreaterThan(0);
    expect(await liveOf(b.id)).toEqual(live);

    // 2. Önizle: one task, the draft running. The loop of another test must not take it: it waits until we run it.
    const started = await h.call(`/api/brains/${b.slug}/resections/${draft.id}/preview`, {
      method: "POST",
    });
    expect(started.status, JSON.stringify(started.json)).toBe(202);
    expect(resectionReply.parse(started.json).resection.state).toBe("running");
    const [task] = await owner<{ id: string; worker: string; budget_usd: string; input: unknown }>(
      `update task set wake_at = now() + interval '1 day'
        where id = (select task_id from resection where id = $1)
       returning id::text, worker, budget_usd::text, input`,
      [draft.id],
    );
    expect(task).toMatchObject({ worker: "resection", input: { resection_id: draft.id } });
    expect(Number(task?.budget_usd)).toBeGreaterThan(0);
    const again = await h.call(`/api/brains/${b.slug}/resections/${draft.id}/preview`, {
      method: "POST",
    });
    expect(again.status).toBe(409);

    // 3. The run, with the stub model.
    const requests: string[] = [];
    const loopTask: LoopTask = {
      id: task?.id as string,
      brainId: b.id,
      worker: "resection",
      kind: "manual",
      input: { resection_id: draft.id },
      dryRun: false,
      attempts: 1,
      parentId: null,
    };
    const result = await resectionHandler(h.data)(
      loopTask,
      readLoopCard("resection", CARD),
      stubTools(requests),
    );
    expect(result.failed).toBeUndefined();
    expect(result.handover).toContain("4 would move");
    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain(DRAFT);
    expect(requests[0]).not.toContain("Örnek kira önerisi");

    // 4. The set: exactly the four live "kira" facts outside N, each from where it is to N.
    const moves = await owner<{ claim_id: string; from_code: string; to_code: string }>(
      `select claim_id::text, from_code, to_code from resection_move where resection_id = $1 order by claim_id`,
      [draft.id],
    );
    expect(moves).toEqual(
      [...fromD.map((id) => ({ id, from: "D" })), { id: fromB, from: "B" }]
        .map((m) => ({ claim_id: m.id, from_code: m.from, to_code: "N" }))
        .sort((x, y) => x.claim_id.localeCompare(y.claim_id)),
    );
    expect(moves.map((m) => m.claim_id)).not.toContain(already);
    expect(moves.map((m) => m.claim_id)).not.toContain(proposed);
    for (const id of stay) expect(moves.map((m) => m.claim_id)).not.toContain(id);

    // 5. Nothing live moved.
    expect(await liveOf(b.id)).toEqual(live);

    // 6. The read the screen (S3.3) makes: counts before and after, the examples, the price.
    const read = await h.call(`/api/brains/${b.slug}/resections/${draft.id}`);
    expect(read.status).toBe(200);
    const view = resectionReply.parse(read.json).resection;
    expect(view).toMatchObject({ state: "ready", moves: 4, seen: 13, skipped: 0, stale: false });
    const count = (code: string) => view.counts?.find((c) => c.code === code);
    expect(count("B")).toMatchObject({ name: "Örnek İş", before: 9, after: 8, out: 1, in: 0 });
    expect(count("D")).toMatchObject({ before: 3, after: 0, out: 3, in: 0 });
    expect(count("N")).toMatchObject({ before: 1, after: 5, out: 0, in: 4 });
    expect(view.counts?.reduce((n, c) => n + c.before, 0)).toBe(13);
    expect(view.counts?.reduce((n, c) => n + c.after, 0)).toBe(13);
    expect(view.examples).toHaveLength(4);
    expect(view.examples.every((e) => e.to === "N")).toBe(true);
    // Per section, its moves out and its moves in, and what S3.3 warns about: ours only, the lowest level.
    expect(count("B")?.examples_out.map((e) => e.claim_id)).toEqual([fromB]);
    expect(count("B")?.examples_in).toEqual([]);
    expect(
      count("D")
        ?.examples_out.map((e) => e.claim_id)
        .sort(),
    ).toEqual([...fromD].sort());
    expect(count("N")?.examples_in).toHaveLength(4);
    // Each example's source, for "Kaynak: Örnek sözleşme 1.pdf · 2. sayfa", in both lists and the first ten.
    const sourceOf = (id: string) => count("N")?.examples_in.find((e) => e.claim_id === id)?.source;
    expect(sourceOf(fromD[0] as string)).toEqual({ name: "Örnek sözleşme 1.pdf", page: 2 });
    expect(sourceOf(fromD[1] as string)).toEqual({ name: "Örnek not 1", page: null });
    expect(sourceOf(fromD[2] as string)).toBeNull();
    expect(sourceOf(fromB)).toBeNull();
    expect(count("D")?.examples_out.find((e) => e.claim_id === fromD[0])?.source).toEqual({
      name: "Örnek sözleşme 1.pdf",
      page: 2,
    });
    expect(view.examples.find((e) => e.claim_id === fromD[0])?.source).toEqual({
      name: "Örnek sözleşme 1.pdf",
      page: 2,
    });
    expect(count("P")).toMatchObject({ floor: 3, us_only: false });
    expect(count("H")).toMatchObject({ us_only: true });

    const list = await h.call(`/api/brains/${b.slug}/resections`);
    const lines = resectionsReply.parse(list.json).resections;
    expect(lines.find((l) => l.id === draft.id)).toMatchObject({ codes: ["N"], moves: 4 });

    // 7. A run taken again finds the draft no longer running and writes nothing more.
    const twice = await resectionHandler(h.data)(
      loopTask,
      readLoopCard("resection", CARD),
      stubTools([]),
    );
    expect(twice.handover).toContain("not waiting");
    const [n] = await owner<{ n: number }>(
      "select count(*)::int as n from resection_move where resection_id = $1",
      [draft.id],
    );
    expect(n?.n).toBe(4);
    expect(await liveOf(b.id)).toEqual(live);
  });

  it("refuses a draft equal to the definitions in use, a preview of a stale draft, and an unknown draft", async () => {
    const b = await made();
    await fact(b.id, "B", "Örnek satış");
    const first = await h.call(`/api/brains/${b.slug}/resections`, {
      method: "POST",
      body: { definitions: { N: DRAFT } },
    });
    expect(first.status).toBe(201);
    const draft = resectionReply.parse(first.json).resection;
    // The definition goes live by hand: the draft is stale, and the same words again are no draft.
    await setByHand(b.id, "N", DRAFT);
    const same = await h.call(`/api/brains/${b.slug}/resections`, {
      method: "POST",
      body: { definitions: { N: DRAFT } },
    });
    expect(same.status).toBe(409);
    expect(same.json).toEqual({ error: "no_change" });
    const read = resectionReply.parse(
      (await h.call(`/api/brains/${b.slug}/resections/${draft.id}`)).json,
    ).resection;
    expect(read.stale).toBe(true);
    const stale = await h.call(`/api/brains/${b.slug}/resections/${draft.id}/preview`, {
      method: "POST",
    });
    expect(stale.status).toBe(409);
    expect(stale.json).toEqual({ error: "stale" });
    const none = await h.call(
      `/api/brains/${b.slug}/resections/00000000-0000-0000-0000-000000000000`,
    );
    expect(none.status).toBe(404);
  });
  it("refuses an engineer, a customer's person and Onlar on every route, and writes nothing", async () => {
    const b = await made();
    await fact(b.id, "B", "Örnek satış");
    const { draft } = await previewed(b.slug, b.id);
    const routes = [
      ["GET", `/api/brains/${b.slug}/resections`],
      ["POST", `/api/brains/${b.slug}/resections`],
      ["GET", `/api/brains/${b.slug}/resections/${draft.id}`],
      ["POST", `/api/brains/${b.slug}/resections/${draft.id}/preview`],
    ] as const;
    for (const [method, path] of routes) {
      const body = method === "POST" ? { definitions: { N: DRAFT } } : undefined;
      const byEngineer = await eng.call(path, { method, body });
      expect(byEngineer.status, path).toBe(403);
      expect(apiError.parse(byEngineer.json).error).toBe("not_allowed");
      const byCustomer = await customer.call(path, { method, body });
      expect(byCustomer.status, path).toBe(403);
      for (const view of ["owner", "member"]) {
        const asThem = await h.call(path, { method, body, headers: { "x-hq-view": view } });
        expect(asThem.status, `${view} ${path}`).toBe(403);
      }
    }
    const [n] = await owner<{ n: number }>(
      "select count(*)::int as n from resection where brain_id = $1",
      [b.id],
    );
    expect(n?.n).toBe(1);
  });

  it("refuses a second Önizle on the same Brain while one runs", async () => {
    const b = await made();
    await fact(b.id, "B", "Örnek satış");
    await previewed(b.slug, b.id);
    const second = await h.call(`/api/brains/${b.slug}/resections`, {
      method: "POST",
      body: { definitions: { D: DRAFT } },
    });
    expect(second.status).toBe(201);
    const id = resectionReply.parse(second.json).resection.id;
    const busy = await h.call(`/api/brains/${b.slug}/resections/${id}/preview`, { method: "POST" });
    expect(busy.status).toBe(409);
    expect(busy.json).toEqual({ error: "busy" });
    expect(await stateOf(id)).toBe("draft");
  });

  it("prices again at Önizle from today's live facts", async () => {
    const b = await made();
    await fact(b.id, "B", "Örnek satış");
    const drafted = await h.call(`/api/brains/${b.slug}/resections`, {
      method: "POST",
      body: { definitions: { N: DRAFT } },
    });
    const draft = resectionReply.parse(drafted.json).resection;
    for (let i = 0; i < 20; i++) await fact(b.id, "B", `Örnek yeni satış ${i}`);
    const started = await h.call(`/api/brains/${b.slug}/resections/${draft.id}/preview`, {
      method: "POST",
    });
    expect(started.status).toBe(202);
    const now = resectionReply.parse(started.json).resection;
    expect(now.facts).toBe(21);
    expect(now.est_usd).toBeGreaterThan(draft.est_usd);
    await owner(
      "update task set wake_at = now() + interval '1 day' where id = (select task_id from resection where id = $1)",
      [draft.id],
    );
  });

  it("over 150 facts: one call a 150 of one level; a retry after a mid-run failure sends only the calls not made", async () => {
    const b = await made();
    // 160 facts in one statement, every 40th about rent, in the order they were made.
    const rows = await owner<{ id: string; rent: boolean }>(
      `insert into claim (brain_id, kind, section_code, short, body, origin, state, seen_by, created_at)
       select $1, 'fact', 'B', 'Örnek kısa',
              case when i % 40 = 0 then 'Örnek kira ' || i else 'Örnek satış ' || i end,
              'hand', 'live', 'us', now() + i * interval '1 millisecond'
         from generate_series(0, 159) as i
       returning id::text, body like 'Örnek kira%' as rent`,
      [b.id],
    );
    const kira = rows.filter((r) => r.rent).map((r) => r.id);
    expect(rows).toHaveLength(160);
    const { draft, run } = await previewed(b.slug, b.id);
    const first: string[] = [];
    const down = await run(stubTools(first, (call) => (call === 2 ? "down" : "ok")));
    expect(down.later?.wait).toBe("model_down");
    expect(first).toHaveLength(2);
    expect(first[0]?.match(/^F\d+ /gm)).toHaveLength(150);
    expect(await stateOf(draft.id)).toBe("running");
    const [kept] = await owner<{ n: number }>(
      "select count(*)::int as n from jsonb_object_keys((select answers from resection where id = $1))",
      [draft.id],
    );
    expect(kept?.n).toBe(150);
    const second: string[] = [];
    const done = await run(stubTools(second));
    expect(done.failed).toBeUndefined();
    expect(second).toHaveLength(1);
    expect(second[0]?.match(/^F\d+ /gm)).toHaveLength(10);
    const view = resectionReply.parse(
      (await h.call(`/api/brains/${b.slug}/resections/${draft.id}`)).json,
    ).resection;
    expect(view).toMatchObject({ state: "ready", seen: 160, skipped: 0, moves: kira.length });
  }, 30_000);

  it("a held-back level 3 call skips only its facts; level 2 facts are still read", async () => {
    const b = await made();
    // P's lowest level is 3: these facts are level 3. B's are level 2 (a person's note with no file).
    const people = [];
    for (let i = 0; i < 2; i++) people.push(await fact(b.id, "P", `Örnek kira imzacısı ${i}`));
    const business = await fact(b.id, "B", "Örnek kira bedeli");
    const { draft, run } = await previewed(b.slug, b.id);
    const asked: string[] = [];
    const levels: number[] = [];
    const result = await run(
      stubTools(asked, (_call, level) => {
        levels.push(level);
        return level >= 3 ? "held" : "ok";
      }),
    );
    expect(result.failed).toBeUndefined();
    expect(levels.sort()).toEqual([2, 3]);
    const moves = await owner<{ claim_id: string }>(
      "select claim_id::text from resection_move where resection_id = $1",
      [draft.id],
    );
    expect(moves.map((m) => m.claim_id)).toEqual([business]);
    const view = resectionReply.parse(
      (await h.call(`/api/brains/${b.slug}/resections/${draft.id}`)).json,
    ).resection;
    expect(view).toMatchObject({ state: "ready", seen: 1, skipped: 2, moves: 1 });
  });

  it("answers not in the form are asked once more, then those facts are not read; none read is a failed draft", async () => {
    const b = await made();
    await fact(b.id, "B", "Örnek kira bedeli");
    const { draft, run } = await previewed(b.slug, b.id);
    const asked: string[] = [];
    const result = await run(stubTools(asked, () => "malformed"));
    expect(asked).toHaveLength(2);
    expect(result.failed?.reason).toBe("bad_reply");
    expect(await stateOf(draft.id)).toBe("failed");
    const half = await made();
    await fact(half.id, "B", "Örnek kira bedeli");
    const p = await previewed(half.slug, half.id);
    const second = await p.run(stubTools([], (call) => (call === 1 ? "malformed" : "ok")));
    expect(second.failed).toBeUndefined();
    expect(await stateOf(p.draft.id)).toBe("ready");
  });

  it("a call refused for good ends the draft failed, with no set", async () => {
    const b = await made();
    await fact(b.id, "B", "Örnek kira bedeli");
    const { draft, run } = await previewed(b.slug, b.id);
    const result = await run(stubTools([], () => "refused"));
    expect(result.failed).toBeDefined();
    expect(await stateOf(draft.id)).toBe("failed");
    const [n] = await owner<{ n: number }>(
      "select count(*)::int as n from resection_move where resection_id = $1",
      [draft.id],
    );
    expect(n?.n).toBe(0);
  });

  it("refuses Önizle when the new price is over the card's cap, and keeps the new price on the draft", async () => {
    const b = await made();
    await fact(b.id, "B", "Örnek satış");
    const drafted = await h.call(`/api/brains/${b.slug}/resections`, {
      method: "POST",
      body: { definitions: { N: DRAFT } },
    });
    const draft = resectionReply.parse(drafted.json).resection;
    for (let i = 0; i < 20; i++) await fact(b.id, "B", `Örnek yeni satış ${i}`);
    // The card's cap at $0.0001 for this test only (the tests of this file run one after the other).
    const cap = (usd: string) =>
      owner(
        `update worker_card set card = jsonb_set(card, '{budget,usd}', to_jsonb($1::numeric))
          where worker = 'resection' and status = 'current'`,
        [usd],
      );
    const [was] = await owner<{ usd: string }>(
      "select card->'budget'->>'usd' as usd from worker_card where worker = 'resection' and status = 'current'",
    );
    await cap("0.0001");
    try {
      const refused = await h.call(`/api/brains/${b.slug}/resections/${draft.id}/preview`, {
        method: "POST",
      });
      expect(refused.status).toBe(409);
      const over = resectionOverCapReply.parse(refused.json);
      expect(over).toMatchObject({ error: "over_cap", cap_usd: 0.0001 });
      const shown = over.resection;
      expect(shown).toMatchObject({ state: "draft", facts: 21 });
      expect(shown.est_usd).toBeGreaterThan(0.0001);
      expect(shown.est_usd).toBeGreaterThan(draft.est_usd);
      const [kept] = await owner<{ facts: number; est_usd: string; task_id: string | null }>(
        "select facts, est_usd::text, task_id::text from resection where id = $1",
        [draft.id],
      );
      expect(kept).toMatchObject({ facts: 21, task_id: null });
      expect(Number(kept?.est_usd)).toBe(shown.est_usd);
    } finally {
      await cap(was?.usd ?? "2");
    }
  });
});
