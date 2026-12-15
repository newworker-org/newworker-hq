// B-S6 (esad, 15 Dec 2026, 1:43 PM UTC, card "Hide the words, keep the gap"): a gap an Ask left names its area only,
// "Açık soru: ‹alan›", wherever a person reads it: the plan line, the Map, GET claims/:id, the Map's search and the
// starters. The founder, another person and the asker read the same line. The research worker still reads the
// question from the answer row. Old rows (written before B-S6 with the question in short and body) are masked when
// read; a new gap is written neutral at birth.

import { claimSheet, mapSearchReply, researchPlanReply, startersReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { queueAnswer, writeAnswer } from "../../src/data/answer.js";
import { gapKey, roundCandidates, roundQuestionTexts } from "../../src/data/rounds.js";
import { inBrain, work } from "../../src/data/tx.js";
import { readResearchConfig } from "../../src/work/research-config.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

type H = ReturnType<typeof harness>;
let founder: H;
let asker: H;
let looker: H;
let askerId: string;
let brain: { id: string; slug: string };
let gapId: string;
let area: string;

const SECRET = "Örnek gizli maaş sorusu";
const QUESTION = `${SECRET}: Örnek Bayi kaç lira aldı?`;

beforeAll(async () => {
  const emails = [unique("kurucu"), unique("soran"), unique("bakan")].map(
    (e) => `${e}@example.com`,
  );
  const parts = { research: readResearchConfig() };
  founder = harness(devSettings(emails[0] ?? ""), parts);
  asker = harness(devSettings(emails[1] ?? ""), parts);
  looker = harness(devSettings(emails[2] ?? ""), parts);
  await addPerson(founder.data, { email: emails[0], name: "Örnek Kurucu", role: "founder" });
  askerId = (
    await addPerson(founder.data, { email: emails[1], name: "Örnek Soran", role: "engineer" })
  ).id;
  await addPerson(founder.data, { email: emails[2], name: "Örnek Bakan", role: "engineer" });

  const slug = unique("ornek-gap");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Boşluk A.Ş.') returning id",
    [slug],
  );
  brain = { id: rows[0]?.id ?? "", slug };
  area =
    (
      await asOwner<{ name: string }>(
        "select name from section where brain_kind = 'company' and code = 'B'",
      )
    )[0]?.name ?? "";
  // A source, so the starters are not empty.
  await asOwner(
    `insert into record (brain_id, kind, origin, title, sensitivity, state)
     values ($1, 'file', 'typed', 'Örnek dosya', 1, 'read')`,
    [brain.id],
    true,
  );
  // An Ask that found nothing, as the Answerer wrote it before B-S6: the question in the gap's short and body.
  const [task] = await asOwner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, state) values ($1, 'answerer', 'ask', 'ask', 'done')
     returning id::text`,
    [brain.id],
  );
  const [conv] = await asOwner<{ id: string }>(
    "insert into conversation (brain_id, started_by) values ($1, $2) returning id::text",
    [brain.id, askerId],
    true,
  );
  await asOwner(
    `insert into answer (brain_id, task_id, question, asked_by, found, sensitivity, conversation_id, turn)
     values ($1, $2, $3, $4, false, 1, $5, 1)`,
    [brain.id, task?.id, QUESTION, askerId, conv?.id],
    true,
  );
  const [gap] = await asOwner<{ id: string }>(
    `insert into claim (brain_id, kind, section_code, short, body, origin, task_id, worker, worker_version,
                        sensitivity_stated)
     values ($1, 'gap', 'B', left('Cevap yok: ' || $2, 48), 'Soru Beyin''de cevaplanamadı: ' || $2,
             'worker', $3, 'answerer', 1, 1)
     returning id::text`,
    [brain.id, QUESTION, task?.id],
    true,
  );
  gapId = gap?.id ?? "";
});
afterAll(async () => {
  await founder.end();
  await asker.end();
  await looker.end();
});

const everyone = () =>
  [
    ["the founder", founder],
    ["another person", looker],
    ["the asker", asker],
  ] as const;

describe("B-S6: a gap an Ask left shows its area, never the question", () => {
  it("GET claims/:id gives the neutral line to everyone", async () => {
    for (const [who, h] of everyone()) {
      const reply = await h.call(`/api/brains/${brain.slug}/claims/${gapId}`);
      expect(reply.status, who).toBe(200);
      const sheet = claimSheet.parse(reply.json);
      expect(sheet.claim.short, who).toBe(`Açık soru: ${area}`);
      expect(sheet.claim.body, who).toBe(`${area} alanında yanıtsız bir soru.`);
      expect(reply.text, who).not.toContain("gizli");
    }
  });

  it("the plan line names the gap by its area", async () => {
    for (const [who, h] of everyone()) {
      const reply = await h.call(`/api/research/plan?brain=${brain.slug}`);
      expect(reply.status, who).toBe(200);
      const plan = researchPlanReply.parse(reply.json);
      const line = plan.questions.find((q) => q.key === gapKey(gapId));
      expect(line?.text, who).toBe(`${area} alanında yanıtsız bir soru.`);
      expect(reply.text, who).not.toContain("gizli");
    }
  });

  it("the Map and its search never carry the words; the search finds the neutral line", async () => {
    for (const [who, h] of everyone()) {
      const map = await h.call(`/api/brains/${brain.slug}/map`);
      expect(map.status, who).toBe(200);
      expect(map.text, who).not.toContain("gizli");

      const hit = await h.call(
        `/api/brains/${brain.slug}/map/search?q=${encodeURIComponent("gizli maaş")}`,
      );
      expect(hit.status, who).toBe(200);
      expect(mapSearchReply.parse(hit.json).facts.total, who).toBe(0);

      const found = await h.call(
        `/api/brains/${brain.slug}/map/search?q=${encodeURIComponent("yanıtsız")}`,
      );
      const facts = mapSearchReply.parse(found.json).facts.items;
      expect(
        facts.map((f) => f.id),
        who,
      ).toContain(gapId);
      expect(facts.find((f) => f.id === gapId)?.body, who).toBe(
        `${area} alanında yanıtsız bir soru.`,
      );
    }
  });

  it("the starters name the newest gap by its area", async () => {
    for (const [who, h] of everyone()) {
      const reply = await h.call(`/api/brains/${brain.slug}/starters`);
      expect(reply.status, who).toBe(200);
      const got = startersReply.parse(reply.json);
      const gap = got.starters.find((s) => s.from === "newest_gap");
      expect(gap?.text, who).toBe(`${area} neden eksik?`);
      expect(reply.text, who).not.toContain("gizli");
    }
  });

  it("the research worker still reads the question, from the answer row", async () => {
    const candidates = await founder.data.roundCandidates(brain.id, { limit: 20, gapMaxLevel: 2 });
    expect(candidates.find((c) => c.claimId === gapId)?.text).toBe(QUESTION);
    const texts = await founder.data.roundQuestionTexts(brain.id, [
      { key: gapKey(gapId), kind: "gap", claim_id: gapId },
    ]);
    expect(texts).toEqual([{ key: gapKey(gapId), text: QUESTION }]);
  });

  it("a new gap is written neutral at birth, and research still gets the question", async () => {
    const other = await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Yeni A.Ş.') returning id",
      [unique("ornek-gap-yeni")],
    );
    const brainId = other[0]?.id ?? "";
    const made = await work(founder.pool, (tx) =>
      queueAnswer(
        tx,
        brainId,
        { question: QUESTION, asked_by: askerId, asked_as: { level: 4, sections: ["B"] } },
        "0.10",
      ),
    );
    await work(founder.pool, (tx) =>
      writeAnswer(
        tx,
        brainId,
        { taskId: made.task, worker: "answerer", version: 1, answerId: made.answer },
        {
          known: [],
          thinking: "Bu Beyin'de henüz yok.",
          found: false,
          msTotal: 5,
          oldestFact: null,
        },
        { seen: [], used: [], gap: { section: "B", level: 1 } },
      ),
    );
    const rows = await asOwner<{ id: string; short: string; body: string }>(
      "select id::text, short, body from claim where task_id = $1",
      [made.task],
      true,
    );
    expect(rows.map(({ short, body }) => ({ short, body }))).toEqual([
      { short: `Açık soru: ${area}`, body: `${area} alanında yanıtsız bir soru.` },
    ]);
    const id = rows[0]?.id ?? "";
    const texts = await work(founder.pool, (tx) =>
      inBrain(tx, brainId, () =>
        roundQuestionTexts(tx, brainId, [{ key: gapKey(id), kind: "gap", claim_id: id }]),
      ),
    );
    expect(texts).toEqual([{ key: gapKey(id), text: QUESTION }]);
    const candidates = await work(founder.pool, (tx) =>
      roundCandidates(tx, brainId, { limit: 20, gapMaxLevel: 2 }),
    );
    expect(candidates.find((c) => c.claimId === id)?.text).toBe(QUESTION);
  });
});
