// Contract list 6 (A2-R1, A2-R2, A2-R3) and GET /api/tasks/:id, signed in to the database as hq_access. The tests
// use workers and teams of their own, so the numbers are exact. Names start with "Örnek".

import { agentCardReply, apiError, brainTeamsReply, taskTrace, teamJobsReply } from "@hq/contracts";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Team } from "../../src/teams.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

// Every role that signs in sees money today; the rule is "founder only" here, so the engineer stands for a role
// that may not (as teams-money.test.ts does).
vi.mock("../../src/auth/money-role.js", () => ({
  seesMoney: (role: string) => role === "founder",
}));

const PLAN = unique("ornek-plan");
const READ = unique("ornek-oku");
const KEY = unique("ornek-ekip");
const TIE = unique("ornek-ayni");
const TEAMS: Team[] = [
  {
    key: KEY,
    mark: "OE",
    name: "Örnek ekip",
    line: "Örnek bir şirketi okur.",
    starts_on: ["hand"],
    brains: "all",
    steps: [
      { id: "plan", worker: PLAN, name: "Örnek planlayıcı", line: "Örnek soruları çıkarır." },
      {
        id: "read",
        worker: READ,
        loop: { to: "plan", when: "gaps_left", limit: { light: 1, standard: 2, deep: 4 } },
        gate: { item: "approve", label: "Örnek onay" },
      },
    ],
  },
  {
    key: `${KEY}-t`,
    mark: "OT",
    name: "Örnek aynı an",
    starts_on: ["hand"],
    brains: "all",
    steps: [{ id: "tie", worker: TIE }],
  },
  // Our own Brain's only (no `brains`): a customer's Brain does not have it.
  {
    key: `${KEY}-o`,
    mark: "OO",
    name: "Örnek bizim",
    starts_on: ["hand"],
    steps: [{ id: "tie", worker: TIE }],
  },
];

let founder: string;
let noMoney: string;
let slug: string;
let brainId: string;

async function job(worker: string, state: string, created: string) {
  const rows = await asOwner<{ id: string }>(
    `insert into task (worker, trigger, state, brain_id, created_at, wake_at)
     values ($1, 'hand', $2, $3, $4::timestamptz, $4::timestamptz) returning id::text`,
    [worker, state, brainId, created],
  );
  return rows[0]?.id ?? "";
}

/** A step of a job that waits for a person, since `since`. */
async function waits(root: string, since: string) {
  await asOwner(
    `insert into task (worker, trigger, state, brain_id, parent_id, wait_reason, wait_since, wait_until)
     values ($1, 'hand', 'person', $2, $3, 'approve', $4::timestamptz, $4::timestamptz + interval '7 days')`,
    [READ, brainId, root, since],
  );
}

async function as(email: string, path: string) {
  const h = harness(devSettings(email), { teams: TEAMS });
  try {
    return await h.call(path);
  } finally {
    await h.end();
  }
}

let first: string;
let second: string;
let third: string;

