// Jobs (docs/contracts/api.md, "Jobs"; contract yes of 10 Dec, lines 22 and 23; migration 0040): read one job and its
// steps, add a note, end it. "İşi bitir" is the only stop a person has on a job (page 4, ruling P30). The shapes are
// in packages/contracts (api.ts, jobReply, jobNoteReply, jobEndReply).

import {
  jobEndReply,
  jobNoteBody,
  jobNoteReply,
  jobReply,
  jobRetryReply,
  jobsReply,
  queuesReply,
  slug as slugShape,
} from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { seesMoney } from "../auth/money-role.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import { type JobRow, uploadState, uploadView } from "../data/jobs.js";
import type { Platform } from "../platform/types.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const sum = (values: string[]) => values.reduce((a, v) => a + Number(v), 0);

/**
 * Where a job stands, from its steps: a step that waits for a person first, then one a runner holds, then one that
 * is queued or waits for its money (or runs with a lease that ran out: the loop takes it again); once nothing is
 * open, the first task's own state.
 */
export function jobState(
  job: Pick<JobRow, "state" | "steps"> & Partial<Pick<JobRow, "upload_counts" | "started_at">>,
) {
  // 0042 (C6): a drop's job has no steps of its own; its drop says where it stands.
  if (job.upload_counts)
    return uploadState(job.upload_counts, job.started_at ?? new Date().toISOString());
  const steps = job.steps;
  if (steps.some((s) => s.state === "person")) return "person" as const;
  if (steps.some((s) => s.lease_held)) return "running" as const;
  if (steps.some((s) => s.state === "queued" || s.state === "waiting" || s.state === "running")) {
    return "queued" as const;
  }
  if (job.state === "done" || job.state === "failed" || job.state === "stopped") return job.state;
  return "queued" as const;
}

export function jobView(job: JobRow, money: boolean) {
  const state = jobState(job);
  const waiting = job.steps
    .filter((s) => s.state === "person" && s.wait_since && s.wait_until && s.wait_reason)
    .sort((a, b) => (a.wait_since ?? "").localeCompare(b.wait_since ?? ""))[0];
  const open = state === "queued" || state === "running" || state === "person";
  const ends = job.steps.map((s) => s.ended_at).filter((e): e is string => e !== null);
  const openSteps = job.steps.filter((s) =>
    ["queued", "running", "waiting", "person"].includes(s.state),
  );
  const newest = openSteps.reduce<(typeof openSteps)[number] | undefined>(
    (a, s) => (a === undefined || s.started_at >= a.started_at ? s : a),
    undefined,
  );
  const moved = job.steps
    .flatMap((s) => [s.started_at, s.last_at])
    .filter((t): t is string => t !== null)
    .map((t) => Date.parse(t))
    .reduce((a, t) => Math.max(a, t), Date.parse(job.started_at));
  const sameWorker = newest ? job.steps.filter((s) => s.worker === newest.worker) : [];
  return {
    id: job.id,
    worker: job.worker,
    kind: job.kind,
    brain: job.brain,
    started_by: job.started_by,
    state,
    wait: waiting
      ? {
          step_id: waiting.id,
          reason: waiting.wait_reason,
          since: waiting.wait_since,
          until: waiting.wait_until,
          item_id: waiting.wait_item,
        }
      : null,
    at:
      open && newest
        ? {
            step_id: newest.id,
            worker: newest.worker,
            state: newest.state,
            since: new Date(moved).toISOString(),
            done: sameWorker.filter((s) => s.state === "done").length,
            total: sameWorker.length,
          }
        : null,
    stop_reason: job.stop_reason,
    ended_by: job.ended_by,
    started_at: job.started_at,
    ended_at: open ? null : (ends.sort().at(-1) ?? job.started_at),
    cost_usd: money ? sum(job.steps.map((s) => s.cost_usd)) : null,
    steps: job.steps.map((s) => ({
      id: s.id,
      parent_id: s.parent_id,
      worker: s.worker,
      kind: s.kind,
      state: s.state,
      wait_reason: s.wait_reason,
      stop_reason: s.stop_reason,
      started_at: s.started_at,
      ended_at: s.ended_at,
      last: s.last_verb && s.last_at ? { verb: s.last_verb, at: s.last_at } : null,
      cost_usd: money ? Number(s.cost_usd) : null,
    })),
    more: job.more,
    notes: job.notes,
    result: job.result,
    ...(job.upload_counts ? { upload: uploadView(job.upload_counts) } : {}),
  };
}

