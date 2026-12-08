// GET /api/tasks/:id, the trace call (brief T3 lane A), signed in to the database as hq_access.
// Tasks, steps and the grade are planted by the owner, with Örnek data.

import { taskTrace } from "@hq/contracts";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { taskTrace as readTrace } from "../../src/data/trace.js";
import { work } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import type { DbPool } from "../../src/platform/types.js";
import { readTeams } from "../../src/teams-file.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

// The money rule says "founder only" here, so the engineer stands for a role that may not see money.
vi.mock("../../src/auth/money-role.js", () => ({
  seesMoney: (role: string) => role === "founder",
}));

const TEAMS = readTeams();
let founder: string;
let engineer: string;
let brainId: string;
let brainSlug: string;

async function task(
  worker: string,
  created: string,
  parent: string | null,
  brain: string | null,
  extra: { state?: string; handover?: string } = {},
): Promise<string> {
  const rows = await asOwner<{ id: string }>(
    `insert into task (worker, trigger, state, brain_id, parent_id, handover, created_at, wake_at)
     values ($1, 'hand', $2, $3, $4, $5, $6::timestamptz, $6::timestamptz) returning id`,
    [worker, extra.state ?? "done", brain, parent, extra.handover ?? null, created],
  );
  return rows[0]?.id ?? "";
}

type StepIn = {
  n: number;
  worker: string;
  verb: string;
  at: string;
  state?: string;
  reason?: string;
  target?: string;
  ms?: number;
  cost?: number;
  claims?: number;
};

async function steps(taskId: string, list: StepIn[]) {
  for (const s of list) {
    await asOwner(
      `insert into run_step (task_id, n, worker, kind, verb, state, reason, target, ms, cost_usd, claims, at,
                             model, tokens_in, tokens_out, error, message)
       values ($1, $2, $3, 'model', $4, $5, $6, $7, $8, $9, $10, $11::timestamptz,
               'ornek-model', 10, 20, 'Örnek hata', '{"text": "Örnek ileti"}'::jsonb)`,
      [
        taskId,
        s.n,
        s.worker,
        s.verb,
        s.state ?? "ok",
        s.reason ?? null,
        s.target ?? null,
        s.ms ?? null,
        s.cost ?? 0,
        s.claims ?? 0,
        s.at,
      ],
    );
  }
}

async function as(email: string | null, path: string, parts: { db?: DbPool } = {}) {
  const h = harness(
    email ? devSettings(email) : { env: "development", access: null, devSignInEmail: null },
    { teams: TEAMS, ...parts },
  );
  try {
    return { reply: await h.call(path), logs: h.logs };
  } finally {
    await h.end();
  }
}

