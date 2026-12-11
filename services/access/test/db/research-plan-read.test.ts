// The plan line's read (task R3.2) against a real database: GET /api/research/plan gives each depth's questions from
// config/research.yaml and its cap from the budget rows, and the questions a round would take, in its order.

import { apiError, researchPlanReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readResearchConfig } from "../../src/work/research-config.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email), { research: readResearchConfig() });
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

async function made(kind: "company" | "sector") {
  const name = `Örnek Plan ${unique("p")}`;
  const reply = await h.call("/api/brains", { method: "POST", body: { name, kind } });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return (reply.json as { brain: { slug: string; id: string } }).brain;
}

describe("GET /api/research/plan", () => {
  it("gives each depth's questions from config and its cap from the budget rows", async () => {
    const reply = await h.call("/api/research/plan");
    expect(reply.status).toBe(200);
    const plan = researchPlanReply.parse(reply.json);
    const config = readResearchConfig();
    const caps = await asOwner<{ scope: string; usd: string }>(
      "select scope, usd::text from budget where scope like 'run:%'",
    );
    for (const d of ["light", "standard", "deep"] as const) {
      expect(plan.depths[d].questions).toBe(config.depths[d].questions);
      expect(plan.depths[d].passes).toBe(config.depths[d].passes);
      expect(plan.depths[d].cap_usd).toBe(Number(caps.find((c) => c.scope === `run:${d}`)?.usd));
    }
    // A new company: the questions of its kind, outside sections only we see, at most the deepest depth's count.
    const ours = await asOwner<{ code: string }>(
      "select code from section where brain_kind = 'company' and us_only",
    );
    expect(plan.questions.length).toBeGreaterThan(0);
    expect(plan.questions.length).toBeLessThanOrEqual(config.depths.deep.questions);
    for (const q of plan.questions) {
      expect(ours.map((o) => o.code)).not.toContain(q.area);
      expect(q.area_name.length).toBeGreaterThan(0);
    }
  });

  it("a cap changed in the budget is what the read says, with no code change", async () => {
    const [was] = await asOwner<{ usd: string }>(
      "select usd::text from budget where scope = 'run:light'",
    );
    try {
      await asOwner("update budget set usd = 5.5 where scope = 'run:light'");
      const plan = researchPlanReply.parse((await h.call("/api/research/plan")).json);
      expect(plan.depths.light.cap_usd).toBe(5.5);
    } finally {
      await asOwner("update budget set usd = $1::numeric where scope = 'run:light'", [was?.usd]);
    }
  });

  it("for a Brain: its own open questions, an answered one left out", async () => {
    const brain = await made("company");
    const before = researchPlanReply.parse(
      (await h.call(`/api/research/plan?brain=${brain.slug}`)).json,
    );
    const first = before.questions[0];
    expect(first).toBeDefined();
    await asOwner(
      `insert into claim (brain_id, kind, section_code, question_code, short, body, origin, state, sensitivity)
       select b.id, 'fact', $2, $3, 'Örnek', 'Örnek cümle.', 'hand', 'live', 1 from brain b where b.slug = $1`,
      [brain.slug, first?.area, first?.key],
      true,
    );
    const after = researchPlanReply.parse(
      (await h.call(`/api/research/plan?brain=${brain.slug}`)).json,
    );
    expect(after.questions.map((q) => q.key)).not.toContain(first?.key);
  });

  it("shows a gap an Ask left by the gap's own words, never the asker's question", async () => {
    const brain = await made("company");
    const [task] = await asOwner<{ id: string }>(
      `insert into task (brain_id, worker, kind, trigger, state)
       values ($1, 'answerer', 'ask', 'ask', 'done') returning id::text`,
      [brain.id],
      true,
    );
    await asOwner(
      `insert into answer (brain_id, task_id, question, found, sensitivity)
       values ($1, $2, 'Örnek gizli soru, yalnız soranın?', false, 1)`,
      [brain.id, task?.id],
      true,
    );
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, state, task_id, sensitivity_stated)
       values ($1, 'gap', 'B', 'Örnek boşluk', 'Örnek eksik bilgi: müşteri sayısı.', 'hand', 'live', $2, 1)`,
      [brain.id, task?.id],
      true,
    );
    const plan = researchPlanReply.parse(
      (await h.call(`/api/research/plan?brain=${brain.slug}`)).json,
    );
    const texts = plan.questions.map((q) => q.text);
    expect(texts).toContain("Örnek eksik bilgi: müşteri sayısı.");
    expect(texts.some((t) => t.includes("gizli"))).toBe(false);
  });

  it("404 for a sector Brain or a slug no Brain has; 503 where the config is not given", async () => {
    const sector = await made("sector");
    expect((await h.call(`/api/research/plan?brain=${sector.slug}`)).status).toBe(404);
    expect((await h.call("/api/research/plan?brain=ornek-yok-boyle")).status).toBe(404);
    expect((await h.call("/api/research/plan?brain=Not%20a%20slug")).status).toBe(404);
    const bare = harness(devSettings(email));
    try {
      const down = await bare.call("/api/research/plan");
      expect(down.status).toBe(503);
      expect(apiError.parse(down.json).error).toBe("research_down");
    } finally {
      await bare.end();
    }
  });

  it("POST research keeps the ticked questions on the round's task", async () => {
    const brain = await made("company");
    const started = await h.call(`/api/brains/${brain.slug}/research`, {
      method: "POST",
      body: { depth: "light", only: ["I1", "B2"] },
    });
    expect(started.status, JSON.stringify(started.json)).toBe(202);
    const [task] = await asOwner<{ input: unknown }>("select input from task where id = $1", [
      (started.json as { task_id: string }).task_id,
    ]);
    expect(task?.input).toMatchObject({ depth: "light", only: ["I1", "B2"] });
    const bad = await h.call(`/api/brains/${brain.slug}/research`, {
      method: "POST",
      body: { depth: "light", only: ["drop table"] },
    });
    expect(bad.status).toBe(400);
  });
});
