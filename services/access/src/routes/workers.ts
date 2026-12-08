// POST /api/workers/:worker/pause and /resume (api.md, "Teams and their window (C6)"): the worker's
// switch, for every Brain. The shapes are in packages/contracts (api.ts, pausedReply).

import { pausedReply } from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

/** A worker's name as cards and teams write it. Anything else names no worker. */
export const WORKER_NAME = /^[a-z][a-z0-9-]{0,39}$/;

export function workerRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({
    maxSize: 1024,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });
  /** The record service's steps have no card; the teams name them. */
  const serviceSteps = new Set(
    (platform.teams ?? []).flatMap((t) =>
      t.steps.filter((s) => s.service === "record").map((s) => s.worker),
    ),
  );

  for (const [path, paused] of [
    ["pause", true],
    ["resume", false],
  ] as const) {
    api.post(`/workers/:worker/${path}`, small, async (c) => {
      const worker = c.req.param("worker");
      if (!WORKER_NAME.test(worker)) return c.json({ error: "not_found" }, 404);
      if (!serviceSteps.has(worker) && !(await data.switches.known(worker))) {
        return c.json({ error: "not_found" }, 404);
      }
      const done = await data.switches.set(worker, paused, c.get("person").id);
      return c.json(pausedReply.parse(done));
    });
  }

  return api;
}
