// A3.3: the Toplantı team runs from its file. The real cards (workers/debriefer.yaml, checker.yaml, grader.yaml), the
// real config/teams.yaml, the real handlers and the real loop and database; only the model is the fake one. One
// invented meeting note on our own Brain: the Debriefer writes its lines as proposed, the Checker checks them, the
// grader grades them, and the job waits at the gate with the lines on the card. A person sends it back once with a
// note (the note is on top of the Debriefer's next call, and the first lines are put aside), then approves: the lines
// go live, and every step is a line in Geçmiş. A "no" turns the lines away and keeps a case of the team.
//
// Priced steps and routes of its own: this file runs in a database of its own (OWN_DATABASE in vitest.config.ts).
// Örnek data only.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { ModelRequest } from "../../src/platform/types.js";
import { createHandlers } from "../../src/work/handlers.js";
import { type LoopDeps, tick } from "../../src/work/run.js";
import { readLoopTeams } from "../../src/work/teams-config.js";
import { FakeModel } from "../support/model.js";
import { devSettings, TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const MODEL = "ornek-model-toplanti";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

/** The invented meeting: three passages, each a few sentences. */
const NOTE = [
  "Örnek toplantı notu, 10 Aralık 2026. Katılanlar: Örnek Müşteri A.Ş. satın alma ekibi ve biz.",
  "Müşteri, teklifin Ocak sonuna kadar gönderilmesini istedi. Biz teklifi 20 Ocak 2027 tarihine kadar göndereceğiz.",
  "Müşteri fiyatın yüksek olduğunu söyledi. İki taraf pilot çalışmanın Şubat ayında başlamasına karar verdi.",
];

let pool: ReturnType<typeof nodePool>;
let data: Data;
let fake: FakeModel;
const clock = new TestClock();
let h: ReturnType<typeof harness>;
let me = "";
let own = "";
let section = "";

/** What the fake model answers, by the card whose instructions head the call. */
let debriefReplies: string[] = [];
let checkIds: string[] = [];

const systemOf = (req: ModelRequest) => JSON.stringify(req.system ?? "");
const lastUser = (req: ModelRequest) => {
  const m = req.messages.at(-1);
  if (typeof m?.content === "string") return m.content;
  // A job's note is a text block on top of the call's own content (A1.2): the text of every block.
  return (m?.content ?? [])
    .map((b) => ("text" in b && typeof b.text === "string" ? b.text : ""))
    .join("\n");
};

async function loadCard(worker: string) {
  const card = load(readFileSync(join(ROOT, "workers", `${worker}.yaml`), "utf8"), {
    schema: CORE_SCHEMA,
  }) as Record<string, unknown>;
  await owner(
    "update worker_card set status = 'retired' where worker = $1 and status = 'current'",
    [worker],
  );
  await owner(
    `insert into worker_card (worker, n, card, status)
     values ($1, (select coalesce(max(n), 0) + 1 from worker_card where worker = $1), $2::jsonb, 'current')`,
    [worker, JSON.stringify(card)],
  );
}

beforeAll(async () => {
  pool = nodePool(ACCESS_URL, () => {});
  data = createData(pool);
  for (const job of ["meet", "check", "score"]) {
    await owner(
      "insert into model_route (job, model) values ($1, $2) on conflict (job) do update set model = excluded.model",
      [job, MODEL],
    );
  }
  await owner(
    `insert into model_price (model, valid_from, source, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
     values ($1, '2026-11-01', 'https://ornek.example.com/prices', 1, 1, 0.1, 1.25, 2) on conflict do nothing`,
    [MODEL],
  );
  await owner(
    "insert into budget (scope, usd) values ('month', '100000') on conflict (scope) do update set usd = excluded.usd",
  );
  for (const w of ["debriefer", "checker", "grader"]) await loadCard(w);
  const email = `${unique("founder")}@example.com`;
  h = harness(devSettings(email));
  me = (await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" })).id;
  const found = await owner<{ id: string }>(
    "select id::text from brain where kind = 'own' limit 1",
  );
  own =
    found[0]?.id ??
    (
      await owner<{ id: string }>(
        "insert into brain (kind, slug, name, state) values ('own', $1, 'Örnek Biz', 'ours') returning id::text",
        [unique("ornek-biz")],
      )
    )[0]?.id ??
    "";
  section =
    (
      await owner<{ code: string }>(
        "select s.code from section s where s.brain_kind = 'own' order by s.pos limit 1",
      )
    )[0]?.code ?? "";
});
afterAll(async () => {
  await h.end();
  await pool.end();
});

beforeEach(() => {
  fake = new FakeModel(clock);
  fake.count = 20;
  debriefReplies = [];
  checkIds = [];
  fake.script = (req) => {
    const system = systemOf(req);
    if (system.includes("You read the notes or the transcript of one meeting")) {
      return debriefReplies.shift() ?? JSON.stringify({ lines: [], gaps: [] });
    }
    if (system.includes("You are the Checker")) {
      return JSON.stringify({ verdicts: checkIds.map((id) => ({ id, verdict: "holds" })) });
    }
    // The grader: every item of the rubric, 2 points.
    const keys = [...lastUser(req).matchAll(/^([a-z_]+) \(weight \d+\)/gm)].map((m) => m[1] ?? "");
    return JSON.stringify({
      items: keys.map((key) => ({ key, why: `Örnek neden ${key}.`, score: 2 })),
    });
  };
});

const deps = (): LoopDeps => ({
  data,
  provider: fake,
  clock,
  log: () => {},
  handlers: createHandlers(data),
  teams: readLoopTeams(ROOT),
  settleMs: 2_000,
  stepRetryMs: [0, 0],
});
const run = (id: string) => tick(deps(), id, { rounds: false });

async function meeting() {
  const rec = await owner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, sensitivity, state)
     values ($1, 'meeting', 'typed', 'Örnek toplantı notu', 2, 'parsed') returning id::text`,
    [own],
  );
  const recordId = rec[0]?.id ?? "";
  let at = 0;
  for (const body of NOTE) {
    await owner(
      `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
       values ($1, $2, 1, $3, $4, $5, 1)`,
      [recordId, own, at, at + body.length, body],
    );
    at += body.length + 1;
  }
  const task = await owner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state, asked_by)
     values ($1, 'debriefer', 'intake', 'hand', $2::jsonb, 0.6, 'queued', $3) returning id::text`,
    [own, JSON.stringify({ record_id: recordId }), me],
  );
  return { recordId, root: task[0]?.id ?? "" };
}

