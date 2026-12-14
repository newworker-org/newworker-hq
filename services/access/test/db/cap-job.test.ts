// Task F11.7 (gap 7 of the F10 card, esad's "Yes, all nine" of 14 Dec 2026): the road of a cap card. A spend line names
// the job the cap stopped, and a round's live read, asked with ?open=1, lists the questions of its newest pass that
// nothing closes yet ("AÇIK KALAN 3 SORU"). Made-up "Örnek" data only.

import { queueReply, roundLiveReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gapKey } from "../../src/data/rounds.js";
import { devSettings } from "../support/platform.js";
import { brain } from "./queue-plant.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

const one = async (sql: string, values: unknown[]) =>
  (await asOwner<{ id: string }>(sql, values, true))[0]?.id as string;

async function newRound(brainId: string) {
  const root = await one(
    `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
     values ($1, 'research-plan', 'research', 'ask', '{"depth": "light"}', 0.5, 'done') returning id::text`,
    [brainId],
  );
  await asOwner("update task set root_id = id where id = $1", [root], true);
  return root;
}

describe("the road of a cap card (F11.7)", () => {
  it("a spend line names the job the cap stopped: the round's root, from a step under it or the root itself", async () => {
    const b = await brain();
    const root = await newRound(b.id);
    const step = await one(
      `insert into task (brain_id, worker, kind, trigger, state, parent_id, root_id)
       values ($1, 'fetcher', 'research', 'event', 'done', $2, $2) returning id::text`,
      [b.id, root],
    );
    const spend = (task: string | null) =>
      one(
        `insert into queue_item (brain_id, kind, title, payload, task_id)
         values ($1, 'spend', 'Örnek sınır', '{"cap": "run"}'::jsonb, $2) returning id::text`,
        [b.id, task],
      );
    const fromStep = await spend(step);
    const fromRoot = await spend(root);
    const none = await spend(null);
    const r = await h.call(`/api/queue?brain=${b.slug}&limit=50`);
    expect(r.status, r.text).toBe(200);
    const lines = queueReply.parse(r.json).items;
    const job = (id: string) => lines.find((l) => l.id === id)?.cap?.job;
    const round = { id: root, worker: "research-plan", kind: "research" };
    expect(job(fromStep)).toEqual(round);
    expect(job(fromRoot)).toEqual(round);
    expect(job(none)).toBeNull();
  });

  it("?open=1 lists the newest pass's questions nothing closes, named as the plan names them; without it, none", async () => {
    const b = await brain();
    const root = await newRound(b.id);
    const codes = await asOwner<{ code: string; section_code: string; body: string }>(
      `select q.code, q.section_code, q.body
         from question q join section s on s.brain_kind = q.brain_kind and s.code = q.section_code
        where q.brain_kind = 'company' and not s.us_only order by s.pos, q.pos limit 3`,
      [],
    );
    expect(codes).toHaveLength(3);
    const [answeredQ, openQ, olderQ] = codes as [
      (typeof codes)[0],
      (typeof codes)[0],
      (typeof codes)[0],
    ];
    const gap = await one(
      `insert into claim (brain_id, kind, section_code, short, body, origin, state, sensitivity, sensitivity_stated)
       values ($1, 'gap', $2, 'Örnek açık', 'Örnek Şirket kaç şube açtı?', 'hand', 'live', 1, 1) returning id::text`,
      [b.id, openQ.section_code],
    );
    // A fact of the first question's code closes it.
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, state, sensitivity, sensitivity_stated,
                          question_code)
       values ($1, 'fact', $2, 'Örnek kısa', 'Örnek Şirket bir bilgi.', 'hand', 'live', 1, 1, $3)`,
      [b.id, answeredQ.section_code, answeredQ.code],
      true,
    );
    const note = (n: number, target: string, questions: object[]) =>
      asOwner(
        `insert into run_step (task_id, n, brain_id, worker, kind, verb, target, message)
         values ($1, $2, $3, 'research-plan', 'note', 'queued', $4, $5::jsonb)`,
        [root, n, b.id, target, JSON.stringify({ questions })],
        true,
      );
    // Pass 1 asked an older question; pass 2 (the newest) asks the three the card names.
    await note(1, "round pass 1", [{ key: olderQ.code, kind: "hole", code: olderQ.code }]);
    await note(2, "round pass 1 reads", []);
    await note(3, "round pass 2", [
      { key: answeredQ.code, kind: "hole", code: answeredQ.code },
      { key: openQ.code, kind: "hole", code: openQ.code },
      { key: gapKey(gap), kind: "gap", claim_id: gap },
    ]);

    const live = async (query: string) => {
      const r = await h.call(`/api/brains/${b.slug}/research/${root}/live${query}`);
      expect(r.status, r.text).toBe(200);
      return roundLiveReply.parse(r.json);
    };
    const asked = await live("?open=1");
    expect(asked.round.pass).toBe(2);
    expect(asked.open_questions?.map((q) => q.key)).toEqual([openQ.code, gapKey(gap)]);
    expect(asked.open_questions?.[0]).toMatchObject({ area: openQ.section_code, text: openQ.body });
    expect(asked.open_questions?.[0]?.area_name).toEqual(expect.any(String));
    expect(asked.open_questions?.[1]).toMatchObject({
      area: openQ.section_code,
      text: "Örnek Şirket kaç şube açtı?",
    });
    expect((await live("")).open_questions).toBeUndefined();
    expect((await h.call(`/api/brains/${b.slug}/research/${root}/live?open=yes`)).status).toBe(400);
  });

  it("?open=1 before the first pass is an empty list", async () => {
    const b = await brain();
    const root = await newRound(b.id);
    const r = await h.call(`/api/brains/${b.slug}/research/${root}/live?open=1`);
    expect(r.status, r.text).toBe(200);
    expect(roundLiveReply.parse(r.json).open_questions).toEqual([]);
  });
});
