// GET /api/teams and GET /api/teams/:team/tasks, signed in to the database as hq_access.
// The tests use a team of their own, whose workers no other test uses, so counts are exact.

import { apiError, brainTeamsReply, teamsReply, teamTasksReply } from "@hq/contracts";
import pg from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import { TEAM_COUNTS_SQL, teamCounts } from "../../src/data/teams.js";
import type { Team } from "../../src/teams.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const WORKER_A = unique("ornek-wa");
const WORKER_B = unique("ornek-wb");
const WORKER_C = unique("ornek-wc");
const WORKER_D = unique("ornek-wd");
const KEY = unique("ornek-ekip");
const step = (worker: string) => ({ id: worker, worker });
const TEAMS: Team[] = [
  {
    key: KEY,
    mark: "OE",
    name: "Örnek ekip",
    starts_on: ["hand"],
    steps: [step(WORKER_A), step(WORKER_B)],
  },
  // A worker in two teams counts in both.
  {
    key: `${KEY}-b`,
    mark: "OB",
    name: "Örnek ikinci",
    starts_on: ["hand"],
    steps: [step(WORKER_B)],
  },
  {
    key: `${KEY}-c`,
    mark: "OC",
    name: "Örnek üçüncü",
    starts_on: ["hand"],
    steps: [step(WORKER_C)],
  },
  {
    key: `${KEY}-d`,
    mark: "OD",
    name: "Örnek dördüncü",
    starts_on: ["hand"],
    steps: [step(WORKER_D)],
  },
];

let brainSlug: string;
const ids: string[] = [];

async function task(worker: string, state: string, created: string, brainId: string | null) {
  const rows = await asOwner<{ id: string }>(
    `insert into task (worker, trigger, state, brain_id, created_at, wake_at)
     values ($1, 'hand', $2, $3, $4::timestamptz, $4::timestamptz) returning id`,
    [worker, state, brainId, created],
  );
  const id = rows[0]?.id ?? "";
  ids.push(id);
  return id;
}

async function as(email: string, path: string) {
  const h = harness(devSettings(email), { teams: TEAMS });
  try {
    return await h.call(path);
  } finally {
    await h.end();
  }
}

let founder: string;
let engineer: string;

beforeAll(async () => {
  founder = `${unique()}@example.com`;
  engineer = `${unique()}@example.com`;
  const h = harness(devSettings(founder));
  try {
    await addPerson(h.data, { email: founder, role: "founder" });
    await addPerson(h.data, { email: engineer, role: "engineer" });
  } finally {
    await h.end();
  }
  brainSlug = unique("ornek-sirket");
  const brain = await asOwner<{ id: string }>(
    "insert into brain (slug, name, kind, state) values ($1, 'Örnek Şirket', 'company', 'target') returning id",
    [brainSlug],
  );
  const brainId = brain[0]?.id ?? "";
  // Worker A: running, queued and waiting (a record-service follow-up) are all working; 1 stopped, 1 done.
  // Worker B: 1 running, 1 failed.
  await task(WORKER_A, "running", "2002-03-01T10:00:00.001Z", brainId);
  await task(WORKER_A, "queued", "2002-03-02T10:00:00.002Z", null);
  await task(WORKER_A, "waiting", "2002-03-03T10:00:00.003Z", brainId);
  await task(WORKER_A, "stopped", "2002-03-04T10:00:00.004Z", brainId);
  const done = await task(WORKER_A, "done", "2002-03-05T10:00:00.005Z", brainId);
  await task(WORKER_B, "running", "2002-03-06T10:00:00.006Z", brainId);
  await task(WORKER_B, "failed", "2002-03-07T10:00:00.007Z", brainId);
  await asOwner(
    `insert into run_step (task_id, n, worker, kind, verb, cost_usd, at)
     values ($1, 1, $2, 'model', 'read', 0.5, '2002-03-05T10:01:00Z'),
            ($1, 2, $2, 'model', 'read', 0.25, '2002-03-05T10:02:00Z')`,
    [done, WORKER_A],
  );
});

