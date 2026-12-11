// Contract list 7, lines 6 to 9 (jobs and teams), signed in to the database as hq_access: a drop's fact counts, a
// step's count, a job's subject, and one team's jobs across every Brain (founders and engineers only). The tests use
// workers and teams of their own, so the numbers are exact. Names start with "Örnek".

import { randomUUID } from "node:crypto";
import { apiError, jobReply, teamJobsReply } from "@hq/contracts";
import { beforeAll, describe, expect, it } from "vitest";
import type { Team } from "../../src/teams.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const PLAN = unique("ornek-plan");
const KEY = unique("ornek-ekip");
const TEAMS: Team[] = [
  {
    key: KEY,
    mark: "OE",
    name: "Örnek ekip",
    starts_on: ["hand"],
    brains: "all",
    steps: [{ id: "plan", worker: PLAN }],
  },
  // Our own Brain's only (no `brains`): a company Brain does not have it.
  {
    key: `${KEY}-o`,
    mark: "OO",
    name: "Örnek bizim",
    starts_on: ["hand"],
    steps: [{ id: "plan", worker: PLAN }],
  },
];

let founder: string;
let engineer: string;
let customer: string;
let guest: string;
let brainA: { id: string; slug: string };
let brainB: { id: string; slug: string };

async function brain(name: string, legal: string | null) {
  const slug = unique("ornek-beyin");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (slug, name, kind, state) values ($1, $2, 'company', 'customer') returning id::text",
    [slug, name],
  );
  const id = rows[0]?.id ?? "";
  if (legal !== null) {
    await asOwner(
      `update brain set identity_state = 'confirmed', domain = 'ornek.example', unit = 'company',
              identity_at = now(), identity_by = (select id from person limit 1),
              legal_name = $2, legal_read_at = 'https://ornek.example/hakkimizda'
        where id = $1`,
      [id, legal],
    );
  }
  return { id, slug };
}

async function root(
  brainId: string,
  worker: string,
  kind: string,
  created: string,
  input: Record<string, unknown> = {},
) {
  const rows = await asOwner<{ id: string }>(
    `insert into task (worker, kind, trigger, state, brain_id, input, created_at)
     values ($1, $2, 'hand', 'done', $3, $4::jsonb, $5::timestamptz) returning id::text`,
    [worker, kind, brainId, JSON.stringify(input), created],
  );
  return rows[0]?.id ?? "";
}

async function as(email: string, path: string, headers: Record<string, string> = {}) {
  const h = harness(devSettings(email), { teams: TEAMS });
  try {
    return await h.call(path, { headers });
  } finally {
    await h.end();
  }
}

let jobA: string;
let jobB: string;
let meetingJob: string;
let dropJob: string;
let stepWithFacts: string;
let stepWithout: string;