export function jobRoutes(platform: Pick<Platform, "stuckMinutes">, data: Data) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({
    maxSize: 8 * 1024,
    onError: (c) => c.json({ error: "too_large" }, 413),
  });

  // The left strip: the person's open jobs and every job that waits for a person, newest first, at most 20.
  api.get("/jobs", async (c) => {
    const money = seesMoney(c.get("person").role);
    const jobs = await data.jobs.open(c.get("person").id);
    return c.json(
      jobsReply.parse({
        jobs: jobs.map((j) => {
          const { steps: _s, more: _m, notes: _n, ...line } = jobView(j, money);
          return line;
        }),
      }),
    );
  });

  // Per worker, what waits and since when, so a stuck queue is seen (a round sat queued an hour unseen, 10 Dec).
  // CA2: ?brain=<slug> narrows it to one Brain. `stuck` counts the stuck jobs, by the rule "Tekrar dene" uses.
  api.get("/queues", async (c) => {
    const brain = c.req.queries("brain");
    if (brain !== undefined && (brain.length !== 1 || !slugShape.safeParse(brain[0]).success)) {
      return c.json({ error: "bad_request" }, 400);
    }
    const read = await data.jobs.queues(brain?.[0] ?? null, platform.stuckMinutes ?? null);
    if (!read) return c.json({ error: "not_found" }, 404);
    return c.json(
      queuesReply.parse({
        queues: read.queues,
        ...(read.stuck === null ? {} : { stuck: read.stuck }),
      }),
    );
  });

  api.get("/jobs/:id", async (c) => {
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.json({ error: "not_found" }, 404);
    const job = await data.jobs.read(id);
    if (!job) return c.json({ error: "not_found" }, 404);
    return c.json(jobReply.parse({ job: jobView(job, seesMoney(c.get("person").role)) }));
  });

  api.post("/jobs/:id/notes", small, async (c) => {
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.json({ error: "not_found" }, 404);
    const body = jobNoteBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const note = await data.jobs.note(id, c.get("person").id, body.data.body);
    if (note === "not_found") return c.json({ error: "not_found" }, 404);
    if (note === "job_ended") return c.json({ error: "job_ended" }, 409);
    if (note === "too_many") return c.json({ error: "too_many_requests" }, 409);
    return c.json(jobNoteReply.parse({ note }), 201);
  });

  api.post("/jobs/:id/end", small, async (c) => {
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.json({ error: "not_found" }, 404);
    const ended = await data.jobs.end(id, c.get("person").id);
    if (ended === "not_found") return c.json({ error: "not_found" }, 404);
    if (ended === "job_ended") return c.json({ error: "job_ended" }, 409);
    return c.json(jobEndReply.parse({ job: { id, state: "stopped", stopped: ended.stopped } }));
  });

  // CA3, "Tekrar dene": a stuck job back in line. Only a stuck one; a second press while it waits is not stuck.
  api.post("/jobs/:id/retry", small, async (c) => {
    if (!platform.stuckMinutes) return c.json({ error: "teams_not_loaded" }, 503);
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.json({ error: "not_found" }, 404);
    const done = await data.jobs.retry(id, c.get("person").id, platform.stuckMinutes);
    if (done === "not_found") return c.json({ error: "not_found" }, 404);
    if (typeof done === "string") return c.json({ error: done }, 409);
    return c.json(jobRetryReply.parse({ job: { id, put_back: done.put_back } }));
  });

  return api;
}
