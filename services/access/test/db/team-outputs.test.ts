// Contract line F3.5: GET /api/brains/:slug/teams/:key/outputs, signed in to the database as hq_access. One team with
// one job of each fate, an old job outside the 30 days, a job that made nothing. Names start with "Örnek".

import { apiError, teamOutputsReply } from "@hq/contracts";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { VIEW_HEADER } from "../../src/auth/face.js";
import type { Team } from "../../src/teams.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

vi.mock("../../src/auth/money-role.js", () => ({
  seesMoney: (role: string) => role === "founder",
}));

const WORKER = unique("ornek-yazar");
const KEY = unique("ornek-ekip");
const TEAMS: Team[] = [
  {
    key: KEY,
    mark: "OE",
    name: "Örnek ekip",
    starts_on: ["hand"],
    brains: "all",
    steps: [{ id: "write", worker: WORKER }],
  },
];

let founder: string;
let engineer: string;
let founderId: string;
let slug: string;
let brainId: string;
const ids: Record<string, string> = {};

async function job(name: string, ageDays: number, result?: { kind: string; id: string }) {
  const rows = await asOwner<{ id: string }>(
    `insert into task (worker, trigger, state, brain_id, created_at, result_kind, result_id)
     values ($1, 'hand', 'done', $2, now() - ($3::int * interval '1 day') - ($4::int * interval '1 minute'), $5, $6)
     returning id::text`,
    [WORKER, brainId, ageDays, Object.keys(ids).length, result?.kind ?? null, result?.id ?? null],
  );
  ids[name] = rows[0]?.id ?? "";
  return ids[name];
}

async function gate(taskId: string, state: string, decision: string | null, key = "team_gate") {
  await asOwner(
    `insert into queue_item (brain_id, kind, title, payload, task_id, state, decision, decided_by, decided_at)
     values ($1, 'approve', 'Örnek onay', jsonb_build_object($2::text, '{}'::jsonb), $3, $4, $5,
             case when $4 = 'open' then null else $6::uuid end, case when $4 = 'open' then null else now() end)`,
    [brainId, key, taskId, state, decision, founderId],
  );
}

async function report(): Promise<string> {
  const line = { text: "Örnek özet cümlesi.", claims: [] };
  const body = { lead: line, notable: [], people: [], changed: [], gaps: [], next: [] };
  const rows = await asOwner<{ id: string }>(
    `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
     values ($1, 'brain', '', (select coalesce(max(edition), 0) + 1 from report where brain_id = $1 and scope = 'brain'),
             false, $2::jsonb, 1, 'reporter') returning id::text`,
    [brainId, JSON.stringify(body)],
    true,
  );
  return rows[0]?.id ?? "";
}

async function output(state: string): Promise<string> {
  const rows = await asOwner<{ id: string }>(
    `insert into output (brain_id, kind, title, sensitivity, state, approved_by)
     values ($1, 'deck', $2, 1, $3, case when $3 = 'draft' then null else $4::uuid end) returning id::text`,
    [brainId, `Örnek sunum ${state}`, state, founderId],
    true,
  );
  return rows[0]?.id ?? "";
}