beforeAll(async () => {
  founder = `${unique()}@example.com`;
  noMoney = `${unique()}@example.com`;
  const h = harness(devSettings(founder));
  try {
    await addPerson(h.data, { email: founder, role: "founder" });
    await addPerson(h.data, { email: noMoney, role: "engineer" });
  } finally {
    await h.end();
  }
  slug = unique("ornek-lojistik");
  const brain = await asOwner<{ id: string }>(
    "insert into brain (slug, name, kind, state) values ($1, 'Örnek Lojistik', 'company', 'customer') returning id::text",
    [slug],
  );
  brainId = brain[0]?.id ?? "";
  // Three jobs of the team, oldest first; two of them wait for a person, the older one since 2003-01-02. Their roots
  // are queued, not running: an old running task would be the oldest running one of the shared database
  // (loop-status.test.ts reads it).
  first = await job(PLAN, "done", "2003-01-01T10:00:00.001Z");
  second = await job(PLAN, "queued", "2003-01-02T10:00:00.002Z");
  third = await job(PLAN, "queued", "2003-01-03T10:00:00.003Z");
  await waits(second, "2003-01-02T11:00:00Z");
  await waits(third, "2003-01-03T11:00:00Z");
  await asOwner(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, target, state, cost_usd, ms, claims, reason, at)
     values ($1, 1, $2, $3, 'model', 'read', 'Örnek dosya', 'ok', 0.25, 1200, 3, null, '2003-01-01T10:01:00Z'),
            ($1, 2, $2, $3, 'note', 'stopped', null, 'blocked', 0, null, 0, 'cap', '2003-01-01T10:02:00Z')`,
    [first, brainId, PLAN],
  );
});

describe("A2-R1: GET /api/brains/:slug/teams, the wider team line", () => {
  it("gives the line, the steps as the file writes them, the waiting jobs, the oldest one and the last job", async () => {
    const r = await as(founder, `/api/brains/${slug}/teams`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const team = brainTeamsReply.parse(r.json).teams.find((t) => t.key === KEY);
    expect(team).toMatchObject({
      line: "Örnek bir şirketi okur.",
      waiting: 2,
      oldest_waiting: { job_id: second },
      open_jobs: 2,
    });
    expect(Date.parse(team?.oldest_waiting?.since ?? "")).toBe(Date.parse("2003-01-02T11:00:00Z"));
    expect(Date.parse(team?.last_job_at ?? "")).toBe(Date.parse("2003-01-03T10:00:00.003Z"));
    expect(team?.steps).toEqual([
      {
        id: "plan",
        worker: PLAN,
        planned: false,
        service: null,
        next: null,
        loop: null,
        branch: null,
        gate: null,
        name: "Örnek planlayıcı",
        line: "Örnek soruları çıkarır.",
      },
      {
        id: "read",
        worker: READ,
        planned: false,
        service: null,
        next: null,
        loop: { to: "plan", when: "gaps_left", limit: { light: 1, standard: 2, deep: 4 } },
        branch: null,
        gate: { item: "approve", label: "Örnek onay" },
        name: null,
        line: null,
      },
    ]);
  });
});

describe("A2-R2: GET /api/brains/:slug/teams/:key/jobs", () => {
  it("lists the team's jobs in this Brain, finished ones too, newest first, and pages by before", async () => {
    const r = await as(founder, `/api/brains/${slug}/teams/${KEY}/jobs?limit=2`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const page = teamJobsReply.parse(r.json);
    expect(page.jobs.map((j) => j.id)).toEqual([third, second]);
    expect(page.jobs[1]?.state).toBe("person");
    expect(page.next).not.toBeNull();
    const rest = teamJobsReply.parse(
      (
        await as(
          founder,
          `/api/brains/${slug}/teams/${KEY}/jobs?limit=2&before=${encodeURIComponent(page.next ?? "")}`,
        )
      ).json,
    );
    expect(rest.jobs.map((j) => j.id)).toEqual([first]);
    expect(rest.jobs[0]?.cost_usd).toBe(0.25);
    expect(rest.next).toBeNull();
  });

  it("never loses a job made in the same moment as a page's last, or a microsecond before it", async () => {
    const made = [
      await job(TIE, "done", "2004-01-01T10:00:00.123456Z"),
      await job(TIE, "done", "2004-01-01T10:00:00.123456Z"),
      await job(TIE, "done", "2004-01-01T10:00:00.123456Z"),
      await job(TIE, "done", "2004-01-01T10:00:00.1232Z"),
    ];
    const seen: string[] = [];
    let query = "limit=1";
    for (let i = 0; i < 6; i++) {
      const r = await as(founder, `/api/brains/${slug}/teams/${KEY}-t/jobs?${query}`);
      expect(r.status, JSON.stringify(r.json)).toBe(200);
      const page = teamJobsReply.parse(r.json);
      seen.push(...page.jobs.map((j) => j.id));
      if (page.next === null) break;
      query = `limit=1&before=${encodeURIComponent(page.next)}&before_id=${page.next_id}`;
    }
    expect(seen).toHaveLength(4);
    expect(new Set(seen)).toEqual(new Set(made));
    // The one a microsecond older comes last.
    expect(seen[3]).toBe(made[3]);
  });

  it("a team this Brain does not have is 404, as the team list leaves it out", async () => {
    const r = await as(founder, `/api/brains/${slug}/teams/${KEY}-o/jobs`);
    expect(r.status).toBe(404);
  });

  it("hides money from a role that does not see it", async () => {
    const r = await as(noMoney, `/api/brains/${slug}/teams/${KEY}/jobs?limit=50`);
    expect(r.status).toBe(200);
    expect(teamJobsReply.parse(r.json).jobs.every((j) => j.cost_usd === null)).toBe(true);
  });

  it("an unknown team or Brain is 404, a bad page 400", async () => {
    for (const path of [
      `/api/brains/${slug}/teams/ornek-yok/jobs`,
      `/api/brains/ornek-yok-boyle-beyin/teams/${KEY}/jobs`,
    ]) {
      const r = await as(founder, path);
      expect(r.status).toBe(404);
      expect(apiError.parse(r.json).error).toBe("not_found");
    }
    expect((await as(founder, `/api/brains/${slug}/teams/${KEY}/jobs?limit=0`)).status).toBe(400);
    expect((await as(founder, `/api/brains/${slug}/teams/${KEY}/jobs?before=dun`)).status).toBe(
      400,
    );
  });
});

describe("GET /api/tasks/:id", () => {
  it("gives the task and its log lines in order, with the station, the stop and its reason", async () => {
    const r = await as(founder, `/api/tasks/${first}`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const { task } = taskTrace.parse(r.json);
    expect(task).toMatchObject({ id: first, worker: PLAN, state: "done", brain: { slug } });
    expect(task.steps.map((s) => [s.n, s.station, s.verb, s.state, s.reason, s.cost_usd])).toEqual([
      [1, "plan", "read", "ok", null, 0.25],
      [2, "plan", "stopped", "blocked", "cap", 0],
    ]);
    expect(task.steps[0]).toMatchObject({ target: "Örnek dosya", ms: 1200, claims: 3 });
  });

  it("hides money from a role that does not see it; an unknown task is 404", async () => {
    const r = await as(noMoney, `/api/tasks/${first}`);
    expect(taskTrace.parse(r.json).task.steps.every((s) => s.cost_usd === null)).toBe(true);
    for (const id of ["00000000-0000-4000-8000-000000000000", "yok"]) {
      expect((await as(founder, `/api/tasks/${id}`)).status).toBe(404);
    }
  });
});

describe("A2-R3: GET /api/workers/:worker/card", () => {
  it("gives the current card's plain fields; the cap only to a role that sees money", async () => {
    await asOwner(
      "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
      [
        READ,
        JSON.stringify({
          worker: READ,
          name: "Örnek Okuyucu",
          does: "Örnek dosyayı okur.",
          reads: ["record", "passage"],
          writes: ["claim"],
          tools: ["get_text"],
          budget: { usd: 0.5, tool_calls: 4, seconds: 300 },
        }),
      ],
    );
    const r = await as(founder, `/api/workers/${READ}/card`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(agentCardReply.parse(r.json).card).toEqual({
      worker: READ,
      name: "Örnek Okuyucu",
      does: "Örnek dosyayı okur.",
      reads: ["record", "passage"],
      writes: ["claim"],
      cap_usd: 0.5,
      tools: ["get_text"],
    });
    expect(
      agentCardReply.parse((await as(noMoney, `/api/workers/${READ}/card`)).json).card.cap_usd,
    ).toBe(null);
    const none = await as(founder, `/api/workers/${unique("ornek-yok")}/card`);
    expect(none.status).toBe(404);
  });
});
