// Task F8 (esad, 14 Dec 2026: "soru sorma doesnt work"): Sor on the live HQ. The live access service is the
// Cloudflare Worker, whose platform (src/platform/worker.ts) had no Ask runner, so every POST ask answered
// 503 model_down and queued nothing. On the Worker the worker loop's container runs the Answerer (the answerer is in
// src/work/handlers.ts), woken by the press wake after the 202. This file asks through the Worker's own platform,
// against a real database, as the HQ page does. Örnek data only.

import { askReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.js";
import { workersSync } from "../../src/cli/workers-sync.js";
import { nodePool } from "../../src/platform/node.js";
import { workerPlatform } from "../../src/platform/worker.js";
import { readResearchConfig } from "../../src/work/research-config.js";
import type { ResearchConfig } from "../../src/work/research-config-text.js";
import { devSettings, ORIGIN } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("ornek-sor")}@example.com`;
const pool = nodePool(ACCESS_URL, () => {});
let h: ReturnType<typeof harness>;
let brain: { id: string; slug: string };
const woken: string[] = [];

/** The Worker's platform, as src/worker-start.ts makes it, on the test's database and with a wake that is counted. */
const onWorker = (extra: { research?: ResearchConfig } = {}) =>
  workerPlatform({
    settings: devSettings(email),
    hyperdrive: { connectionString: "postgres://unused" },
    assets: { fetch: async () => new Response("", { status: 404 }) },
    files: {
      put: async () => ({}),
      createMultipartUpload: () => Promise.reject(new Error("no parts here")),
      resumeMultipartUpload: () => {
        throw new Error("no parts here");
      },
      head: async () => null,
      delete: async () => {},
    },
    log: () => {},
    pool,
    wake: {
      loop: async () => void woken.push("loop"),
      reader: async () => void woken.push("reader"),
    },
    ...extra,
  });

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Soran", role: "founder" });
  // The Answerer's card: POST ask reads its budget.
  expect(await workersSync({ ACCESS_DATABASE_URL: ACCESS_URL }, () => {})).toBe(0);
  const slug = unique("ornek-sor");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Sor Beyni') returning id::text as id",
    [slug],
  );
  brain = { id: rows[0]?.id ?? "", slug };
});

afterAll(async () => {
  await h.end();
  await pool.end();
});

describe("Sor on the Worker", () => {
  it("queues the question for the worker loop's Answerer and wakes the loop", async () => {
    const reply = await buildApp(onWorker()).request(`${ORIGIN}/api/brains/${brain.slug}/ask`, {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin", "content-type": "application/json" },
      body: JSON.stringify({ question: "Örnek sözleşme ne zaman bitiyor?" }),
    });
    expect(reply.status, await reply.clone().text()).toBe(202);
    const queued = askReply.parse(await reply.json());
    const rows = await asOwner<{ worker: string; state: string; brain: string }>(
      "select worker, state, brain_id::text as brain from task where id = $1",
      [queued.task_id],
    );
    expect(rows[0]).toEqual({ worker: "answerer", state: "queued", brain: brain.id });
    // The press wake runs after the reply; on Node (no execution context) it is awaited in the step.
    expect(woken).toContain("loop");
  });
});

// The same day (esad, 14 Dec 2026: "Plan okunamadı; tur başlamaz"): worker-start.ts handed config/research.yaml to
// workerPlatform, which dropped it, so GET research/plan answered 503 research_down and Araştır could not start.
describe("Araştır's plan on the Worker", () => {
  it("reads config/research.yaml as src/worker.ts hands it in", async () => {
    const research = readResearchConfig();
    const base = onWorker({ research });
    expect(base.research).toBe(research);
    const reply = await buildApp(base).request(`${ORIGIN}/api/research/plan?brain=${brain.slug}`);
    expect(reply.status, await reply.clone().text()).toBe(200);
  });
});
