// Task F11.6 (gap 5 of the F10 card, esad's "Yes, all nine" of 14 Dec 2026): the values a Bugün card draws. A step's
// question or approval says where its step stands in its team ("adım 2 / 3"); a draft Brain's approval carries the
// four figures of its room edition (Bilgi, Konu, Bilinmeyen, R-number). Made-up "Örnek" data only.

import { queueReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Team } from "../../src/teams.js";
import { devSettings } from "../support/platform.js";
import { brain, record } from "./queue-plant.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
const FIRST = unique("ornek-ilk");
const SECOND = unique("ornek-ikinci");
const TEAMS: Team[] = [
  {
    key: unique("ornek-ekip"),
    mark: "OE",
    name: "Örnek ekip",
    starts_on: ["hand"],
    brains: "all",
    steps: [
      { id: "plan", worker: FIRST },
      { id: "next", worker: SECOND },
      { id: "last", worker: "ornek-son" },
    ],
  },
];
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email), { teams: TEAMS });
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

const one = async (sql: string, values: unknown[]) =>
  (await asOwner<{ id: string }>(sql, values, true))[0]?.id as string;

async function linesOf(slug: string) {
  const r = await h.call(`/api/queue?brain=${slug}&limit=50`);
  expect(r.status, r.text).toBe(200);
  return queueReply.parse(r.json).items;
}

const QUESTION = {
  question: "Örnek soru?",
  choices: [
    { key: "a", label: "18 Aralık" },
    { key: "b", label: "22 Aralık" },
  ],
  pick: "a",
  why: "Örnek neden.",
};

describe("the values of a Bugün card (F11.6)", () => {
  it("a step's question and approval say where the step stands in its team; others carry no step", async () => {
    const b = await brain();
    const root = await one(
      "insert into task (brain_id, worker, trigger, state) values ($1, $2, 'hand', 'done') returning id::text",
      [b.id, FIRST],
    );
    await asOwner("update task set root_id = id where id = $1", [root], true);
    const step = await one(
      `insert into task (brain_id, worker, trigger, state, parent_id, root_id)
       values ($1, $2, 'hand', 'done', $3, $3) returning id::text`,
      [b.id, SECOND, root],
    );
    const lone = await one(
      "insert into task (brain_id, worker, trigger, state) values ($1, 'ornek-yalniz', 'hand', 'done') returning id::text",
      [b.id],
    );
    await asOwner("update task set root_id = id where id = $1", [lone], true);
    const item = (kind: string, payload: object, task: string) =>
      one(
        `insert into queue_item (brain_id, kind, title, payload, task_id)
         values ($1, $2, 'Örnek başlık', $3::jsonb, $4) returning id::text`,
        [b.id, kind, JSON.stringify(payload), task],
      );
    const asked = await item("question", QUESTION, step);
    const gate = await item("approve", { step_ask: true, what: "Örnek", team_gate: {} }, root);
    const alone = await item("question", QUESTION, lone);
    const lines = await linesOf(b.slug);
    const by = (id: string) => lines.find((l) => l.id === id);
    expect(by(asked)?.step).toEqual({ n: 2, m: 3 });
    expect(by(asked)?.team?.name).toBe("Örnek ekip");
    expect(by(gate)?.step).toEqual({ n: 1, m: 3 });
    expect(by(alone)?.step).toBeUndefined();
    expect(by(alone)?.team).toBeNull();
  });

  it("a draft Brain's approval carries its edition's facts, topics, unknowns and number", async () => {
    const b = await brain();
    const src = await record(b.id);
    const thingA = await one(
      "insert into thing (brain_id, name, section_code, kind) values ($1, 'Örnek Birim A', 'B', 'org') returning id::text",
      [b.id],
    );
    const thingB = await one(
      "insert into thing (brain_id, name, section_code, kind) values ($1, 'Örnek Birim B', 'D', 'org') returning id::text",
      [b.id],
    );
    // Three facts: two about A, one about B; one answers the first open question of area B.
    const question = (
      await asOwner<{ code: string }>(
        `select q.code from question q join section s on s.brain_kind = q.brain_kind and s.code = q.section_code
          where q.brain_kind = 'company' and q.section_code = 'B' order by q.pos limit 1`,
        [],
        true,
      )
    )[0]?.code as string;
    const facts: string[] = [];
    for (const [i, about] of [thingA, thingA, thingB].entries()) {
      facts.push(
        await one(
          `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, state, sensitivity,
                              sensitivity_stated, trust, check_verdict, checked_by_worker, checked_at, seen_by,
                              about_id, question_code)
           values ($1, 'fact', $2, $3, $4, 'hand', $5, 'live', 2, 2, 'checked', 'holds', 'ornek-checker', now(),
                   'room', $6, $7) returning id::text`,
          [
            b.id,
            i === 2 ? "D" : "B",
            `Örnek kısa ${i}`,
            `Örnek bilgi ${i}.`,
            src.rec,
            about,
            i === 0 ? question : null,
          ],
        ),
      );
    }
    const report = await one(
      `with r as (
         insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, frozen, written_by)
         values ($1, 'brain', '', 1, true, $2::jsonb, 1, false, 'reporter') returning id),
       l as (insert into report_claim (report_id, brain_id, claim_id, used)
             select r.id, $1, x, true from r, unnest($3::uuid[]) x)
       select id::text from r`,
      [
        b.id,
        JSON.stringify({
          lead: { text: "Örnek ana cümle.", claims: facts },
          notable: [],
          people: [],
          changed: [],
          gaps: [],
          next: [],
        }),
        facts,
      ],
    );
    const shown = (
      await asOwner<{ n: number }>(
        `select count(*)::int as n from question q join section s on s.brain_kind = q.brain_kind and s.code = q.section_code
          where q.brain_kind = 'company' and not s.us_only and s.sensitivity_floor <= 2`,
        [],
        true,
      )
    )[0]?.n as number;
    const number = (
      await asOwner<{ number: number }>("select number from report where id = $1", [report], true)
    )[0]?.number;
    const item = await one(
      `insert into queue_item (brain_id, kind, title, payload)
       values ($1, 'approve', 'Taslak Beyin bağlantıdan önce onayınızı bekliyor',
               jsonb_build_object('report_id', $2::text)) returning id::text`,
      [b.id, report],
    );
    const line = (await linesOf(b.slug)).find((l) => l.id === item);
    expect(line?.approval).toBe("draft_brain");
    expect(line?.draft).toEqual({ facts: 3, topics: 2, unknowns: shown - 1, number });
    expect(number).toBeGreaterThanOrEqual(1);
  });
});