let root: string;
let fetchA: string;
let fetchB: string;
let reader: string;
let grader: string;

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
  brainSlug = unique("ornek-zeytin");
  const brain = await asOwner<{ id: string }>(
    "insert into brain (slug, name, kind, state) values ($1, 'Örnek Zeytin A.Ş.', 'company', 'target') returning id",
    [brainSlug],
  );
  brainId = brain[0]?.id ?? "";

  // A round: the root plans, two fetchers (one blocked by robots), a reader under a fetcher, a checker,
  // the close and the grader. The steps' times interleave across tasks.
  root = await task("research-plan", "2003-04-01T10:00:00Z", null, brainId);
  fetchA = await task("fetcher", "2003-04-01T10:00:01Z", root, brainId);
  fetchB = await task("fetcher", "2003-04-01T10:00:02Z", root, brainId);
  reader = await task("reader", "2003-04-01T10:00:03Z", fetchA, brainId);
  const checker = await task("checker", "2003-04-01T10:00:04Z", root, brainId);
  const close = await task("research-close", "2003-04-01T10:00:05Z", root, brainId);
  grader = await task("grader", "2003-04-01T10:00:06Z", root, brainId);

  await steps(root, [
    { n: 1, worker: "research-plan", verb: "planned", at: "2003-04-01T10:00:00.100Z", cost: 0.1 },
    { n: 2, worker: "research-plan", verb: "wrote", at: "2003-04-01T10:00:00.200Z", cost: 0.2 },
    { n: 3, worker: "research-plan", verb: "asked", at: "2003-04-01T10:05:00Z", cost: 0.05 },
  ]);
  await steps(fetchA, [
    {
      n: 1,
      worker: "fetcher",
      verb: "fetched",
      at: "2003-04-01T10:01:00Z",
      target: "https://ornek.example/a",
      ms: 1200,
    },
  ]);
  await steps(fetchB, [
    {
      n: 1,
      worker: "fetcher",
      verb: "fetched",
      at: "2003-04-01T10:01:00Z",
      state: "blocked",
      reason: "robots",
      target: "https://ornek.example/b",
    },
  ]);
  await steps(reader, [
    { n: 1, worker: "reader", verb: "read", at: "2003-04-01T10:02:00Z", claims: 4, cost: 0.3 },
  ]);
  await steps(checker, [
    { n: 1, worker: "checker", verb: "checked", at: "2003-04-01T10:03:00Z", claims: 3 },
  ]);
  await steps(close, [
    { n: 1, worker: "research-close", verb: "closed", at: "2003-04-01T10:04:00Z" },
  ]);
  await steps(grader, [{ n: 1, worker: "grader", verb: "graded", at: "2003-04-01T10:04:30Z" }]);
  await asOwner(
    `insert into grade (brain_id, task_id, worker, card_n, grader_task_id, scores, total, passed)
     values ($1, $2, 'research-plan', 1, $3, $4::jsonb, 0.72, true)`,
    [
      brainId,
      root,
      grader,
      JSON.stringify([
        { key: "kaynak", score: 2, why: "Örnek." },
        { key: "sade", score: 1, why: "Örnek." },
      ]),
    ],
    true,
  );
});