beforeAll(async () => {
  founder = `${unique()}@example.com`;
  engineer = `${unique()}@example.com`;
  customer = `${unique()}@example.com`;
  guest = `${unique()}@example.com`;
  const h = harness(devSettings(founder));
  try {
    await addPerson(h.data, { email: founder, role: "founder" });
    await addPerson(h.data, { email: engineer, role: "engineer" });
    await addPerson(h.data, { email: guest, role: "guest" });
  } finally {
    await h.end();
  }
  brainA = await brain("Örnek Lojistik", null);
  brainB = await brain("Örnek Yapı", "Örnek Yapı Anonim Şirketi");
  // A customer of Brain A: a person of role customer and a member row in Brain A.
  const person = await asOwner<{ id: string }>(
    "insert into person (email, name, role) values ($1, 'Örnek Müşteri', 'customer') returning id::text",
    [customer],
  );
  await asOwner("insert into member (brain_id, person_id, role) values ($1, $2, 'owner')", [
    brainA.id,
    person[0]?.id ?? "",
  ]);

  // A research round in each Brain, by the team's worker.
  jobA = await root(brainA.id, PLAN, "research", "2005-01-01T10:00:00Z", { depth: "light" });
  jobB = await root(brainB.id, PLAN, "research", "2005-01-02T10:00:00Z", { depth: "light" });
  // Two steps of job B: one wrote three facts over two log lines, the other none.
  const steps = await asOwner<{ id: string }>(
    `insert into task (worker, kind, trigger, state, brain_id, parent_id)
     values ($1, 'research', 'hand', 'done', $2, $3), ($1, 'research', 'hand', 'done', $2, $3)
     returning id::text`,
    [PLAN, brainB.id, jobB],
  );
  stepWithFacts = steps[0]?.id ?? "";
  stepWithout = steps[1]?.id ?? "";
  await asOwner(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, state, claims, at)
     values ($1, 1, $3, $4, 'model', 'read', 'ok', 2, '2005-01-02T10:01:00Z'),
            ($1, 2, $3, $4, 'model', 'wrote', 'ok', 1, '2005-01-02T10:02:00Z'),
            ($2, 1, $3, $4, 'tool', 'fetched', 'ok', 0, '2005-01-02T10:03:00Z')`,
    [stepWithFacts, stepWithout, brainB.id, PLAN],
  );

  // A meeting's job in Brain B: its input names the meeting's record.
  const record = await asOwner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, sensitivity)
     values ($1, 'meeting', 'typed', 'Örnek haftalık toplantı', 2) returning id::text`,
    [brainB.id],
    true,
  );
  meetingJob = await root(brainB.id, unique("ornek-toplanti"), "manual", "2005-01-03T10:00:00Z", {
    record_id: record[0]?.id,
  });

  // A drop in Brain B with its counts: 4 files sent, 5 facts live, 2 waiting in Bekleyen.
  const batch = randomUUID();
  await asOwner("insert into batch (id, brain_id) values ($1, $2)", [batch, brainB.id], true);
  for (const [key, n] of [
    ["upload:sent", 4],
    ["facts:live", 5],
    ["facts:proposed", 2],
  ] as const) {
    await asOwner(
      "insert into tally_delta (brain_id, batch_id, key, n) values ($1, $2, $3, $4)",
      [brainB.id, batch, key, n],
      true,
    );
  }
  const drop = await asOwner<{ id: string }>(
    "select id::text from task where dedupe = 'upload:' || $1::text",
    [batch],
  );
  dropJob =
    drop[0]?.id ??
    (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, input, state, dedupe, result_kind, result_id)
         values ($1, 'upload', 'upload', 'hand', jsonb_build_object('batch_id', $2::text), 'done',
                 'upload:' || $2::text, 'batch', $2::uuid) returning id::text`,
        [brainB.id, batch],
      )
    )[0]?.id ??
    "";
});

describe("line 6: a drop's fact counts", () => {
  it("gives facts_added and facts_waiting from the drop's facts:live and facts:proposed", async () => {
    const r = await as(founder, `/api/jobs/${dropJob}`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const job = jobReply.parse(r.json).job;
    expect(job.upload).toMatchObject({ files: 4, facts_added: 5, facts_waiting: 2 });
    expect(job.subject).toEqual({ kind: "drop", name: null, files: 4 });
  });
});

describe("line 7: a step's count", () => {
  it("gives the facts a step wrote as count and unit bilgi, and nothing for a step whose log holds none", async () => {
    const r = await as(founder, `/api/jobs/${jobB}`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const steps = jobReply.parse(r.json).job.steps;
    const withFacts = steps.find((s) => s.id === stepWithFacts);
    const without = steps.find((s) => s.id === stepWithout);
    expect(withFacts?.last).toMatchObject({ verb: "wrote", count: 3, unit: "bilgi" });
    expect(without?.last?.verb).toBe("fetched");
    expect(without?.last).not.toHaveProperty("count");
    expect(without?.last).not.toHaveProperty("unit");
  });
});

describe("line 8: a job's subject", () => {
  it("names a research round's company by its legal name, else the Brain's name", async () => {
    const b = jobReply.parse((await as(founder, `/api/jobs/${jobB}`)).json).job;
    expect(b.subject).toEqual({ kind: "company", name: "Örnek Yapı Anonim Şirketi", files: null });
    const a = jobReply.parse((await as(founder, `/api/jobs/${jobA}`)).json).job;
    expect(a.subject).toEqual({ kind: "company", name: "Örnek Lojistik", files: null });
  });

  it("names a meeting by its record's title, read in the job's own Brain", async () => {
    const job = jobReply.parse((await as(founder, `/api/jobs/${meetingJob}`)).json).job;
    expect(job.subject).toEqual({ kind: "meeting", name: "Örnek haftalık toplantı", files: null });
  });
});

describe("line 9: GET /api/teams/:key/jobs, one team's jobs across Brains", () => {
  it("lists the team's jobs in every Brain, newest first, paged, with their subjects", async () => {
    const r = await as(founder, `/api/teams/${KEY}/jobs?limit=1`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const page = teamJobsReply.parse(r.json);
    expect(page.jobs.map((j) => j.id)).toEqual([jobB]);
    expect(page.jobs[0]?.brain?.slug).toBe(brainB.slug);
    expect(page.jobs[0]?.subject?.name).toBe("Örnek Yapı Anonim Şirketi");
    expect(page.next).not.toBeNull();
    const rest = teamJobsReply.parse(
      (
        await as(
          engineer,
          `/api/teams/${KEY}/jobs?limit=1&before=${encodeURIComponent(page.next ?? "")}&before_id=${page.next_id}`,
        )
      ).json,
    );
    expect(rest.jobs.map((j) => j.id)).toEqual([jobA]);
    expect(rest.jobs[0]?.brain?.slug).toBe(brainA.slug);
    expect(rest.next).toBeNull();
  });

  it("keeps a team to the Brains it has: our own Brain's team shows no company Brain's job", async () => {
    const r = await as(founder, `/api/teams/${KEY}-o/jobs`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const ids = teamJobsReply.parse(r.json).jobs.map((j) => j.id);
    expect(ids).not.toContain(jobA);
    expect(ids).not.toContain(jobB);
  });

  it("gives a customer of Brain A nothing of Brain B, and a guest nothing", async () => {
    for (const who of [customer, guest]) {
      const r = await as(who, `/api/teams/${KEY}/jobs`);
      expect(r.status).toBe(403);
      apiError.parse(r.json);
      const text = JSON.stringify(r.json);
      for (const id of [jobA, jobB, brainB.slug, "Örnek Yapı"]) expect(text).not.toContain(id);
    }
  });

  it("gives one of us looking as a customer (Onlar) nothing either", async () => {
    for (const view of ["owner", "member"]) {
      const r = await as(founder, `/api/teams/${KEY}/jobs`, { "x-hq-view": view });
      expect(r.status).toBe(403);
      expect(JSON.stringify(r.json)).not.toContain(jobB);
    }
  });

  it("answers 404 for a team that does not exist and 400 for a bad page", async () => {
    expect((await as(founder, `/api/teams/${unique("yok")}/jobs`)).status).toBe(404);
    expect((await as(founder, `/api/teams/${KEY}/jobs?before_id=${jobA}`)).status).toBe(400);
  });
});