async function as(email: string, path: string) {
  const h = harness(devSettings(email), { teams: TEAMS });
  try {
    return await h.call(path);
  } finally {
    await h.end();
  }
}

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
  founderId =
    (await asOwner<{ id: string }>("select id::text from person where email = $1", [founder]))[0]
      ?.id ?? "";
  slug = unique("ornek-lojistik");
  brainId =
    (
      await asOwner<{ id: string }>(
        "insert into brain (slug, name, kind, state) values ($1, 'Örnek Lojistik', 'company', 'customer') returning id::text",
        [slug],
      )
    )[0]?.id ?? "";
  // Newest first: waiting, rejected, approved (gate), approved (output, no gate), none (gate ran out), old approved,
  // and a job that made nothing and reached no gate.
  const w = await job("waiting", 0);
  await gate(w, "open", null);
  const r = await job("rejected", 1, { kind: "output", id: await output("draft") });
  await gate(r, "dismissed", "dismiss");
  const a = await job("approved", 2, { kind: "report", id: await report() });
  await gate(a, "done", "approve", "step_ask");
  await job("approved_output", 3, { kind: "output", id: await output("approved") });
  const n = await job("none", 4, { kind: "report", id: await report() });
  await gate(n, "dismissed", "expired");
  const old = await job("old", 40, { kind: "output", id: await output("sent") });
  await gate(old, "done", "approve");
  await job("nothing", 5);
  await asOwner(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, target, state, cost_usd, ms, claims, reason, at)
     values ($1, 1, $2, $3, 'model', 'write', 'Örnek', 'ok', 0.5, 100, 0, null, now())`,
    [a, brainId, WORKER],
  );
});

const path = (q = "") => `/api/brains/${slug}/teams/${KEY}/outputs${q}`;

describe("F3.5: GET /api/brains/:slug/teams/:key/outputs", () => {
  it("lists a job of each fate, newest first, with the 30-day counts", async () => {
    const r = await as(founder, path());
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const page = teamOutputsReply.parse(r.json);
    expect(page.outputs.map((o) => o.job_id)).toEqual([
      ids.waiting,
      ids.rejected,
      ids.approved,
      ids.approved_output,
      ids.none,
    ]);
    expect(page.outputs.map((o) => o.fate)).toEqual([
      "waiting",
      "rejected",
      "approved",
      "approved",
      "none",
    ]);
    expect(page.counts).toEqual({ jobs: 5, approved: 2, corrected: 0, rejected: 1, waiting: 1 });
    expect(page.next).toBeNull();
    const byJob = Object.fromEntries(page.outputs.map((o) => [o.job_id, o]));
    expect(byJob[ids.waiting ?? ""]?.result).toBeNull();
    expect(byJob[ids.waiting ?? ""]?.by).toBeNull();
    expect(byJob[ids.rejected ?? ""]).toMatchObject({
      result: { kind: "output", code: null, title: "Örnek sunum draft" },
      by: { id: founderId },
    });
    expect(byJob[ids.rejected ?? ""]?.decided_at).not.toBeNull();
    expect(byJob[ids.approved ?? ""]).toMatchObject({
      result: {
        kind: "report",
        code: expect.stringMatching(/^R-\d{4}$/),
        title: "Örnek özet cümlesi.",
      },
      cost_usd: 0.5,
    });
    expect(byJob[ids.approved_output ?? ""]).toMatchObject({
      decided_at: null,
      by: { id: founderId },
    });
    expect(byJob[ids.none ?? ""]).toMatchObject({ decided_at: null, by: null });
  });

  it("counts the longer window and pages by before", async () => {
    const wide = teamOutputsReply.parse((await as(founder, path("?days=60"))).json);
    expect(wide.counts).toEqual({ jobs: 6, approved: 3, corrected: 0, rejected: 1, waiting: 1 });
    const one = teamOutputsReply.parse((await as(founder, path("?limit=2"))).json);
    expect(one.outputs).toHaveLength(2);
    expect(one.counts.jobs).toBe(5);
    const rest = teamOutputsReply.parse(
      (
        await as(
          founder,
          path(`?limit=10&before=${encodeURIComponent(one.next ?? "")}&before_id=${one.next_id}`),
        )
      ).json,
    );
    expect(rest.outputs.map((o) => o.job_id)).toEqual([
      ids.approved,
      ids.approved_output,
      ids.none,
    ]);
  });

  it("hides money from a role that may not see it", async () => {
    const page = teamOutputsReply.parse((await as(engineer, path())).json);
    expect(page.outputs.every((o) => o.cost_usd === null)).toBe(true);
  });

  it("refuses a bad days, a bad limit and an unknown team or Brain", async () => {
    for (const q of ["?days=0", "?days=91", "?days=x", "?limit=0", "?before_id=" + ids.waiting]) {
      const r = await as(founder, path(q));
      expect(r.status, q).toBe(400);
      expect(apiError.parse(r.json).error).toBe("bad_request");
    }
    expect((await as(founder, `/api/brains/${slug}/teams/nope/outputs`)).status).toBe(404);
    expect((await as(founder, `/api/brains/ornek-yok/teams/${KEY}/outputs`)).status).toBe(404);
  });

  it("refuses a customer's view with 403 not_allowed", async () => {
    const h = harness(devSettings(founder), { teams: TEAMS });
    try {
      for (const role of ["owner", "member"]) {
        const r = await h.call(path(), { headers: { [VIEW_HEADER]: role } });
        expect(r.status, role).toBe(403);
        expect(apiError.parse(r.json).error).toBe("not_allowed");
      }
    } finally {
      await h.end();
    }
  });

  it("reads an open step_ask gate as waiting, and the newest gate of a job wins", async () => {
    const open = await job("open_ask", 6);
    await gate(open, "open", null, "step_ask");
    const twice = await job("twice", 7);
    await gate(twice, "dismissed", "dismiss");
    await new Promise((res) => setTimeout(res, 20));
    await gate(twice, "done", "approve", "step_ask");
    const again = await job("again", 8);
    await gate(again, "done", "approve");
    await new Promise((res) => setTimeout(res, 20));
    await gate(again, "open", null);
    const page = teamOutputsReply.parse((await as(founder, path("?limit=50"))).json);
    const fate = (n: string) => page.outputs.find((o) => o.job_id === ids[n])?.fate;
    expect(fate("open_ask")).toBe("waiting");
    expect(fate("twice")).toBe("approved");
    expect(fate("again")).toBe("waiting");
    expect(page.counts).toEqual({ jobs: 8, approved: 3, corrected: 0, rejected: 1, waiting: 3 });
  });
});
