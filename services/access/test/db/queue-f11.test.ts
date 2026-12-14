// Task F11.3 (gaps 5, 6 and 8 of the F10 card, esad's "Yes, all nine" of 14 Dec 2026): what a Bugün line carries
// beyond its kind. The team whose job asked, the area of the fact it names, which approval an approve item is, and on
// a full month's card the month read as GET package reads it. Made-up "Örnek" data only.

import { queueLine, queueReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Team } from "../../src/teams.js";
import { devSettings } from "../support/platform.js";
import { brain, record } from "./queue-plant.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
const FIRST = unique("ornek-ilk");
const TEAMS: Team[] = [
  {
    key: unique("ornek-ekip"),
    mark: "OE",
    name: "Örnek ekip",
    starts_on: ["hand"],
    brains: "all",
    steps: [
      { id: "plan", worker: FIRST },
      { id: "next", worker: "ornek-sonraki" },
    ],
  },
];
let h: ReturnType<typeof harness>;
let me = "";

beforeAll(async () => {
  h = harness(devSettings(email), { teams: TEAMS });
  me = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
});
afterAll(() => h.end());

const one = async (sql: string, values: unknown[]) =>
  (await asOwner<{ id: string }>(sql, values, true))[0]?.id as string;

async function linesOf(slug: string) {
  const r = await h.call(`/api/queue?brain=${slug}&limit=50`);
  expect(r.status, r.text).toBe(200);
  return queueReply.parse(r.json).items;
}

describe("a Bugün line: team, area, approval (F11.3)", () => {
  it("names the team of the job, the fact's area, and the two approvals", async () => {
    const b = await brain();
    const src = await record(b.id);
    const root = await one(
      "insert into task (brain_id, worker, trigger, state) values ($1, $2, 'hand', 'done') returning id::text",
      [b.id, FIRST],
    );
    await asOwner("update task set root_id = id where id = $1", [root], true);
    const step = await one(
      `insert into task (brain_id, worker, trigger, state, parent_id, root_id)
       values ($1, 'ornek-sonraki', 'hand', 'done', $2, $2) returning id::text`,
      [b.id, root],
    );
    const lone = await one(
      "insert into task (brain_id, worker, trigger, state) values ($1, 'ornek-yalniz', 'hand', 'done') returning id::text",
      [b.id],
    );
    await asOwner("update task set root_id = id where id = $1", [lone], true);
    const fact = await one(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote, state,
                          trust, worker, worker_version, sensitivity)
       values ($1, 'fact', 'B', 'Örnek', 'Örnek cümle.', 'worker', $2, $3, 'Örnek', 'proposed', 'draft',
               'ornek-isci', 1, 2) returning id::text`,
      [b.id, src.rec, src.passage],
    );
    const item = (kind: string, payload: object, o: { task?: string; claim?: string } = {}) =>
      one(
        `insert into queue_item (brain_id, kind, title, payload, task_id, claim_id)
         values ($1, $2, 'Örnek başlık', $3::jsonb, $4, $5) returning id::text`,
        [b.id, kind, JSON.stringify(payload), o.task ?? null, o.claim ?? null],
      );
    const gate = await item(
      "approve",
      { step_ask: true, what: "Örnek", team_gate: { next: "x" } },
      { task: step },
    );
    const report = "00000000-0000-4000-8000-0000000f1103";
    const draft = await item("approve", { report_id: report });
    const ofFact = await item("approve", {}, { claim: fact });
    const alone = await item(
      "question",
      {
        question: "Örnek?",
        choices: [
          { key: "a", label: "A" },
          { key: "b", label: "B" },
        ],
        pick: "a",
        why: "Örnek",
      },
      { task: lone },
    );

    const lines = await linesOf(b.slug);
    const of = (id: string) => lines.find((l) => l.id === id);
    expect(of(gate)).toMatchObject({
      approval: "team_output",
      team: { key: TEAMS[0]?.key, name: "Örnek ekip" },
    });
    expect(of(gate)?.area).toBeUndefined();
    expect(of(draft)).toMatchObject({
      approval: "draft_brain",
      points_at: { type: "report", id: report },
      team: null,
    });
    expect(of(ofFact)).toMatchObject({ area: { code: "B" }, team: null });
    expect(of(ofFact)?.approval).toBeUndefined();
    expect(typeof of(ofFact)?.area?.name).toBe("string");
    // A job whose first task is no team's first step names no team.
    expect(of(alone)?.team).toBeNull();
    // The worker behind the team never leaves.
    expect(JSON.stringify(lines)).not.toContain("job_worker");
    // Old shapes still parse: every field is optional.
    expect(queueLine.safeParse({ ...of(gate), team: undefined, approval: undefined }).success).toBe(
      true,
    );
  });

  it("a full month's open card carries the month as GET package reads it; an old month's does not", async () => {
    const b = await brain();
    await asOwner(
      "insert into package (brain_id, month_usd, storage_bytes, starts_on) values ($1, 12, 1000000000, '2026-11-01')",
      [b.id],
      true,
    );
    await asOwner(
      "insert into package_lift (brain_id, month, amount_usd, reason, created_by) values ($1, '2026-11-01', 3, 'Örnek', $2)",
      [b.id, me],
      true,
    );
    const task = await one(
      "insert into task (worker, trigger, state, brain_id) values ('ornek-isci', 'hand', 'done', $1) returning id::text",
      [b.id],
    );
    await asOwner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, at)
       values ($1, 1, $2, 'ornek-isci', 'model', 'wrote', 9.8, '2026-11-10T10:00:00Z')`,
      [task, b.id],
      true,
    );
    const full = await one(
      `insert into queue_item (brain_id, kind, title, payload)
       values ($1, 'allowance', 'Örnek', '{"level": 100, "month": "2026-11-01"}') returning id::text`,
      [b.id],
    );
    const old = await one(
      `insert into queue_item (brain_id, kind, title, payload)
       values ($1, 'allowance', 'Örnek', '{"level": 100, "month": "2026-10-01"}') returning id::text`,
      [b.id],
    );
    const lines = await linesOf(b.slug);
    const pkg = (await h.call(`/api/brains/${b.slug}/package`)).json as { spent_usd: number };
    expect(lines.find((l) => l.id === full)?.allowance).toEqual({
      level: 100,
      month: "2026-11-01",
      spent_usd: pkg.spent_usd,
      allowance_usd: 15,
    });
    expect(pkg.spent_usd).toBeCloseTo(9.8);
    expect(lines.find((l) => l.id === old)?.allowance).toEqual({ level: 100, month: "2026-10-01" });
  });
});
