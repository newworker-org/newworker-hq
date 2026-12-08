// GET /api/tasks/:id (docs/contracts/api.md, "Teams and their window (C6)"; brief T3 lane A): one task
// and its trace. The shapes are in packages/contracts (api.ts, taskTrace).

import { taskTrace } from "@hq/contracts";
import { Hono } from "hono";
import { z } from "zod";
import { seesMoney } from "../auth/money-role.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";
import { stationOf, teamOf } from "../trace-stations.js";

const taskId = z.guid();

export function taskRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  let saidNoTeams = false;

  api.get("/tasks/:id", async (c) => {
    // Not a uuid names no task: 404 before any statement.
    const id = c.req.param("id");
    if (!taskId.safeParse(id).success) return c.json({ error: "not_found" }, 404);
    const read = await data.trace(id);
    if (!read) return c.json({ error: "not_found" }, 404);

    const teams = platform.teams ?? [];
    if (!platform.teams && !saidNoTeams) {
      saidNoTeams = true;
      platform.log("tasks: no teams loaded; every station of a trace is its worker's name");
    }
    const team = teamOf(read.task.worker, teams);
    const money = seesMoney(c.get("person").role);
    const grade = read.task.brain_id ? await data.traceGrade(read.task.brain_id, id) : null;

    return c.json(
      taskTrace.parse({
        task: {
          id: read.task.id,
          worker: read.task.worker,
          kind: read.task.kind,
          state: read.task.state,
          handover: read.task.handover,
          brain:
            read.task.slug === null ? null : { slug: read.task.slug, name: read.task.name ?? "" },
          steps: read.steps.map((s) => ({
            n: s.n,
            station: stationOf(s.worker, team, teams),
            verb: s.verb,
            state: s.state,
            target: s.target,
            ms: s.ms,
            claims: s.claims,
            cost_usd: money ? Number(s.cost_usd) : null,
            at: s.at.toISOString(),
            reason: s.reason,
          })),
          grade: grade ? { total: grade.total, passed: grade.passed, scores: grade.scores } : null,
        },
      }),
    );
  });

  return api;
}