describe("GET /api/teams", () => {
  it("signed out: 401", async () => {
    const none = harness({ env: "development", access: null, devSignInEmail: null, robot: null });
    try {
      expect((await none.call("/api/teams")).status).toBe(401);
    } finally {
      await none.end();
    }
  });

  it("counts working (queued, running and waiting for the loop), waiting for a person and stopped; a worker in two teams counts in both", async () => {
    const reply = await as(founder, "/api/teams");
    expect(reply.status).toBe(200);
    const { teams } = teamsReply.parse(reply.json);
    expect(teams.map((t) => t.key)).toEqual(TEAMS.map((t) => t.key));
    expect(teams[0]).toEqual({
      key: KEY,
      mark: "OE",
      name: "Örnek ekip",
      working: 4,
      waiting_for_person: 0,
      stopped: 1,
      running: 0,
      queued: 2,
    });
    expect(teams[1]).toMatchObject({ working: 1, waiting_for_person: 0, stopped: 0 });
  });

  it("a task with an open item in Bekleyen waits for a person", async () => {
    const id = await task(WORKER_C, "done", "2002-03-08T10:00:00.008Z", null);
    await asOwner("insert into queue_item (kind, title, task_id) values ('approve', 'Örnek', $1)", [
      id,
    ]);
    const { teams } = teamsReply.parse((await as(founder, "/api/teams")).json);
    expect(teams[2]?.waiting_for_person).toBe(1);
  });
});

describe("GET /api/teams/:team/tasks", () => {
  const list = async (query = "", email = founder, team = KEY) => {
    const reply = await as(email, `/api/teams/${team}/tasks${query}`);
    return { status: reply.status, json: reply.json };
  };

  it("an unknown team is 404", async () => {
    expect((await list("", founder, "nowhere")).status).toBe(404);
  });

  it("lists newest first in the shape of the contract, with the Brain and the cost", async () => {
    const { status, json } = await list();
    expect(status).toBe(200);
    const body = teamTasksReply.parse(json);
    expect(body.next).toBeNull();
    expect(body.tasks.map((t) => t.state)).toEqual([
      "failed", // worker B, 7 March
      "running",
      "done",
      "stopped",
      "waiting",
      "queued",
      "running",
    ]);
    const done = body.tasks.find((t) => t.state === "done");
    expect(done?.cost_usd).toBe(0.75);
    expect(done?.ended_at).toBe("2002-03-05T10:02:00.000Z");
    expect(done?.brain).toEqual({ slug: brainSlug, name: "Örnek Şirket" });
    expect(
      body.tasks.find((t) => t.state === "running" && t.started_at.startsWith("2002-03-06"))
        ?.ended_at,
    ).toBeNull();
    expect(body.tasks.find((t) => t.state === "queued")?.brain).toBeNull();
  });

  it("an engineer sees money too", async () => {
    const body = teamTasksReply.parse((await list("", engineer)).json);
    expect(body.tasks.find((t) => t.state === "done")?.cost_usd).toBe(0.75);
  });

  it("pages with limit and before, no task twice and none missed", async () => {
    const first = teamTasksReply.parse((await list("?limit=3")).json);
    expect(first.tasks).toHaveLength(3);
    expect(first.next).toBe(first.tasks[2]?.started_at);
    const second = teamTasksReply.parse((await list(`?limit=3&before=${first.next}`)).json);
    const third = teamTasksReply.parse((await list(`?limit=3&before=${second.next}`)).json);
    expect(third.next).toBeNull();
    const all = [...first.tasks, ...second.tasks, ...third.tasks].map((t) => t.id);
    expect(new Set(all).size).toBe(7);
  });

  it("never cuts a page inside tasks made in one millisecond", async () => {
    const at = (ms: string) => `2002-04-01T10:00:00.${ms}Z`;
    await task(WORKER_D, "done", at("020"), null);
    const group = [1, 2, 3, 4].map(() => task(WORKER_D, "done", at("010"), null));
    await Promise.all(group);
    await task(WORKER_D, "done", at("005"), null);
    const walk = async (limit: number) => {
      const seen: string[] = [];
      let before = "";
      for (let i = 0; i < 10; i++) {
        const body = teamTasksReply.parse(
          (await list(`?limit=${limit}${before}`, founder, `${KEY}-d`)).json,
        );
        seen.push(...body.tasks.map((t) => t.id));
        if (body.next === null) break;
        before = `&before=${body.next}`;
      }
      return seen;
    };
    for (const limit of [2, 3, 4, 6]) {
      const seen = await walk(limit);
      expect(seen, `limit ${limit}`).toHaveLength(6);
      expect(new Set(seen).size, `limit ${limit}`).toBe(6);
    }
    // All of a page in one millisecond: the whole group comes, longer than the limit.
    const first = teamTasksReply.parse(
      (await list(`?limit=2&before=${at("020")}`, founder, `${KEY}-d`)).json,
    );
    expect(first.tasks).toHaveLength(4);
    expect(first.next).toBe(at("010"));
  });

  it("filters by a state, or by one of the three counts", async () => {
    const running = teamTasksReply.parse((await list("?state=running")).json);
    expect(running.tasks.map((t) => t.state)).toEqual(["running", "running"]);
    const working = teamTasksReply.parse((await list("?state=working")).json);
    expect(working.tasks).toHaveLength(4);
    expect(working.tasks.map((t) => t.state)).toContain("waiting");
    const person = teamTasksReply.parse((await list("?state=waiting_for_person")).json);
    expect(person.tasks).toHaveLength(0);
    const stopped = teamTasksReply.parse((await list("?state=stopped")).json);
    expect(stopped.tasks).toHaveLength(1);
  });

  it("refuses a state that does not exist, a bad moment and a bad limit", async () => {
    expect((await list("?state=sleeping")).status).toBe(400);
    expect((await list("?before=yesterday")).status).toBe(400);
    expect((await list("?limit=0")).status).toBe(400);
    expect((await list("?limit=51")).status).toBe(400);
  });
});

