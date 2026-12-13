// Contract list 7, line 2 (Önerilen, GET /api/suggestions), signed in to the database as hq_access. The rule is read
// through the data module with every line kept (the database is its own now; the rule is read through every line), then the route is read for
// its roles. Every number comes from config/research.yaml and the budget rows: the tests read them, never copy them.
// Örnek data only.

import { suggestionsReply } from "@hq/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SignedIn } from "../../src/auth/sign-in.js";
import { createData } from "../../src/data/index.js";
import { memberPool } from "../../src/data/tx.js";
import { brainMonthOf } from "../../src/model/index.js";
import { nodePool } from "../../src/platform/node.js";
import { apiRoutes } from "../../src/routes/api.js";
import { readResearchConfig } from "../../src/work/research-config.js";
import { devSettings, ORIGIN } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

const founder = `${unique("founder")}@example.com`;
const engineer = `${unique("engineer")}@example.com`;
const config = readResearchConfig();
let h: ReturnType<typeof harness>;
let questions: number;
let caps: Record<string, number>;

async function brain(input: { phase?: string | null; life?: "paused"; card?: unknown } = {}) {
  const slug = unique("ornek-oneri");
  const rows = await owner<{ id: string }>(
    `insert into brain (kind, slug, name, state, phase, card)
     values ('company', $1, $2, 'prospect', $3, $4) returning id::text`,
    [
      slug,
      `Örnek Öneri ${slug}`,
      input.phase ?? null,
      input.card ? JSON.stringify(input.card) : null,
    ],
  );
  const id = rows[0]?.id ?? "";
  if (input.life) await owner("update brain set life = $2 where id = $1", [id, input.life]);
  return { id, slug };
}

/** A research round's root, started `daysAgo` days ago. */
async function round(brainId: string, daysAgo: number) {
  await owner(
    `insert into task (worker, kind, trigger, state, brain_id, created_at)
     values ('research-plan', 'research', 'hand', 'done', $1, now() - make_interval(days => $2))`,
    [brainId, daysAgo],
  );
}

async function answer(brainId: string, n: number) {
  const qs = await owner<{ code: string; section_code: string }>(
    "select code, section_code from question where brain_kind = 'company' order by pos, code limit $1",
    [n],
  );
  for (const q of qs) {
    await owner(
      `insert into claim (brain_id, kind, section_code, question_code, short, body, origin, state)
       values ($1, 'fact', $2, $3, 'Örnek kısa', 'Örnek cümle.', 'hand', 'live')`,
      [brainId, q.section_code, q.code],
    );
  }
}

/** Every line of the rule, for these Brains only, with the config's numbers changed as given. */
async function linesOf(ids: string[], change: Partial<typeof config.suggestions> = {}) {
  const now = new Date();
  const all = await h.data.suggestions({
    now,
    month: brainMonthOf(now, "UTC"),
    settings: { ...config.suggestions, lines: 100_000, ...change },
  });
  return all.filter((l) => ids.includes(l.brain.id));
}

beforeAll(async () => {
  h = harness(devSettings(founder), { research: config });
  await addPerson(h.data, { email: founder, name: "Örnek Kurucu", role: "founder" });
  await addPerson(h.data, { email: engineer, name: "Örnek Mühendis", role: "engineer" });
  questions =
    (
      await owner<{ n: number }>(
        "select count(*)::int as n from question where brain_kind = 'company'",
      )
    )[0]?.n ?? 0;
  const rows = await owner<{ scope: string; usd: string }>(
    "select scope, usd::text from budget where scope like 'run:%'",
  );
  caps = Object.fromEntries(rows.map((r) => [r.scope.slice(4), Number(r.usd)]));
});
afterAll(() => h.end());

