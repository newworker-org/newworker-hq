// Contract line F7.2 (his yes of 14 Dec 2026, 2:09 PM): a job's cost beside its one cap ("0,77 / 2 $"), signed in to
// the database as hq_access. Only a research round has one cap for the whole job: its root's budget_usd. Names start
// with "Örnek".

import { jobReply, teamJobsReply } from "@hq/contracts";
import { beforeAll, describe, expect, it } from "vitest";
import { jobView } from "../../src/routes/jobs.js";
import type { Team } from "../../src/teams.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const KEY = unique("ornek-ekip");
const MEET = unique("ornek-toplanti");
const TEAMS: Team[] = [
  {
    key: KEY,
    mark: "OA",
    name: "Örnek araştırma",
    starts_on: ["hand"],
    brains: "all",
    steps: [{ id: "plan", worker: "research-plan" }],
  },
];

let founder: string;
let brain: { id: string; slug: string };
let round: string;
let meeting: string;

async function task(o: {
  worker: string;
  kind: string;
  budget: number | null;
  parent?: string;
  state?: string;
}) {
  const rows = await asOwner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, state, budget_usd, parent_id)
     values ($1, $2, $3, 'hand', $4, $5, $6) returning id::text`,
    [brain.id, o.worker, o.kind, o.state ?? "running", o.budget, o.parent ?? null],
  );
  return rows[0]?.id ?? "";
}

async function cost(taskId: string, worker: string, usd: number) {
  await asOwner(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, state, cost_usd)
     values ($1, (select coalesce(max(n), 0) + 1 from run_step where task_id = $1), $2, $3, 'model', 'read', 'ok', $4)`,
    [taskId, brain.id, worker, usd],
  );
}

async function as(path: string) {
  const h = harness(devSettings(founder), { teams: TEAMS });
  try {
    return await h.call(path);
  } finally {
    await h.end();
  }
}

beforeAll(async () => {
  founder = `${unique()}@example.com`;
  const h = harness(devSettings(founder));
  try {
    await addPerson(h.data, { email: founder, role: "founder" });
  } finally {
    await h.end();
  }
  const slug = unique("ornek-beyin");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (slug, name, kind, state) values ($1, 'Örnek Lojistik', 'company', 'customer') returning id::text",
    [slug],
  );
  brain = { id: rows[0]?.id ?? "", slug };
  // A round of cap 2 $: the root spent 0,12, two tasks under it 0,40 and 0,25.
  round = await task({ worker: "research-plan", kind: "research", budget: 2 });
  await cost(round, "research-plan", 0.12);
  for (const usd of [0.4, 0.25]) {
    const child = await task({
      worker: "fetcher",
      kind: "research",
      budget: 0.5,
      parent: round,
      state: "done",
    });
    await cost(child, "fetcher", usd);
  }
  // A meeting's job: its steps keep caps of their own, and no cap holds the whole job.
  meeting = await task({ worker: MEET, kind: "manual", budget: 1 });
  await cost(meeting, MEET, 0.3);
});

describe("GET /api/jobs/:id: the job's cost beside its one cap", () => {
  it("a research round: its root's budget_usd, beside what the whole round cost", async () => {
    const r = await as(`/api/jobs/${round}`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const job = jobReply.parse(r.json).job;
    expect(job.cost_usd).toBeCloseTo(0.77, 6);
    expect(job.cap_usd).toBe(2);
  });

  it("any other job: no one cap (null), its cost as before", async () => {
    const job = jobReply.parse((await as(`/api/jobs/${meeting}`)).json).job;
    expect(job.cost_usd).toBeCloseTo(0.3, 6);
    expect(job.cap_usd).toBeNull();
  });

  it("the team window's list carries it too", async () => {
    const r = await as(`/api/brains/${brain.slug}/teams/${KEY}/jobs`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const line = teamJobsReply.parse(r.json).jobs.find((j) => j.id === round);
    expect(line?.cap_usd).toBe(2);
  });

  it("a role that may not see money gets null, as for the cost", async () => {
    const h = harness(devSettings(founder), { teams: TEAMS });
    try {
      const row = await h.data.jobs.read(round);
      expect(row).not.toBeNull();
      if (row) {
        const view = jobView(row, false);
        expect(view.cost_usd).toBeNull();
        expect(view.cap_usd).toBeNull();
      }
    } finally {
      await h.end();
    }
  });
});
