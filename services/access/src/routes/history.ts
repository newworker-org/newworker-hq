// Geçmiş: the log of every act (plan 4, task G.2; table history_line, 0057; api.md "Geçmiş").
//   GET /history                       every Brain and the house's lines
//   GET /history/jobs/:job             a house job's steps
//   GET /brains/:slug/history          one Brain
//   GET /brains/:slug/history/jobs/:job  that Brain's job's steps
// ?format=csv gives the filtered view as a CSV file (at most HISTORY_EXPORT_MAX entries), "Dışa aktar".
// The cost goes only to a role that sees money (auth/money-role.ts); everyone else gets null.

import {
  HISTORY_EXPORT_MAX,
  HISTORY_PAGE,
  type HistoryEntry,
  type HistoryKind,
  historyQuery,
  historyReply,
  historyStepsReply,
  slug as slugShape,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { moneyOf } from "../auth/face.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { HistoryFilter, HistoryPage, HistoryRow } from "../data/history.js";
import type { Data } from "../data/index.js";

const ID = z.guid();

/**
 * What a customer sees of their Brain's Geçmiş: the work on it (steps), decisions, acts on facts, fixes and their
 * undo. Not our settings, life moves, danger acts, lifts (money) or night jobs.
 */
export const CUSTOMER_KINDS: readonly HistoryKind[] = [
  "step",
  "decision",
  "fact",
  "change",
  "undo",
];

/** Every query value once: a name given twice is refused (null). */
function queryOf(c: Context): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const [name, values] of Object.entries(c.req.queries())) {
    if (values.length !== 1) return null;
    out[name] = values[0] as string;
  }
  return out;
}

export function entryOf(row: HistoryRow, money: boolean): HistoryEntry {
  const cost = Number(row.cost_usd);
  return {
    id: row.id,
    job: row.job,
    steps: row.steps,
    at: row.at.toISOString(),
    kind: row.kind,
    act: row.act,
    person: row.person_id === null ? null : { id: row.person_id, name: row.person_name ?? "" },
    worker: row.worker,
    target: row.target,
    result: row.result,
    cost_usd: money && cost > 0 ? cost : null,
    source: row.source,
    source_id: row.source_id,
    // A model's name and a lift's amount are ours: they stay out of the line for a role that does not see money.
    detail: money ? row.detail : withoutMoney(row.detail),
    brain:
      row.brain_slug === null
        ? null
        : { slug: row.brain_slug, name: row.brain_name ?? row.brain_slug },
  };
}

function withoutMoney(detail: Record<string, unknown>): Record<string, unknown> {
  const { model: _model, amount_usd: _amount, ...rest } = detail;
  return rest;
}

/** One CSV field: quoted, quotes doubled, and a leading =, +, - or @ made plain text for a spreadsheet. */
function field(v: string | number | null): string {
  if (v === null) return "";
  const text = String(v);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function csvOf(entries: HistoryEntry[], money: boolean): string {
  const head = [
    "zaman",
    "beyin",
    "tür",
    "ne",
    "kim",
    "neyi",
    "sonuç",
    "adım",
    ...(money ? ["usd"] : []),
  ];
  const lines = entries.map((e) =>
    [
      e.at,
      e.brain?.name ?? "",
      e.kind,
      e.act,
      e.person?.name ?? e.worker ?? "",
      e.target,
      e.result,
      e.steps,
      ...(money ? [e.cost_usd] : []),
    ]
      .map(field)
      .join(","),
  );
  return `${[head.map(field).join(","), ...lines].join("\r\n")}\r\n`;
}

export function historyRoutes(data: Data) {
  const api = new Hono<SignedIn>();

  const filterOf = (c: Context) => {
    const raw = queryOf(c);
    if (raw === null) return null;
    const { format, ...rest } = raw;
    if (format !== undefined && format !== "csv") return null;
    const parsed = historyQuery.safeParse(rest);
    if (!parsed.success) return null;
    const q = parsed.data;
    const filter: HistoryFilter = {
      kinds: q.kinds ?? null,
      who: q.who ?? null,
      from: q.from ?? null,
      to: q.to ?? null,
      q: q.q ?? null,
    };
    return { filter, page: q.page, csv: format === "csv" };
  };

  const answer = async (
    c: Context<SignedIn>,
    read: (f: HistoryFilter, page: number, perPage: number) => Promise<HistoryPage | null>,
  ) => {
    const asked = filterOf(c);
    if (asked === null) return c.json({ error: "bad_request" }, 400);
    // A customer (or Onlar) sees only the kinds about their own work, and gets no CSV (auth/face.ts).
    if (c.get("viewer").side === "customer") {
      if (asked.csv) return c.json({ error: "not_allowed" }, 403);
      asked.filter = {
        ...asked.filter,
        kinds: (asked.filter.kinds ?? CUSTOMER_KINDS).filter((k) => CUSTOMER_KINDS.includes(k)),
      };
    }
    const money = moneyOf(c);
    if (asked.csv) {
      const all = await read(asked.filter, 1, HISTORY_EXPORT_MAX);
      if (all === null) return c.json({ error: "not_found" }, 404);
      return c.body(
        csvOf(
          all.rows.map((r) => entryOf(r, money)),
          money,
        ),
        200,
        {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": 'attachment; filename="gecmis.csv"',
        },
      );
    }
    const got = await read(asked.filter, asked.page, HISTORY_PAGE);
    if (got === null) return c.json({ error: "not_found" }, 404);
    return c.json(
      historyReply.parse({
        entries: got.rows.map((r) => entryOf(r, money)),
        total: got.total,
        page: asked.page,
        per_page: HISTORY_PAGE,
        people: got.people,
        workers: got.workers,
      }),
    );
  };

  api.get("/history", (c) => answer(c, (f, p, n) => data.history.ofHq(f, p, n)));
  api.get("/brains/:slug/history", async (c) => {
    const slug = c.req.param("slug");
    if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
    return answer(c, (f, p, n) => data.history.ofBrain(slug, f, p, n));
  });

  const steps = async (c: Context<SignedIn>, slug: string | null) => {
    const job = c.req.param("job") ?? "";
    if (!ID.safeParse(job).success) return c.json({ error: "not_found" }, 404);
    if (slug !== null && !slugShape.safeParse(slug).success)
      return c.json({ error: "not_found" }, 404);
    const rows = await data.history.jobSteps(slug, job);
    if (rows === null || rows.length === 0) return c.json({ error: "not_found" }, 404);
    const money = moneyOf(c);
    return c.json(historyStepsReply.parse({ steps: rows.map((r) => entryOf(r, money)) }));
  };
  api.get("/history/jobs/:job", (c) => steps(c, null));
  api.get("/brains/:slug/history/jobs/:job", (c) => steps(c, c.req.param("slug") ?? ""));

  return api;
}