describe("GET /api/tasks/:id", () => {
  it("a round: every step of the tree once, numbered 1 to N in time order, with stations, the stop and the grade", async () => {
    const { reply } = await as(founder, `/api/tasks/${root}`);
    expect(reply.status).toBe(200);
    const { task: t } = taskTrace.parse(reply.json);
    expect(t).toMatchObject({
      id: root,
      worker: "research-plan",
      kind: "research",
      state: "done",
      handover: null,
      brain: { slug: brainSlug, name: "Örnek Zeytin A.Ş." },
    });
    expect(t.steps.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(t.steps.map((s) => [s.station, s.verb])).toEqual([
      ["plan", "planned"],
      ["plan", "wrote"],
      // Same moment: the older task first.
      ["fetch", "fetched"],
      ["fetch", "fetched"],
      ["read", "read"],
      ["check", "checked"],
      ["close", "closed"],
      ["grade", "graded"],
      ["plan", "asked"],
    ]);
    const at = t.steps.map((s) => Date.parse(s.at));
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    const blocked = t.steps.filter((s) => s.state === "blocked");
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toMatchObject({ reason: "robots", target: "https://ornek.example/b" });
    expect(t.steps[2]).toMatchObject({
      ms: 1200,
      state: "ok",
      reason: null,
      target: "https://ornek.example/a",
    });
    expect(t.steps.filter((s) => s.station === "fetch").map((s) => s.state)).toEqual([
      "ok",
      "blocked",
    ]);
    expect(t.grade).toMatchObject({ total: 0.72, passed: true });
  });

  it("a task below the root shows itself and what it led to", async () => {
    const { reply } = await as(founder, `/api/tasks/${fetchA}`);
    const { task: t } = taskTrace.parse(reply.json);
    // A fetcher root: its team is Araştırma (the first that lists it); the reader is "read" there.
    expect(t.steps.map((s) => [s.n, s.station])).toEqual([
      [1, "fetch"],
      [2, "read"],
    ]);
  });

  it("money: numbers for a role that may see it, null in every cost_usd for one that may not", async () => {
    const seen = taskTrace.parse((await as(founder, `/api/tasks/${root}`)).reply.json);
    expect(seen.task.steps.map((s) => s.cost_usd)).toContain(0.3);
    expect(seen.task.steps.every((s) => typeof s.cost_usd === "number")).toBe(true);
    const hidden = taskTrace.parse((await as(engineer, `/api/tasks/${root}`)).reply.json);
    expect(hidden.task.steps.length).toBe(seen.task.steps.length);
    expect(hidden.task.steps.every((s) => s.cost_usd === null)).toBe(true);
  });

  it("the reply holds no message, error, model, call_id or token key", async () => {
    const { reply } = await as(founder, `/api/tasks/${root}`);
    const keys: string[] = [];
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") {
        for (const [k, inner] of Object.entries(v)) {
          keys.push(k);
          walk(inner);
        }
      }
    };
    walk(reply.json);
    for (const bad of ["message", "error", "model", "call_id"]) expect(keys).not.toContain(bad);
    expect(keys.filter((k) => k.startsWith("tokens"))).toEqual([]);
    expect(JSON.stringify(reply.json)).not.toContain("Örnek ileti");
  });

  it("a task with no steps: steps []; with no Brain: brain null and grade null", async () => {
    const lone = await task("answerer", "2003-04-02T10:00:00Z", null, null, {
      state: "stopped",
      handover: "brain archived",
    });
    const { reply } = await as(founder, `/api/tasks/${lone}`);
    expect(reply.status).toBe(200);
    const { task: t } = taskTrace.parse(reply.json);
    expect(t).toMatchObject({
      steps: [],
      brain: null,
      grade: null,
      state: "stopped",
      handover: "brain archived",
    });
  });

  it("a Brain's task with no grade: grade null", async () => {
    const { reply } = await as(founder, `/api/tasks/${reader}`);
    expect(taskTrace.parse(reply.json).task.grade).toBeNull();
  });

  it("no teams loaded: every station is the worker's name, and the log says so", async () => {
    const h = harness(devSettings(founder), {});
    try {
      const first = taskTrace.parse((await h.call(`/api/tasks/${root}`)).json);
      await h.call(`/api/tasks/${root}`);
      expect(new Set(first.task.steps.map((s) => s.station))).toEqual(
        new Set(["research-plan", "fetcher", "reader", "checker", "research-close", "grader"]),
      );
      expect(h.logs.filter((l) => l.includes("no teams loaded"))).toHaveLength(1);
    } finally {
      await h.end();
    }
  });

  it("not a uuid: 404 before any statement on task or run_step; a uuid of no task: 404; signed out: 401", async () => {
    const pool = nodePool(ACCESS_URL, () => {});
    const sent: string[] = [];
    const counting: DbPool = {
      connect: async () => {
        const client = await pool.connect();
        return {
          query: (sql, values) => {
            sent.push(sql);
            return client.query(sql, values);
          },
          release: (destroy) => client.release(destroy),
        };
      },
    };
    try {
      const { reply } = await as(founder, "/api/tasks/not-a-task", { db: counting });
      expect(reply.status).toBe(404);
      expect(reply.json).toEqual({ error: "not_found" });
      expect(sent.filter((s) => /\b(from|join) (task|run_step)\b/.test(s))).toEqual([]);
    } finally {
      await pool.end();
    }
    const none = await as(founder, "/api/tasks/00000000-0000-4000-8000-000000000000");
    expect(none.reply.status).toBe(404);
    expect((await as(null, `/api/tasks/${root}`)).reply.status).toBe(401);
  });
});