describe("line 2: the rule", () => {
  it("a Brain with open questions and no round lately gets a round; deep from deep_from questions", async () => {
    const b = await brain();
    const standard = await linesOf([b.id], { deepFrom: questions + 1 });
    expect(standard).toEqual([
      {
        kind: "round",
        brain: { id: b.id, slug: b.slug, name: `Örnek Öneri ${b.slug}` },
        title: "Araştırma turu (standart)",
        depth: "standard",
        open_questions: questions,
        fields: null,
        files: null,
        cost_usd: caps.standard,
        cost_kind: "at_most",
      },
    ]);
    const deep = await linesOf([b.id], { deepFrom: questions });
    expect(deep[0]).toMatchObject({
      title: "Araştırma turu (derin)",
      depth: "deep",
      cost_usd: caps.deep,
    });
  });

  it("a round inside quiet_days takes the round line away; an older one does not", async () => {
    const old = await brain();
    await round(old.id, config.suggestions.quietDays + 1);
    expect((await linesOf([old.id])).map((l) => l.kind)).toEqual(["round"]);
    const fresh = await brain();
    await round(fresh.id, 1);
    expect(await linesOf([fresh.id])).toEqual([]);
  });

  it("a card with unknown fields gets Şirket kartını tamamla at the card depth's cap", async () => {
    const card = {
      title: "Örnek",
      tags: [],
      groups: [
        {
          key: "who",
          fields: [
            { label: "Kuruluş", value: null, state: null },
            { label: "Merkez", value: "Örnek Şehir", state: "found" },
          ],
        },
        { key: "shape", fields: [{ label: "Çalışan", value: null, state: null }] },
      ],
      voice: null,
      for_us: [],
    };
    const b = await brain({ card });
    await round(b.id, 1);
    expect(await linesOf([b.id])).toEqual([
      expect.objectContaining({
        kind: "card",
        title: "Şirket kartını tamamla",
        depth: config.suggestions.cardDepth,
        fields: 2,
        cost_usd: caps[config.suggestions.cardDepth],
        cost_kind: "at_most",
      }),
    ]);
  });

  it("files that could not be read: N times the mean read step, or no cost with no read step", async () => {
    const b = await brain();
    await round(b.id, 1);
    await owner(
      `insert into record (brain_id, kind, origin, title, sensitivity, state)
       values ($1, 'file', 'upload', 'Örnek bozuk 1.pdf', 3, 'failed'),
              ($1, 'file', 'upload', 'Örnek bozuk 2.pdf', 3, 'failed'),
              ($1, 'file', 'upload', 'Örnek iyi.pdf', 3, 'read')`,
      [b.id],
    );
    expect(await linesOf([b.id])).toEqual([
      expect.objectContaining({
        kind: "reread",
        title: "2 dosyayı yeniden oku",
        files: 2,
        cost_usd: null,
        cost_kind: null,
      }),
    ]);
    const worker = config.suggestions.readWorkers[0] ?? "";
    const readTask = async () =>
      (
        await owner<{ id: string }>(
          "insert into task (worker, trigger, state, brain_id) values ($2, 'hand', 'done', $1) returning id::text",
          [b.id, worker],
        )
      )[0]?.id;
    const one = await readTask();
    const two = await readTask();
    // One file read in two calls (0.4 + 0.6 = 1.0), another in one call (2.0), inside read_days; a note step and an
    // old step outside count for nothing. A file's read is 1.5 on average, so two files are about 3.
    await owner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, at)
       values ($1, 1, $3, $4, 'model', 'read', 0.4, now() - interval '1 day'),
              ($1, 2, $3, $4, 'model', 'read', 0.6, now() - interval '2 days'),
              ($1, 3, $3, $4, 'note', 'wrote', 0, now() - interval '2 days'),
              ($2, 1, $3, $4, 'model', 'read', 2, now() - interval '1 day'),
              ($2, 2, $3, $4, 'model', 'read', 9, now() - make_interval(days => $5))`,
      [one, two, b.id, worker, config.suggestions.readDays + 1],
    );
    // A file from a share link that could not be read counts too.
    await owner(
      `insert into record (brain_id, kind, origin, title, sensitivity, state)
       values ($1, 'file', 'share_link', 'Örnek bozuk 3.pdf', 3, 'failed')`,
      [b.id],
    );
    expect((await linesOf([b.id]))[0]).toMatchObject({
      title: "3 dosyayı yeniden oku",
      files: 3,
      cost_usd: 4.5,
      cost_kind: "about",
    });
  });

  it("a paused, archived or at-allowance Brain gets none", async () => {
    const paused = await brain({ life: "paused" });
    const archived = await brain();
    await owner("update brain set life = 'archived' where id = $1", [archived.id]);
    const full = await brain();
    await owner(
      "insert into package (brain_id, month_usd, storage_bytes, starts_on) values ($1, 2, 1000, '2000-01-01')",
      [full.id],
    );
    const task = await owner<{ id: string }>(
      "insert into task (worker, trigger, state, brain_id) values ('ornek-isci', 'hand', 'done', $1) returning id::text",
      [full.id],
    );
    await owner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, at)
       values ($1, 1, $2, 'ornek-isci', 'model', 'read', 2, now())`,
      [task[0]?.id, full.id],
    );
    expect(await linesOf([paused.id, archived.id, full.id])).toEqual([]);
    // Under its allowance the same Brain gets its line.
    await owner(
      `insert into package_lift (brain_id, month, amount_usd, reason, created_by)
       select $1, date_trunc('month', now() at time zone 'UTC')::date, 1, 'Örnek ek', p.id
         from person p where p.email = $2`,
      [full.id, founder],
    );
    expect((await linesOf([full.id])).map((l) => l.kind)).toEqual(["round"]);
    // Ask's reserve is kept back: the wrapper stops other work at package plus lifts less the reserve.
    const reserved = await brain();
    await owner(
      "insert into package (brain_id, month_usd, ask_reserve_usd, storage_bytes, starts_on) values ($1, 10, 2, 1000, '2000-01-01')",
      [reserved.id],
    );
    const rt = await owner<{ id: string }>(
      "insert into task (worker, trigger, state, brain_id) values ('ornek-isci', 'hand', 'done', $1) returning id::text",
      [reserved.id],
    );
    await owner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, at)
       values ($1, 1, $2, 'ornek-isci', 'model', 'read', 8.5, now())`,
      [rt[0]?.id, reserved.id],
    );
    expect(await linesOf([reserved.id])).toEqual([]);
  });

  it("Brains that wait on nobody come first, then by open questions; lines stops the list", async () => {
    const waits = await brain({ phase: "P2" }); // its request is open: it waits on someone
    const fewer = await brain();
    await answer(fewer.id, 1);
    const more = await brain();
    const lines = await linesOf([waits.id, fewer.id, more.id]);
    expect(lines.map((l) => l.brain.id)).toEqual([more.id, fewer.id, waits.id]);
    expect(lines.map((l) => l.open_questions)).toEqual([questions, questions - 1, questions]);
    expect((await linesOf([waits.id, fewer.id, more.id], { lines: 2 })).length).toBeLessThanOrEqual(
      2,
    );
  });
});

/** A customer's app for one Brain, made as customer-face.test.ts makes one: the request reaches the routes. */
async function customerApp(brainId: string) {
  const pool = nodePool(ACCESS_URL, () => {});
  const ours = createData(pool);
  const app2 = harness(devSettings(founder), { research: config });
  const { person } = await ours.addPerson({
    email: `${unique("ornek-musteri")}@example.com`,
    name: "Örnek Müşteri",
    role: "customer",
  });
  const boss = await asOwner<{ id: string }>("select id::text from person where email = $1", [
    founder,
  ]);
  const now = new Date();
  await ours.addMember({
    brainId,
    personId: person.id,
    role: "owner",
    addedBy: boss[0]?.id ?? "",
    now,
  });
  const session = await ours.startSession({
    personId: person.id,
    tokenSha256: unique("token"),
    now,
    expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    ip: null,
    agent: null,
  });
  const door: MiddlewareHandler<SignedIn> = async (c, next) => {
    c.set("person", person);
    c.set("session", session);
    return next();
  };
  const app = new Hono();
  app.route("/api", apiRoutes(app2.platform, createData(memberPool(pool, session)), door));
  return {
    app,
    done: async () => {
      await app2.end();
      await pool.end();
    },
  };
}

describe("line 2: the route", () => {
  it("gives a founder and an engineer at most `lines` lines, each in the contract's shape", async () => {
    await brain();
    for (const email of [founder, engineer]) {
      const one = harness(devSettings(email), { research: config });
      try {
        const r = await one.call("/api/suggestions");
        expect(r.status).toBe(200);
        const reply = suggestionsReply.parse(r.json);
        expect(reply.lines.length).toBeGreaterThan(0);
        expect(reply.lines.length).toBeLessThanOrEqual(config.suggestions.lines);
      } finally {
        await one.end();
      }
    }
  });

  it("refuses Onlar, a guest at sign-in and a customer of a Brain, with nothing of any Brain", async () => {
    const b = await brain();
    for (const view of ["owner", "member"]) {
      const r = await h.call("/api/suggestions", { headers: { "x-hq-view": view } });
      expect(r.status).toBe(403);
      expect(r.json).toEqual({ error: "not_allowed" });
    }
    const guest = `${unique("guest")}@example.com`;
    await addPerson(h.data, { email: guest, name: "Örnek Misafir", role: "guest" });
    const g = harness(devSettings(guest), { research: config });
    try {
      expect((await g.call("/api/suggestions")).status).toBe(403);
    } finally {
      await g.end();
    }
    const { app, done } = await customerApp(b.id);
    try {
      const reply = await app.request(`${ORIGIN}/api/suggestions`, {
        headers: { accept: "application/json", "sec-fetch-site": "same-origin" },
      });
      expect(reply.status).toBe(403);
      const text = await reply.text();
      expect(JSON.parse(text)).toEqual({ error: "not_allowed" });
      expect(text).not.toContain(b.slug);
      expect(text).not.toContain("$");
    } finally {
      await done();
    }
  });

  it("answers 503 research_down without the research config", async () => {
    const none = harness(devSettings(founder));
    try {
      const r = await none.call("/api/suggestions");
      expect(r.status).toBe(503);
    } finally {
      await none.end();
    }
  });
});
