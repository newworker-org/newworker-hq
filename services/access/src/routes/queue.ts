// Bekleyen, the Queue (api.md C7) and the clash groups. The shapes are in packages/contracts (api.ts).
// Every refusal is { error: code }; the one with a sentence for the screen carries `message`.

import {
  clashDecideBody,
  clashDecideReply,
  clashGroupReply,
  clashItemsQuery,
  clashItemsReply,
  decideBody,
  decideReply,
  fileAskReply,
  fileDecideReply,
  queueQuery,
  queueReply,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { moneyOf } from "../auth/face.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import { monthOf } from "../data/package.js";
import { type ListedLine, readCursor } from "../data/queue.js";
import type { Platform } from "../platform/types.js";

const BODY_LIMIT_BYTES = 16 * 1024;
const ID = z.guid();

/** Every query value once: a name given twice is refused (null). */
function queryOf(c: Context): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const [name, values] of Object.entries(c.req.queries())) {
    if (values.length !== 1) return null;
    out[name] = values[0] as string;
  }
  return out;
}

type Line = { cap?: { cap_usd?: number | null; spent_usd?: number | null } | undefined };

/** Contract list 7, line 5: a cap card's dollars go only to a role that sees money; any other gets null in them. */
export function capForRole<L extends Line>(line: L, money: boolean): L {
  if (money || line.cap === undefined) return line;
  return { ...line, cap: { ...line.cap, cap_usd: null, spent_usd: null } };
}