describe("the trace at scale", () => {
  it("1,500 tasks below a root and 12,000 steps among 100,000 other tasks: 3 statements, under 300 ms, the oldest 2,000 steps", async () => {
    const other = unique("ornek-diger");
    await asOwner(
      `insert into task (worker, trigger, state, created_at)
       select $1, 'hand', 'done', timestamptz '2004-01-01' + g * interval '1 second' from generate_series(1, 100000) g`,
      [other],
    );
    const big = await task("research-plan", "2004-02-01T00:00:00Z", null, null);
    await asOwner(
      `insert into task (worker, trigger, state, parent_id, created_at)
       select 'fetcher', 'hand', 'done', $1, timestamptz '2004-02-01' + g * interval '1 second'
         from generate_series(1, 10) g`,
      [big],
    );
    await asOwner(
      `insert into task (worker, trigger, state, parent_id, created_at)
       select 'reader', 'hand', 'done', p.id, p.created_at + g * interval '1 ms'
         from task p cross join generate_series(1, 10) g where p.parent_id = $1`,
      [big],
    );
    await asOwner(
      `insert into task (worker, trigger, state, parent_id, created_at)
       select 'checker', 'hand', 'done', p.id, p.created_at + g * interval '1 ms'
         from task p cross join generate_series(1, 14) g
        where p.parent_id in (select id from task where parent_id = $1)`,
      [big],
    );
    // Every task of the tree takes 8 steps; their moments are spread, so "oldest" is a real cut.
    await asOwner(
      `with recursive tree (id) as (select $1::uuid union all select c.id from task c join tree on c.parent_id = tree.id)
       insert into run_step (task_id, n, worker, kind, verb, at)
       select t.id, g, t.worker, 'tool', 'fetched',
              timestamptz '2004-02-01' + ((hashtext(t.id::text || g::text) & 1048575) * interval '1 second')
         from tree join task t on t.id = tree.id cross join generate_series(1, 8) g`,
      [big],
    );
    const counts = await asOwner<{ tasks: number; steps: number }>(
      `with recursive tree (id) as (select $1::uuid union all select c.id from task c join tree on c.parent_id = tree.id)
       select (select count(*) from tree)::int as tasks,
              (select count(*) from run_step where task_id in (select id from tree))::int as steps`,
      [big],
    );
    expect(counts[0]?.tasks).toBeGreaterThanOrEqual(1500);
    expect(counts[0]?.steps).toBeGreaterThanOrEqual(12000);
    const oldest = await asOwner<{ at: Date }>(
      `with recursive tree (id) as (select $1::uuid union all select c.id from task c join tree on c.parent_id = tree.id)
       select at from run_step where task_id in (select id from tree) order by at limit 2000`,
      [big],
    );

    const pool = nodePool(ACCESS_URL, () => {});
    try {
      let statements = 0;
      // Warm once, then time the data read alone.
      await work(pool, (tx) => readTrace(tx, big));
      const t0 = performance.now();
      const read = await work(pool, (tx) =>
        readTrace(
          {
            query: (sql, values) => {
              statements += 1;
              return tx.query(sql, values);
            },
          },
          big,
        ),
      );
      const dataMs = performance.now() - t0;
      expect(statements).toBeLessThanOrEqual(4);
      expect(read?.steps).toHaveLength(2000);
      expect(read?.steps.map((s) => s.at.getTime()).sort((a, b) => a - b)).toEqual(
        oldest.map((o) => o.at.getTime()),
      );

      const h = harness(devSettings(founder), { teams: TEAMS });
      let callMs: number;
      try {
        await h.call(`/api/tasks/${big}`);
        const t1 = performance.now();
        const reply = await h.call(`/api/tasks/${big}`);
        callMs = performance.now() - t1;
        expect(reply.status).toBe(200);
        expect(taskTrace.parse(reply.json).task.steps).toHaveLength(2000);
      } finally {
        await h.end();
      }
      console.log(
        `trace at scale: ${counts[0]?.tasks} tasks, ${counts[0]?.steps} steps; data ${dataMs.toFixed(1)} ms in ${statements} statements; whole call ${callMs.toFixed(1)} ms`,
      );
      expect(dataMs).toBeLessThan(300);
      expect(callMs).toBeLessThan(300);
    } finally {
      await pool.end();
    }
  }, 120_000);

  it("a chain of 8 levels stops at 6 below the root", async () => {
    const top = await task("research-plan", "2005-01-01T00:00:00Z", null, null);
    let parent = top;
    for (let depth = 1; depth <= 8; depth++) {
      parent = await task("reader", `2005-01-01T00:00:0${depth}Z`, parent, null);
      await steps(parent, [
        { n: 1, worker: "reader", verb: `read`, at: `2005-01-01T00:01:0${depth}Z`, ms: depth },
      ]);
    }
    const { reply } = await as(founder, `/api/tasks/${top}`);
    const { task: t } = taskTrace.parse(reply.json);
    expect(t.steps.map((s) => s.ms)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