describe("running and queued", () => {
  const WORKER_E = unique("ornek-we");
  const TEAM_E: Team[] = [
    {
      key: `${KEY}-e`,
      mark: "OF",
      name: "Örnek beşinci",
      starts_on: ["hand"],
      steps: [step(WORKER_E)],
    },
  ];
  const lease = (worker: string, state: string, leaseSql: string) =>
    asOwner<{ id: string }>(
      `insert into task (worker, trigger, state, lease_until) values ($1, 'hand', $2, ${leaseSql}) returning id`,
      [worker, state],
    );

  it("a running task with a live lease and an open item waits for the person only, never twice", async () => {
    const WORKER_F = unique("ornek-wf");
    const live = await lease(WORKER_F, "running", "now() + interval '1 hour'");
    await asOwner("insert into queue_item (kind, title, task_id) values ('approve', 'Örnek', $1)", [
      live[0]?.id ?? "",
    ]);
    await lease(WORKER_F, "running", "now() + interval '1 hour'");
    const h = harness(devSettings(founder), {
      teams: [
        {
          key: unique("ornek-ekip"),
          mark: "OG",
          name: "Örnek altıncı",
          starts_on: ["hand"],
          steps: [step(WORKER_F)],
        },
      ],
    });
    try {
      const { teams } = teamsReply.parse((await h.call("/api/teams")).json);
      expect(teams[0]).toMatchObject({ working: 1, waiting_for_person: 1, running: 1, queued: 0 });
    } finally {
      await h.end();
    }
  });

  it("with 10,000 finished tasks and 50 open ones: one statement, and only the open ones are read", async () => {
    const WORKER_G = unique("ornek-wg");
    await asOwner(
      `insert into task (worker, trigger, state) select $1, 'hand', case when g % 2 = 0 then 'done' else 'failed' end
         from generate_series(1, 10000) g`,
      [WORKER_G],
    );
    const open = await asOwner<{ id: string }>(
      `insert into task (worker, trigger, state, lease_until)
       select $1, 'hand', case when g <= 20 then 'running' else 'queued' end,
              case when g <= 20 then now() + interval '1 hour' end
         from generate_series(1, 50) g returning id`,
      [WORKER_G],
    );
    // Five of the open ones also wait for a person, and one finished task has an item too.
    for (const row of open.slice(0, 5)) {
      await asOwner(
        "insert into queue_item (kind, title, task_id) values ('approve', 'Örnek', $1)",
        [row.id],
      );
    }
    const client = new pg.Client({ connectionString: ACCESS_URL });
    await client.connect();
    try {
      await client.query("begin");
      await client.query("set local role hq_app");
      let statements = 0;
      const counts = await teamCounts(
        {
          query: async (sql, values) => {
            statements++;
            return (await client.query(sql, values as unknown[])).rows as never;
          },
        },
        [{ key: "g", workers: [WORKER_G] }],
      );
      expect(statements).toBe(1);
      expect(counts.get("g")).toEqual({
        working: 45,
        waiting_for_person: 5,
        stopped: 0,
        running: 15,
        queued: 30,
      });
      // Rows read: the plan's rows into the grouping, and the loops of the open-item look.
      const plan = (
        await client.query(`explain (analyze, format json) ${TEAM_COUNTS_SQL}`, [[WORKER_G]])
      ).rows[0]["QUERY PLAN"][0].Plan;
      type Node = {
        "Node Type": string;
        "Relation Name"?: string;
        "Actual Rows": number;
        "Actual Loops": number;
        "Parent Relationship"?: string;
        Plans?: Node[];
      };
      const nodes: Node[] = [];
      const walk = (n: Node) => {
        nodes.push(n);
        for (const c of n.Plans ?? []) walk(c);
      };
      walk(plan);
      const grouped = nodes.find((n) => n["Node Type"] === "Aggregate" && n.Plans?.length);
      // An InitPlan is a one-row value worked out once (0052's wall asks whether a customer's session is named), not a
      // row fed into the grouping.
      const fed = (grouped?.Plans ?? [])
        .filter((n) => n["Parent Relationship"] !== "InitPlan")
        .reduce((sum, n) => sum + n["Actual Rows"] * n["Actual Loops"], 0);
      // The bound is the open tasks that exist now, not a fixed 50: other test files of the shared
      // group leave open tasks and open items of their own, and the planner's choice between a
      // hashed look-up of the open items and one look-up a row (two a row here: the join and the
      // "held" test) follows how many open items the whole database holds. Either way the rows
      // read grow with the open tasks and never with the 10,000 finished ones.
      const openNow = Number(
        (
          await client.query(
            `select count(*) as n from task t
              where t.state in ('queued', 'running', 'waiting', 'stopped')
                 or t.id in (select q.task_id from queue_item q where q.state = 'open' and q.task_id is not null)`,
          )
        ).rows[0].n,
      );
      expect(openNow).toBeGreaterThanOrEqual(50);
      expect(openNow).toBeLessThan(10000);
      expect(fed).toBeLessThanOrEqual(50);
      const itemLooks = nodes
        .filter((n) => n["Relation Name"] === "queue_item")
        .reduce((sum, n) => sum + n["Actual Loops"], 0);
      // At most two looks for each open task, plus the lists of open items: never one for each of
      // the 10,000 finished tasks.
      expect(itemLooks).toBeLessThanOrEqual(2 * openNow + 5);
      await client.query("rollback");
    } finally {
      await client.end();
    }
  });

  it("counts a live lease as running, an expired one in neither, a free queued task as queued, and an item's task in neither", async () => {
    await lease(WORKER_E, "running", "now() + interval '1 hour'");
    await lease(WORKER_E, "running", "now() - interval '1 hour'");
    await lease(WORKER_E, "queued", "null");
    const waiting = await lease(WORKER_E, "waiting", "null");
    await asOwner("insert into queue_item (kind, title, task_id) values ('approve', 'Örnek', $1)", [
      waiting[0]?.id ?? "",
    ]);
    const h = harness(devSettings(founder), { teams: TEAM_E });
    try {
      const { teams } = teamsReply.parse((await h.call("/api/teams")).json);
      expect(teams[0]).toMatchObject({
        working: 3,
        waiting_for_person: 1,
        stopped: 0,
        running: 1,
        queued: 1,
      });
    } finally {
      await h.end();
    }
  });
});