export function queueRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  // F11.3 (gap 5): a job is a team's when its first task's worker is the team's first step (config/teams.yaml), the
  // rule of the team pause (0053). The first team that names a worker first keeps it.
  const teamOf = (worker: string | null | undefined): { key: string; name: string } | null => {
    if (!worker) return null;
    const t = (platform.teams ?? []).find((x) => x.steps[0]?.worker === worker);
    return t ? { key: t.key, name: t.name } : null;
  };
  /**
   * F11.6 (gap 5): where the asking step stands in its team, "adım 3 / 5": the place of its worker among the team's
   * steps, from 1. Null when the team is not known or its steps do not hold that worker.
   */
  const stepOf = (
    team: { key: string } | null,
    worker: string | null | undefined,
  ): { n: number; m: number } | null => {
    if (team === null || !worker) return null;
    const t = (platform.teams ?? []).find((x) => x.key === team.key);
    const i = t?.steps.findIndex((s) => s.worker === worker) ?? -1;
    return t && i >= 0 ? { n: i + 1, m: t.steps.length } : null;
  };
  /**
   * F11.3 (gap 8): the month of a full-month card, read now as GET package reads it. Only on an open 100% line of the
   * current month whose Brain has a package in force; dollars only for a role that sees money.
   */
  const monthMoney = async (line: ListedLine, money: boolean): Promise<ListedLine> => {
    const a = line.allowance;
    if (a?.level !== 100 || line.state !== "open" || line.brain === null) return line;
    if (!money) return { ...line, allowance: { ...a, spent_usd: null, allowance_usd: null } };
    const now = platform.clock.now();
    if (a.month !== monthOf(now, platform.monthZone)) return line;
    const brain = await data.brainBySlug(line.brain.slug);
    if (brain === null) return line;
    const read = await data.packageNow(brain.id, now, platform.monthZone);
    if (read.package === null || read.spent_usd === null) return line;
    const allowance = read.package.month_usd + read.lifts.reduce((n, l) => n + l.amount_usd, 0);
    return {
      ...line,
      allowance: {
        ...a,
        spent_usd: read.spent_usd,
        allowance_usd: Math.round(allowance * 1e6) / 1e6,
      },
    };
  };
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
  const badRequest = (c: Context, message?: string) =>
    c.json({ error: "bad_request", ...(message ? { message } : {}) }, 400);
  const small = bodyLimit({
    maxSize: BODY_LIMIT_BYTES,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });
  const refusal = (c: Context, r: { refused: string; message?: string }) => {
    switch (r.refused) {
      case "not_found":
        return notFound(c);
      case "already_decided":
        return c.json({ error: "already_decided" }, 409);
      case "brain_archived":
        return c.json({ error: "brain_archived" }, 409);
      case "not_allowed":
        return c.json({ error: "not_allowed" }, 403);
      case "room_report_stale":
        return c.json({ error: "room_report_stale" }, 409);
      default:
        return badRequest(c, r.message);
    }
  };

  api.get("/queue", async (c) => {
    const raw = queryOf(c);
    const q = raw === null ? null : queueQuery.safeParse(raw);
    if (!q?.success || (q.data.before_id !== undefined && q.data.before === undefined)) {
      return badRequest(c);
    }
    const page = await data.queue.list({
      brainSlug: q.data.brain ?? null,
      kind: q.data.kind ?? null,
      before: q.data.before ?? null,
      beforeId: q.data.before_id ?? null,
      limit: q.data.limit,
      personId: c.get("person").id,
      seesDanger: c.get("person").role === "founder",
    });
    if (page === null) return badRequest(c); // an unknown Brain slug
    const money = moneyOf(c);
    const items = await Promise.all(
      page.items.map(async (i) => {
        const { job_worker, ask_worker, ...line } = await monthMoney(capForRole(i, money), money);
        const team = teamOf(job_worker);
        const step =
          line.kind === "question" || line.kind === "approve" ? stepOf(team, ask_worker) : null;
        return { ...line, team, ...(step ? { step } : {}) };
      }),
    );
    return c.json(queueReply.parse({ ...page, items }));
  });

  // Contract line E4: the questions of one file for the decision window, and "Hepsini onayla" for the file.
  api.get("/queue/file/:record_id", async (c) => {
    const id = c.req.param("record_id");
    if (!ID.safeParse(id).success) return notFound(c);
    const read = await data.queue.fileItems(id);
    return read === null ? notFound(c) : c.json(fileAskReply.parse(read));
  });

  api.post("/queue/file/:record_id/decide", small, async (c) => {
    const id = c.req.param("record_id");
    if (!ID.safeParse(id).success) return notFound(c);
    const done = await data.queue.decideFile(id, c.get("person").id);
    if ("refused" in done) return refusal(c, done);
    return c.json(fileDecideReply.parse(done.ok));
  });

  api.post("/queue/:id/decide", small, async (c) => {
    const id = c.req.param("id");
    if (!ID.safeParse(id).success) return notFound(c);
    const body = decideBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return badRequest(c);
    // A1.1: a new cap is money. Only a person who sees money sets one (founder, engineer).
    if (body.data.cap_usd !== undefined && !moneyOf(c)) {
      return refusal(c, { refused: "not_allowed" });
    }
    const done = await data.queue.decide(id, c.get("person").id, body.data);
    if ("refused" in done) return refusal(c, done);
    return c.json(decideReply.parse({ item: capForRole(done.ok, moneyOf(c)) }));
  });

  api.get("/brains/:slug/clash-groups/:id", async (c) => {
    const id = c.req.param("id");
    if (!ID.safeParse(id).success) return notFound(c);
    const read = await data.queue.group(c.req.param("slug"), id);
    return read === null ? notFound(c) : c.json(clashGroupReply.parse(read));
  });

  api.get("/brains/:slug/clash-groups/:id/items", async (c) => {
    const id = c.req.param("id");
    if (!ID.safeParse(id).success) return notFound(c);
    const raw = queryOf(c);
    const q = raw === null ? null : clashItemsQuery.safeParse(raw);
    if (!q?.success) return badRequest(c);
    const after = q.data.after === undefined ? null : readCursor(q.data.after);
    if (q.data.after !== undefined && after === null) return badRequest(c);
    const read = await data.queue.groupItems(c.req.param("slug"), id, after, q.data.limit);
    return read === null ? notFound(c) : c.json(clashItemsReply.parse(read));
  });

  api.post("/brains/:slug/clash-groups/:id/decide", small, async (c) => {
    const id = c.req.param("id");
    if (!ID.safeParse(id).success) return notFound(c);
    const body = clashDecideBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return badRequest(c);
    const done = await data.queue.decideGroup(
      c.req.param("slug"),
      id,
      c.get("person").id,
      body.data,
    );
    if ("refused" in done) return refusal(c, done);
    return c.json(clashDecideReply.parse(done.ok));
  });

  return api;
}
