// Contract line F5.9: GET /api/brains/:slug/teams gives `takes`, how long a team's job takes. The tests use workers and
// teams of their own, so the numbers are exact. Names start with "Örnek".

import { brainTeamsReply } from "@hq/contracts";
import { beforeAll, describe, expect, it } from "vitest";
import type { Team } from "../../src/teams.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const FIVE = unique("ornek-bes");
const FOUR = unique("ornek-dort");
const KEY = unique("ornek-ekip");
const TEAMS: Team[] = [
  {
    key: KEY,
    mark: "OB",
    name: "Örnek beş",
    starts_on: ["hand"],
    brains: "all",
    steps: [{ id: "a", worker: FIVE }],
  },
  {
    key: `${KEY}-4`,
    mark: "OD",
    name: "Örnek dört",
    starts_on: ["hand"],
    brains: "all",
    steps: [{ id: "a", worker: FOUR }],
  },
];

let founder: string;
let slug: string;
const brains: string[] = [];

/** A job that began `daysAgo` days ago and whose last log line is `seconds` later. */
async function job(worker: string, brain: string, state: string, seconds: number, daysAgo = 1) {
  const rows = await asOwner<{ id: string }>(
    `insert into task (worker, trigger, state, brain_id, created_at, wake_at)
     values ($1, 'hand', $2, $3, now() - make_interval(days => $4::int), now()) returning id::text`,
    [worker, state, brain, daysAgo],
  );
  const id = rows[0]?.id ?? "";
  await asOwner(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, state, at)
     select id, 1, brain_id, worker, 'model', 'read', 'ok', created_at + make_interval(secs => $2::int)
       from task where id = $1`,
    [id, seconds],
  );
  return id;
}

beforeAll(async () => {
  founder = `${unique()}@example.com`;
  slug = unique("ornek-takes");
  const h = harness(devSettings(founder));
  try {
    await addPerson(h.data, { email: founder, role: "founder" });
  } finally {
    await h.end();
  }
  for (const [i, s] of [slug, unique("ornek-takes2")].entries()) {
    const b = await asOwner<{ id: string }>(
      "insert into brain (slug, name, kind, state) values ($1, $2, 'company', 'customer') returning id::text",
      [s, `Örnek ${i}`],
    );
    brains.push(b[0]?.id ?? "");
  }
  const [b1, b2] = brains as [string, string];
  // Five done jobs in two Brains: 30 s, 70 s, 130 s, 200 s, 600 s. The median is 130 s, which rounds up to 3 minutes.
  for (const [brain, secs] of [
    [b1, 30],
    [b1, 70],
    [b1, 130],
    [b2, 200],
    [b2, 600],
  ] as const) {
    await job(FIVE, brain, "done", secs);
  }
  // Left out: a failed job, an open job, a done job whose second task is still open, a job of 100 days ago.
  await job(FIVE, b1, "failed", 5000);
  await job(FIVE, b1, "queued", 5000);
  const held = await job(FIVE, b1, "done", 5000);
  await asOwner(
    `insert into task (worker, trigger, state, brain_id, parent_id) values ($1, 'hand', 'queued', $2, $3)`,
    [FIVE, b1, held],
  );
  await job(FIVE, b1, "done", 5000, 100);
  // Four done jobs only.
  for (const secs of [60, 60, 60, 60]) await job(FOUR, b1, "done", secs);
});

describe("F5.9: takes", () => {
  it("gives the median rounded up over every Brain, and null under 5 jobs", async () => {
    const h = harness(devSettings(founder), { teams: TEAMS });
    try {
      const r = await h.call(`/api/brains/${slug}/teams`);
      expect(r.status, JSON.stringify(r.json)).toBe(200);
      const teams = brainTeamsReply.parse(r.json).teams;
      expect(teams.find((t) => t.key === KEY)?.takes).toEqual({ minutes: 3, jobs: 5 });
      expect(teams.find((t) => t.key === `${KEY}-4`)?.takes).toBeNull();
    } finally {
      await h.end();
    }
  });
});
