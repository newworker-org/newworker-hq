// Contract line C4 (10 Dec 2026): what rests on a fact (answers, report lines, outputs, card fields, other facts)
// and what a fix would touch. Against a real database, as hq_access. Örnek data only.

import { claimRestsReply, newBrainReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

const one = async <R extends Record<string, unknown>>(sql: string, values: unknown[]) =>
  (await asOwner<R>(sql, values, true))[0] as R;

describe("what rests on a fact", () => {
  it("lists answers, report lines, outputs, card fields and facts, and counts what a fix touches", async () => {
    const made = await h.call("/api/brains", {
      method: "POST",
      body: { name: `Örnek Dayanak ${unique("x")}`, kind: "company" },
    });
    expect(made.status).toBe(201);
    const b = newBrainReply.parse(made.json).brain;
    const t = (
      await one<{ id: string }>(
        "insert into thing (brain_id, name, section_code, kind) values ($1, 'Örnek Konu', 'B', 'other') returning id::text",
        [b.id],
      )
    ).id;
    const fact = async (short: string) =>
      (
        await one<{ id: string }>(
          `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state)
           values ($1, 'fact', $2, 'B', $3, 'Örnek cümle.', 'hand', 'live') returning id::text`,
          [b.id, t, short],
        )
      ).id;
    const f = await fact("Örnek temel");
    const g = await fact("Örnek üstü");
    await asOwner(
      "insert into claim_tie (brain_id, from_id, to_id, tie) values ($1, $2, $3, 'rests_on')",
      [b.id, g, f],
      true,
    );

    // Two answers: one of mine used it, another only saw it.
    const me = (await one<{ id: string }>("select id::text from person where email = $1", [email]))
      .id;
    const answer = async (askedBy: string | null, use: string) =>
      (
        await one<{ id: string }>(
          `with t as (insert into task (brain_id, worker, kind, trigger, state)
                      values ($1, 'answerer', 'ask', 'hand', 'done') returning id),
                a as (insert into answer (brain_id, task_id, question, asked_by, found, sensitivity)
                      select $1, t.id, 'Örnek soru?', $2, true, 2 from t returning id)
           insert into answer_fact (brain_id, answer_id, claim_id, use) select $1, a.id, $3, $4 from a
           returning answer_id::text as id`,
          [b.id, askedBy, f, use],
        )
      ).id;
    const mine = await answer(me, "used");
    await answer(null, "seen");

    // A report whose lead and one notable line name the fact, and a deck that used it.
    const line = { text: "Örnek özet.", claims: [f] };
    const body = {
      lead: line,
      notable: [line, { text: "Örnek başka.", claims: [] }],
      people: [],
      changed: [],
      gaps: [],
      next: [],
    };
    const report = (
      await one<{ id: string }>(
        `with r as (insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
                    values ($1, 'brain', '', 1, false, $2::jsonb, 1, 'reporter') returning id)
         insert into report_claim (report_id, brain_id, claim_id, used) select r.id, $1, $3, true from r
         returning report_id::text as id`,
        [b.id, JSON.stringify(body), f],
      )
    ).id;
    const output = (
      await one<{ id: string }>(
        `with o as (insert into output (brain_id, kind, title, sensitivity) values ($1, 'deck', 'Örnek sunum', 1) returning id)
         insert into output_claim (output_id, brain_id, claim_id, used) select o.id, $1, $2, false from o
         returning output_id::text as id`,
        [b.id, f],
      )
    ).id;
    // The card: a found field citing it, and a field a person typed that still names it (rests on nobody's fact).
    const card = {
      title: null,
      tags: [],
      groups: [
        { key: "shape", fields: [{ label: "Ciro", value: "Örnek", state: "found", claims: [f] }] },
        { key: "what", fields: [{ label: "Ürün", value: "Örnek", state: "ours", claims: [f] }] },
        {
          key: "who",
          fields: [{ label: "Yönetim", value: "Örnek Kişi", state: "found", claims: [f] }],
        },
      ],
      voice: null,
      for_us: [],
    };
    await asOwner(
      "update brain set card = $2::jsonb where id = $1",
      [b.id, JSON.stringify(card)],
      true,
    );
    await asOwner(
      "insert into queue_item (brain_id, kind, title, claim_id) values ($1, 'approve', 'Örnek onay', $2)",
      [b.id, f],
      true,
    );

    const r = await h.call(`/api/brains/${b.slug}/claims/${f}/rests`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const { rests } = claimRestsReply.parse(r.json);
    expect(rests.answers).toMatchObject({ used: 1, seen: 1 });
    expect(rests.answers.mine.map((a) => [a.id, a.question])).toEqual([[mine, "Örnek soru?"]]);
    expect(rests.reports).toMatchObject([
      { id: report, edition: 1, used: true, frozen: false, lines: 2 },
    ]);
    expect(rests.outputs).toMatchObject([
      { id: output, title: "Örnek sunum", state: "draft", used: false },
    ]);
    expect(rests.card_fields).toEqual([
      { group: "shape", label: "Ciro" },
      { group: "who", label: "Yönetim" },
    ]);
    expect(rests.facts).toEqual([{ id: g, short: "Örnek üstü" }]);
    expect(rests.hidden).toBe(0);
    expect(rests.fix).toEqual({
      answers: 1,
      reports: 1,
      outputs: 1,
      card_fields: 2,
      facts: 1,
      items: 1,
    });

    // At level 2 a Kim (who) field, which can name people, is not named.
    const low = await h.data.sheets.rests(b.slug, f, me, { level: 2, sections: ["B"] });
    expect(low?.rests.card_fields).toEqual([{ group: "shape", label: "Ciro" }]);
    expect(low?.rests.fix.answers).toBe(1);

    // A newer edition of the report that no longer names the fact: nothing current rests on it there.
    await asOwner(
      `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
       values ($1, 'brain', '', 2, false, $2::jsonb, 1, 'reporter')`,
      [
        b.id,
        JSON.stringify({
          lead: { text: "Örnek yeni.", claims: [] },
          notable: [],
          people: [],
          changed: [],
          gaps: [],
          next: [],
        }),
      ],
      true,
    );
    const later = claimRestsReply.parse(
      (await h.call(`/api/brains/${b.slug}/claims/${f}/rests`)).json,
    ).rests;
    expect(later.reports).toEqual([]);
    expect(later.fix.reports).toBe(0);

    // Nothing rests on the fact above it; another Brain's slug finds nothing.
    const top = claimRestsReply.parse(
      (await h.call(`/api/brains/${b.slug}/claims/${g}/rests`)).json,
    ).rests;
    expect(top.fix).toEqual({
      answers: 0,
      reports: 0,
      outputs: 0,
      card_fields: 0,
      facts: 0,
      items: 0,
    });
    expect((await h.call(`/api/brains/${b.slug}/claims/${t}/rests`)).status).toBe(404);
  });
});
