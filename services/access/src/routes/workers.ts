// POST /api/workers/:worker/pause and /resume (api.md, "Teams and their window (C6)"): the worker's
// switch, for every Brain. The shapes are in packages/contracts (api.ts, pausedReply).

import { agentCardReply, pausedReply } from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { moneyOf } from "../auth/face.js";
import { mayMake } from "../auth/roles.js";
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

  for (const [path, paused, action] of [
    ["pause", true, "pauseWorker"],
    ["resume", false, "resumeWorker"],
  ] as const) {
    api.post(`/workers/:worker/${path}`, small, async (c) => {
      if (!mayMake(c.get("person").role, action)) return c.json({ error: "not_allowed" }, 403);
      const worker = c.req.param("worker");
      if (!WORKER_NAME.test(worker)) return c.json({ error: "not_found" }, 404);
      if (!serviceSteps.has(worker) && !(await data.switches.known(worker))) {
        return c.json({ error: "not_found" }, 404);
      }
      const done = await data.switches.set(worker, paused, c.get("person").id);
      return c.json(pausedReply.parse(done));
    });
  }

  // A2-R3 (contract list 6): the agent card of a step, from its current card, in plain fields.
  api.get("/workers/:worker/card", async (c) => {
    const worker = c.req.param("worker");
    if (!WORKER_NAME.test(worker)) return c.json({ error: "not_found" }, 404);
    const current = await data.currentCard(worker);
    if (!current) return c.json({ error: "not_found" }, 404);
    const card = cardFields(current.card);
    if (!card) return c.json({ error: "not_found" }, 404);
    const money = moneyOf(c);
    return c.json(
      agentCardReply.parse({ card: { worker, ...card, cap_usd: money ? card.cap_usd : null } }),
    );
  });

  return api;
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

/** The plain fields of a stored card (workers/<worker>.yaml as JSON). Null when the card lacks its name or line. */
export function cardFields(card: unknown) {
  if (typeof card !== "object" || card === null) return null;
  const c = card as Record<string, unknown>;
  if (typeof c.name !== "string" || typeof c.does !== "string") return null;
  const budget = c.budget as Record<string, unknown> | undefined;
  const usd = typeof budget?.usd === "number" && budget.usd >= 0 ? budget.usd : null;
  return {
    name: c.name,
    does: c.does,
    reads: strings(c.reads),
    writes: strings(c.writes),
    cap_usd: usd,
    tools: strings(c.tools),
  };
}