const lines = (decision = "Karar verildi") =>
  JSON.stringify({
    lines: [
      {
        kind: "ask",
        statement: "Müşteri, teklifin Ocak sonuna kadar gönderilmesini istedi.",
        quote: "Müşteri, teklifin Ocak sonuna kadar gönderilmesini istedi.",
        section,
      },
      {
        kind: "promise",
        statement: "Biz teklifi 20 Ocak 2027 tarihine kadar göndereceğiz.",
        quote: "Biz teklifi 20 Ocak 2027 tarihine kadar göndereceğiz.",
        section,
      },
      {
        kind: "decision",
        statement: `${decision}: pilot çalışma Şubat ayında başlayacak.`,
        quote: "İki taraf pilot çalışmanın Şubat ayında başlamasına karar verdi.",
        section,
      },
      // Not in the meeting: refused by code, never written.
      {
        kind: "objection",
        statement: "Uydurma.",
        quote: "Bu cümle toplantıda hiç geçmedi ki.",
        section,
      },
    ],
    gaps: [{ text: "Pilotun süresi söylenmedi.", section }],
  });

const claimsOf = (recordId: string) =>
  owner<{
    kind: string;
    state: string;
    trust: string;
    retired_reason: string | null;
    task_id: string;
  }>(
    `select kind, state, trust, retired_reason, task_id::text from claim
      where brain_id = $1 and record_id = $2
      order by created_at, array_position(array['ask', 'promise', 'decision', 'objection', 'need', 'gap'], kind)`,
    [own, recordId],
  );
const row = async (id: string) =>
  (
    await owner<{ state: string; wait_item: string | null; worker: string }>(
      "select state, wait_item::text, worker from task where id = $1",
      [id],
    )
  )[0];

/** Runs the steps from a task until one waits for a person; answers the step that waits. */
async function runToGate(first: string, recordId: string) {
  let next = [first];
  const ran: string[] = [];
  for (let i = 0; i < 6 && next.length > 0; i += 1) {
    const id = next[0] as string;
    const r = await row(id);
    ran.push(r?.worker ?? "");
    if (r?.worker === "checker") {
      checkIds = (
        await owner<{ id: string }>(
          `select id::text from claim where brain_id = $1 and record_id = $2 and trust = 'draft'
              and state = 'proposed' and kind <> 'gap'`,
          [own, recordId],
        )
      ).map((c) => c.id);
    }
    const done = await run(id);
    if (done.kind !== "ran") throw new Error(`the step ${id} did not run: ${JSON.stringify(done)}`);
    if (done.state === "person") return { gated: id, ran };
    expect(`${r?.worker} ${done.state} ${JSON.stringify(done)}`).toBe(
      `${r?.worker} done ${JSON.stringify(done)}`,
    );
    next = done.followUps;
  }
  throw new Error(`no gate: ran ${ran.join(", ")}`);
}

const decide = (item: string, body: Record<string, unknown>) =>
  h.call(`/api/queue/${item}/decide`, { method: "POST", body });