describe("GET /api/brains/:slug/teams (CA1)", () => {
  const OURS = unique("ornek-wo");
  const CREW = unique("ornek-wy");
  const SALES = unique("ornek-wz");
  const BRAIN_TEAMS = (customer: string): Team[] => [
    { key: `${KEY}-o`, mark: "OO", name: "Örnek bizim", starts_on: ["hand"], steps: [step(OURS)] },
    {
      key: `${KEY}-y`,
      mark: "OY",
      name: "Örnek ekip her yerde",
      starts_on: ["upload"],
      steps: [step(CREW)],
      brains: "all",
    },
    {
      key: `${KEY}-z`,
      mark: "OZ",
      name: "Satış ekibi",
      starts_on: ["hand", "meeting"],
      steps: [step(CREW), step(SALES)],
      brains: [customer],
    },
  ];
  const brainOf = async (kind: "company" | "own") =>
    kind === "own"
      ? ((
          await asOwner<{ id: string; slug: string }>(
            "select id::text, slug from brain where kind = 'own'",
          )
        )[0] ?? null)
      : (
          await asOwner<{ id: string; slug: string }>(
            "insert into brain (slug, name, kind, state) values ($1, 'Örnek Tekstil', 'company', 'customer') returning id::text, slug",
            [unique("ornek-tekstil")],
          )
        )[0];
  const root = (worker: string, state: string, brainId: string) =>
    task(worker, state, new Date().toISOString(), brainId);

  it("lists the Brain's teams, the jobs each can start and its open jobs in this Brain only", async () => {
    const customer = await brainOf("company");
    const other = await brainOf("company");
    const own = await brainOf("own");
    if (!customer || !other || !own) throw new Error("the seed makes our own Brain");
    // Two open jobs of the sales team in the customer's Brain, one by its crew worker (CREW is in both teams).
    await root(SALES, "queued", customer.id);
    const crewJob = await root(CREW, "done", customer.id);
    await asOwner(
      "insert into task (worker, trigger, state, brain_id, parent_id) values ($1, 'hand', 'running', $2, $3)",
      [OURS, customer.id, crewJob],
    );
    // Not counted: an ended job, a job in another Brain, a job of a step that is not a first task.
    await root(SALES, "done", customer.id);
    await root(SALES, "queued", other.id);
    await root(CREW, "queued", other.id);
    const h = harness(devSettings(founder), { teams: BRAIN_TEAMS(customer.slug) });
    try {
      const of = async (slug: string) => {
        const r = await h.call(`/api/brains/${slug}/teams`);
        expect(r.status, JSON.stringify(r.json)).toBe(200);
        return brainTeamsReply.parse(r.json).teams;
      };
      expect(await of(customer.slug)).toEqual([
        expect.objectContaining({
          key: `${KEY}-y`,
          mark: "OY",
          name: "Örnek ekip her yerde",
          starts: ["upload"],
          open_jobs: 1,
        }),
        expect.objectContaining({
          key: `${KEY}-z`,
          mark: "OZ",
          name: "Satış ekibi",
          starts: ["hand", "meeting"],
          open_jobs: 2,
        }),
      ]);
      // Another Brain: only the crew every Brain has.
      expect(await of(other.slug)).toEqual([
        expect.objectContaining({
          key: `${KEY}-y`,
          mark: "OY",
          name: "Örnek ekip her yerde",
          starts: ["upload"],
          open_jobs: 1,
        }),
      ]);
      // Our own Brain: our team (left without `brains`) and the crew, not the customer's team.
      expect((await of(own.slug)).map((t) => [t.key, t.open_jobs])).toEqual([
        [`${KEY}-o`, 0],
        [`${KEY}-y`, 0],
      ]);
      for (const slug of ["ornek-yok-boyle-beyin", "Örnek"]) {
        const r = await h.call(`/api/brains/${encodeURIComponent(slug)}/teams`);
        expect(r.status).toBe(404);
        expect(apiError.parse(r.json).error).toBe("not_found");
      }
    } finally {
      await h.end();
    }
  });
});
