// The money rule through the real route. A guest cannot sign in (auth/sign-in.ts), so no real person has
// a role that may not see money yet; this file lets the rule say "founder only" and checks that the route
// then answers cost_usd null, and that the answer still passes the contract's schema. The rule itself
// (seesMoney) is tested in test/teams-lines.test.ts.

import { teamTasksReply } from "@hq/contracts";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Team } from "../../src/teams.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

vi.mock("../../src/auth/money-role.js", () => ({
  seesMoney: (role: string) => role === "founder",
}));

const WORKER = unique("ornek-wm");
const KEY = unique("ornek-para");
const TEAMS: Team[] = [
  {
    key: KEY,
    mark: "OP",
    name: "Örnek para",
    starts_on: ["hand"],
    steps: [{ id: WORKER, worker: WORKER }],
  },
];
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
  const rows = await asOwner<{ id: string }>(
    `insert into task (worker, trigger, state) values ($1, 'hand', 'done') returning id`,
    [WORKER],
  );
  await asOwner(
    `insert into run_step (task_id, n, worker, kind, verb, cost_usd) values ($1, 1, $2, 'model', 'read', 0.5)`,
    [rows[0]?.id ?? "", WORKER],
  );
});

async function as(email: string) {
  const h = harness(devSettings(email), { teams: TEAMS });
  try {
    return await h.call(`/api/teams/${KEY}/tasks`);
  } finally {
    await h.end();
  }
}

describe("cost_usd on GET /api/teams/:team/tasks", () => {
  it("is null for a role that may not see money, and the reply is still valid", async () => {
    const reply = await as(engineer);
    expect(reply.status).toBe(200);
    const body = teamTasksReply.parse(reply.json);
    expect(body.tasks).toHaveLength(1);
    expect(body.tasks[0]?.cost_usd).toBeNull();
  });

  it("is the number for a role that may", async () => {
    const body = teamTasksReply.parse((await as(founder)).json);
    expect(body.tasks[0]?.cost_usd).toBe(0.5);
  });
});