describe("Toplantı runs from its file (A3.3)", () => {
  it("debrief, check, grade, a stop at the gate, sent back once with a note, approved: the lines go live", async () => {
    const { recordId, root } = await meeting();
    debriefReplies = [lines(), lines("Yeniden okundu")];

    const first = await runToGate(root, recordId);
    expect(first.ran).toEqual(["debriefer", "checker", "grader"]);
    // Three lines and a gap, all proposed; the made-up line was refused.
    const written = await claimsOf(recordId);
    expect(written.map((c) => `${c.kind}:${c.state}:${c.trust}`)).toEqual([
      "ask:proposed:checked",
      "promise:proposed:checked",
      "decision:proposed:checked",
      "gap:proposed:draft",
    ]);
    // The grade is of the Debriefer's work, by its card.
    const grades = await owner<{ worker: string; task_id: string; total: string }>(
      "select worker, task_id::text, total::text from grade where brain_id = $1",
      [own],
    );
    expect(grades).toEqual([{ worker: "debriefer", task_id: root, total: "1" }]);

    // The card: the lines, the file, the grade, the gap, and the steps it may go back to.
    const gate = (await row(first.gated))?.wait_item as string;
    const queue = await h.call("/api/queue");
    type Line = { id: string; title: string; gate: { after: string; back_to: { id: string }[] } };
    const line = (queue.json as { items: Line[] }).items.find((i) => i.id === gate) as Line;
    expect(line.title).toBe("Toplantı: onayınız gerekiyor");
    expect(line.gate).toMatchObject({
      team: "toplanti",
      step: "grade",
      sources: ["Örnek toplantı notu"],
      score: 1,
      unsure: ["Pilotun süresi söylenmedi."],
    });
    expect(line.gate.after).toContain(
      "Karar: Karar verildi: pilot çalışma Şubat ayında başlayacak.",
    );
    expect(line.gate.back_to.map((s: { id: string }) => s.id)).toEqual([
      "debrief",
      "check",
      "grade",
    ]);

    // Geri gönder to the Debriefer, with a note: the first lines are put aside.
    const back = await decide(gate, {
      decision: "send_back",
      back_to: "debrief",
      note: "Örnek not: kararları ayrı yazın.",
    });
    expect(back.status).toBe(200);
    expect((await claimsOf(recordId)).map((c) => `${c.state}:${c.retired_reason}`)).toEqual([
      "rejected:sent_back",
      "rejected:sent_back",
      "rejected:sent_back",
      "rejected:sent_back",
    ]);
    const resumed = await run(first.gated);
    expect(resumed).toMatchObject({ kind: "ran", state: "done" });
    const again = resumed.kind === "ran" ? (resumed.followUps[0] as string) : "";
    expect((await row(again))?.worker).toBe("debriefer");

    const sentBefore = fake.sent.length;
    const second = await runToGate(again, recordId);
    expect(second.ran).toEqual(["debriefer", "checker", "grader"]);
    // The note is on top of the Debriefer's call.
    const debriefCall = fake.sent
      .slice(sentBefore)
      .find((r) => systemOf(r).includes("one meeting")) as ModelRequest;
    expect(JSON.stringify(debriefCall.messages)).toContain("Örnek not: kararları ayrı yazın.");

    // Onayla: the new lines go live, confirmed by the person; the put-aside ones stay aside.
    const gate2 = (await row(second.gated))?.wait_item as string;
    expect((await decide(gate2, { decision: "approve" })).status).toBe(200);
    const done = await run(second.gated);
    expect(done).toMatchObject({ kind: "ran", state: "done", followUps: [] });
    const after = await claimsOf(recordId);
    expect(after.filter((c) => c.state === "live").map((c) => `${c.kind}:${c.trust}`)).toEqual([
      "ask:confirmed",
      "promise:confirmed",
      "decision:confirmed",
      "gap:confirmed",
    ]);
    expect(after.filter((c) => c.state === "rejected")).toHaveLength(4);

    // Geçmiş: every step, the gate and the person's answers are lines of the job.
    const history = await owner<{ kind: string; act: string }>(
      "select kind, act from history_line where brain_id = $1 order by at, id",
      [own],
    );
    const acts = history.map((l) => `${l.kind}:${l.act}`);
    for (const want of ["gate", "gate_sent_back", "gate_passed", "team_done"]) {
      expect(acts.some((a) => a.includes(want))).toBe(true);
    }
  });

  it("Reddet: the lines are turned away with the reason, and the draft is a case of the team", async () => {
    const { recordId, root } = await meeting();
    debriefReplies = [lines()];
    const at = await runToGate(root, recordId);
    const gate = (await row(at.gated))?.wait_item as string;
    expect((await decide(gate, { decision: "reject", reason: "misread" })).status).toBe(200);
    expect((await claimsOf(recordId)).map((c) => `${c.state}:${c.retired_reason}`)).toEqual([
      "rejected:misread",
      "rejected:misread",
      "rejected:misread",
      "rejected:misread",
    ]);
    const cases = await data.jobs.teamCases(own, "toplanti");
    expect(cases[0]?.draft).toContain("Söz: Biz teklifi 20 Ocak 2027 tarihine kadar göndereceğiz.");
    const ended = await run(at.gated);
    expect(ended).toMatchObject({ kind: "ran", state: "done", followUps: [] });
  });
});
