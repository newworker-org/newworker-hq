// Plan 6, S3.1 "Önizle": a draft of new section definitions, its price, and its preview (routes/resections.ts,
// data/resection.ts, work/resection.ts; migration 0074). Against a real database, as hq_access. The model is a stub
// that answers from the facts' words: no paid call. Örnek data only.
//
// Done when: the set of moves exists with the right moves, and the live Brain is unchanged (every fact's section,
// sections_version, brain_section rows identical before and after).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { newBrainReply, resectionReply, resectionsReply } from "@hq/contracts";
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
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email), { clock: new TestClock(Date.now()) });
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
  // The seed loads no worker card: the one the loop would sync from workers/resection.yaml.
  await asOwner(
    `insert into worker_card (worker, n, card, status)
     select 'resection', 1, $1::jsonb, 'current'
      where not exists (select from worker_card where worker = 'resection' and status = 'current')`,
    [JSON.stringify(CARD)],
  );
});
afterAll(() => h.end());

const owner = <R extends Record<string, unknown>>(sql: string, values: unknown[] = []) =>
  asOwner<R>(sql, values, true);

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

/**
 * The stub model: for each fact line "F<n> [<code>] <words>" of the request, N when its words say "kira", else the
 * section it is in. Counts its calls and keeps the requests, so a test can see what was sent.
 */
function stubTools(seen: string[]): Tools {
  const ask = async (input: Parameters<Tools["ask"]>[0]): Promise<Answer> => {
    const text = String(input.messages.at(-1)?.content ?? "");
    seen.push(text);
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
        content: [{ type: "text", text: JSON.stringify(places) }],
        stop_reason: "end_turn",
        usage: { input_tokens: 10, output_tokens: 10 },
      },
    } as unknown as Answer;
  };
  return {
    ask,
    step: async () => ({ n: 0, seq: 0, brain_id: null }),
  } as unknown as Tools;
}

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
    const fromD = [];
    for (let i = 0; i < 3; i++) fromD.push(await fact(b.id, "D", `Örnek kira sözleşmesi ${i}`));
    const fromB = await fact(b.id, "B", "Örnek ofis kira bedeli");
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
    const narrowed = await h.call(`/api/brains/${b.slug}/resections/${draft.id}?section=B`);
    const onlyB = resectionReply.parse(narrowed.json).resection.examples;
    expect(onlyB.map((e) => e.claim_id)).toEqual([fromB]);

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
    const set = await h.call(`/api/brains/${b.slug}/sections/N`, {
      method: "PATCH",
      body: { definition: DRAFT },
    });
    expect(set.status).toBe(200);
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
});
