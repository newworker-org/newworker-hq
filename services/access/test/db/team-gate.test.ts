// A3.2: a team's gate takes four answers, each tested through the real loop, the decide call and the database: Onayla
// goes on; Düzelt goes on with the edited draft, which reaches the next step as a note; Geri gönder starts the step it
// names again with the person's note on top of its input; Reddet ends the job there and writes a case of the team that
// its test run reads. The card shows the step's draft in a fixed form. Made-up workers that call no model; Örnek data.

import { gateView, queueLine } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { teamsFromText } from "../../src/teams.js";
import { type Handler, type HandlerResult, type LoopDeps, tick } from "../../src/work/run.js";
import { devSettings, TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let me = "";
const pool = nodePool(ACCESS_URL, () => {});
const data: Data = createData(pool);
const clock = new TestClock();

beforeAll(async () => {
  h = harness(devSettings(email));
  me = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
});
afterAll(async () => {
  await h.end();
  await pool.end();
});

async function newBrain() {
  const r = await asOwner<{ id: string; slug: string }>(
    "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text, slug",
    [unique("ornek-gate")],
  );
  return r[0] as { id: string; slug: string };
}

async function newWorker() {
  const name = unique("ornek-gate");
  await asOwner(
    "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
    [
      name,
      JSON.stringify({
        worker: name,
        budget: { usd: 0, tool_calls: 0, seconds: 60 },
        writes: [],
        starts_on: ["hand"],
        keep_messages: false,
      }),
    ],
  );
  return name;
}

const DRAFT = {
  before: "Örnek: toplantı notu, ham.",
  after: "Örnek: üç bilgi önerisi.",
  sources: ["Örnek toplantı notu"],
  score: 0.8,
  unsure: ["Örnek: tarih yazılmamış."],
};

/**
 * Two steps, a gate on the second: draft, then grade (gated), then the job ends. With `next`, a third step (after)
 * follows the gate, so an edit has a step to read it.
 */
async function setUp(o: { next?: boolean } = {}) {
  const b = await newBrain();
  const [draft, grade, after] = [await newWorker(), await newWorker(), await newWorker()];
  const teams = teamsFromText(`
teams:
  - key: ornek
    mark: OR
    name: Örnek ekip
    starts_on: [hand]
    runner: true
    steps:
      - {id: draft, worker: ${draft}}
      - {id: grade, worker: ${grade}, gate: {item: approve, label: Örnek onay}}${o.next ? `\n      - {id: after, worker: ${after}}` : ""}
`);
  const ran: string[] = [];
  const notes: string[][] = [];
  const handler =
    (w: string, extra: Partial<HandlerResult> = {}): Handler =>
    async (_task, _card, tools) => {
      ran.push(w);
      notes.push([...(await tools.notes())]);
      return { handover: `Örnek: ${w} done.`, ...extra };
    };
  const d: LoopDeps = {
    data,
    provider: {} as LoopDeps["provider"],
    clock,
    log: () => {},
    handlers: {
      [draft]: handler(draft),
      [grade]: handler(grade, { draft: DRAFT }),
      [after]: handler(after),
    },
    teams,
    settleMs: 2_000,
    stepRetryMs: [0, 0],
  };
  const root = (
    await asOwner<{ id: string }>(
      `insert into task (brain_id, worker, kind, trigger, budget_usd, state, asked_by)
       values ($1, $2, 'research', 'hand', 0, 'queued', $3) returning id::text`,
      [b.id, draft, me],
    )
  )[0]?.id as string;
  const first = await tick(d, root, { rounds: false });
  const gated = (first.kind === "ran" ? first.followUps[0] : "") as string;
  expect(await tick(d, gated, { rounds: false })).toMatchObject({ state: "person" });
  const item = (
    await asOwner<{ wait_item: string }>("select wait_item::text from task where id = $1", [gated])
  )[0]?.wait_item as string;
  return { b, d, root, gated, item, ran, notes, draft, grade, after };
}

const decide = (item: string, body: Record<string, unknown>) =>
  h.call(`/api/queue/${item}/decide`, { method: "POST", body });

const children = (id: string) =>
  asOwner<{ id: string; worker: string }>(
    "select id::text, worker from task where parent_id = $1",
    [id],
  );

describe("a team's gate card (A3.2)", () => {
  it("shows the step's draft in a fixed form: before, after, sources, score, what it was unsure of, where it may go back", async () => {
    const { b, item } = await setUp();
    const list = await h.call(`/api/queue?brain=${b.slug}`);
    const line = queueLine
      .array()
      .parse((list.json as { items: unknown[] }).items)
      .find((l) => l.id === item);
    expect(line?.kind).toBe("approve");
    const gate = gateView.parse(line?.gate);
    expect(gate).toMatchObject({
      team: "ornek",
      team_name: "Örnek ekip",
      step: "grade",
      label: "Örnek onay",
      floor: [],
      ...DRAFT,
    });
    expect(gate.back_to.map((s) => s.id)).toEqual(["draft", "grade"]);
    // The gate is the team's last step: no step reads an edit, so Düzelt is not offered, and refused.
    expect(gate.fix).toBe(false);
    expect((await decide(item, { decision: "fix", draft: "Örnek" })).status).toBe(400);
    // A gate never takes a plain dismiss.
    expect((await decide(item, { decision: "dismiss" })).status).toBe(400);
  });
});

describe("the four answers of a team's gate (A3.2)", () => {
  it("Onayla: the work goes on from the gate; the step's work is not run again", async () => {
    const { d, gated, item, ran, draft, grade } = await setUp();
    expect((await decide(item, { decision: "approve" })).status).toBe(200);
    expect(await tick(d, gated, { rounds: false })).toMatchObject({ state: "done" });
    expect(ran).toEqual([draft, grade]);
    expect(await children(gated)).toEqual([]);
  });

  it("Düzelt: the edited draft is kept, passes, and reaches the next step as a note", async () => {
    const { b, d, root, gated, item, ran, notes, after } = await setUp({ next: true });
    expect((await decide(item, { decision: "fix" })).status).toBe(400);
    const sent = await decide(item, {
      decision: "fix",
      draft: "Örnek: iki bilgi önerisi, düzeltildi.",
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    expect(await tick(d, gated, { rounds: false })).toMatchObject({ state: "done" });
    // The item keeps that it was edited, never the person's words: those are a job note, sealed.
    const kept = await asOwner<{ gate: string; state: string }>(
      "select payload->>'team_gate' as gate, state from queue_item where id = $1",
      [item],
    );
    expect(kept[0]?.state).toBe("done");
    expect(kept[0]?.gate).toContain('"fixed": true');
    expect(kept[0]?.gate).not.toContain("düzeltildi");
    const jobNotes = await data.jobs.notes(root, b.id);
    expect(JSON.stringify(jobNotes)).toContain("Örnek: iki bilgi önerisi, düzeltildi.");
    // The step after the gate runs, and the edited draft is on top of its input.
    const next = (await children(gated))[0];
    expect(next?.worker).toBe(after);
    expect(await tick(d, next?.id as string, { rounds: false })).toMatchObject({ state: "done" });
    expect(ran.at(-1)).toBe(after);
    expect(JSON.stringify(notes.at(-1))).toContain("Örnek: iki bilgi önerisi, düzeltildi.");
  });

  it("Geri gönder: the step the person names runs again, with their note on top of its input", async () => {
    const { d, gated, item, ran, notes, draft } = await setUp();
    expect(
      (await decide(item, { decision: "send_back", back_to: "nowhere", note: "Örnek" })).status,
    ).toBe(400);
    expect(
      (await decide(item, { decision: "send_back", back_to: "draft", note: "Örnek: yalnız 2025." }))
        .status,
    ).toBe(200);
    const end = await tick(d, gated, { rounds: false });
    expect(end).toMatchObject({ state: "done" });
    const again = await children(gated);
    expect(again.map((c) => c.worker)).toEqual([draft]);
    await tick(d, again[0]?.id as string, { rounds: false });
    expect(ran.at(-1)).toBe(draft);
    expect(notes.at(-1)).toContain("Örnek: yalnız 2025.");
  });

  it("Reddet: a reason is needed; the job ends at the gate and the draft becomes a case the team's test run reads", async () => {
    const { b, d, gated, item } = await setUp();
    expect((await decide(item, { decision: "reject" })).status).toBe(400);
    expect(
      (await decide(item, { decision: "reject", reason: "misread", note: "Örnek: tarih yanlış." }))
        .status,
    ).toBe(200);
    expect(await tick(d, gated, { rounds: false })).toMatchObject({ state: "done", followUps: [] });
    expect(await children(gated)).toEqual([]);
    const cases = await data.jobs.teamCases(b.id, "ornek");
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({
      step: "grade",
      reason: "misread",
      draft: DRAFT.after,
      note: "Örnek: tarih yanlış.",
      card_n: 1,
    });
    const state = await asOwner<{ state: string }>("select state from queue_item where id = $1", [
      item,
    ]);
    expect(state[0]?.state).toBe("dismissed");
    // Another Brain reads none of them.
    expect(await data.jobs.teamCases((await newBrain()).id, "ornek")).toEqual([]);
  });
});
