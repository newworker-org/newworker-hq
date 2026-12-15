// Reports: the reads and the ask (B6A), against a real database through the real app, as a signed-in founder.
// Örnek data only. Reports are planted by SQL as the owner, in the order the guard allows: insert, links,
// `set constraints report_cites_linked immediate`, freeze. It changes the month's cap and the reporter's card, so it
// runs in a database of its own (vitest.config.ts, OWN_DATABASE). It prints its times.

import {
  apiError,
  GROUPS_MAX,
  groupsReply,
  isReportSheet,
  newBrainReply,
  REPORT_TITLE_MAX,
  reportListReply,
  reportReply,
  reportsReply,
  taskStarted,
} from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPORTS_SQL, titleOf } from "../../src/data/reports.js";
import { MONTH_LOCK_WAIT_MS, monthWindow } from "../../src/model/index.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let me = "";

const CARD = {
  worker: "reporter",
  budget: { usd: 1.5, tool_calls: 0, seconds: 1200 },
  writes: [],
  starts_on: ["hand"],
  keep_messages: false,
};

beforeAll(async () => {
  h = harness(devSettings(email));
  me = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
  const have = await asOwner(
    "select 1 from worker_card where worker = 'reporter' and status = 'current'",
  );
  if (have.length === 0) {
    await asOwner(
      "insert into worker_card (worker, n, card, status) values ('reporter', 1, $1::jsonb, 'current')",
      [JSON.stringify(CARD)],
    );
  }
});
afterAll(() => h.end());

const code = (json: unknown) => apiError.parse(json).error;

async function made() {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Rapor ${unique("x")}`, kind: "company" },
  });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

async function type(brainId: string, key: string, base = "org") {
  await asOwner(
    `insert into brain_type (brain_id, key, label, plural, area, base, state, approved_by)
     values ($1, $2, $3, $3, 'B', $4, 'approved', $5)`,
    [brainId, key, `Örnek ${key}`, base, me],
    true,
  );
}

async function thing(brainId: string, typeKey: string | null, merged: string | null = null) {
  const rows = await asOwner<{ id: string }>(
    `insert into thing (brain_id, name, section_code, kind, type_key, merged_into)
     values ($1, 'Örnek Konu', 'B', 'other', $2, $3) returning id::text`,
    [brainId, typeKey, merged],
    true,
  );
  return rows[0]?.id ?? "";
}

async function claim(brainId: string, about: string | null, stated: number | null = null) {
  const rows = await asOwner<{ id: string }>(
    `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state, sensitivity_stated)
     values ($1, 'fact', $2, 'B', 'Örnek', 'Örnek', 'hand', 'live', $3) returning id::text`,
    [brainId, about, stated],
    true,
  );
  return rows[0]?.id ?? "";
}

type Plant = {
  scope: "brain" | "group" | "thing";
  key?: string;
  edition: number;
  room?: boolean;
  level?: number;
  body?: unknown;
  at?: string;
  /** D-R2 (0090): a sheet's topic; a sheet's body needs it. */
  topic?: string;
};

/** A report in the order the guard allows. A level above 1 comes from a linked fact of that level. */
async function plant(brainId: string, p: Plant) {
  const linked = p.level && p.level > 1 ? await claim(brainId, null, p.level) : null;
  const line = (text: string) => ({ text, claims: linked ? [linked] : [] });
  const body = p.body ?? {
    lead: line("Örnek özet"),
    notable: [],
    people: [],
    changed: [],
    gaps: [],
    next: [],
  };
  const client = new pg.Client({ connectionString: OWNER_URL });
  await client.connect();
  try {
    await client.query("begin");
    await client.query("set local hq.all_brains = 'on'");
    const row = await client.query<{ id: string }>(
      `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by, written_at, topic)
       values ($1, $2, $3, $4, $5, $6::jsonb, 1, 'reporter', coalesce($7::timestamptz, now()), $8) returning id::text`,
      [
        brainId,
        p.scope,
        p.key ?? "",
        p.edition,
        p.room ?? false,
        JSON.stringify(body),
        p.at ?? null,
        p.topic ?? null,
      ],
    );
    const id = row.rows[0]?.id ?? "";
    if (linked) {
      await client.query(
        "insert into report_claim (report_id, brain_id, claim_id, used) values ($1, $2, $3, true)",
        [id, brainId, linked],
      );
    }
    await client.query("set constraints report_cites_linked immediate");
    await client.query("update report set frozen = true where brain_id = $1 and id = $2", [
      brainId,
      id,
    ]);
    await client.query("commit");
    return id;
  } finally {
    await client.end();
  }
}

const get = (slug: string, path: string) => h.call(`/api/brains/${slug}/${path}`);
// POST reports is not wired in B6A (the writer is B6B's: a task for these scopes would only fail), so the ask is
// called on the data module, as the route will. It answers the shape of the route's reply.
const ERRORS: Record<string, string> = { archived: "brain_archived", no_room: "budget_reached" };
const ask = async (slug: string, body: { scope: string; key?: string }) => {
  const started = await h.data.reports.ask(slug, {
    scope: body.scope,
    key: body.key,
    personId: me,
    month: monthWindow(h.clock.now()),
    lockWaitMs: MONTH_LOCK_WAIT_MS,
  });
  const status = {
    started: 202,
    bad: 400,
    not_found: 404,
    archived: 409,
    no_room: 429,
  }[started.kind];
  const json =
    started.kind === "started"
      ? { task_id: started.taskId }
      : { error: ERRORS[started.kind] ?? started.kind };
  return { status, json };
};
const tasksOf = (brainId: string) =>
  asOwner<{ id: string; state: string; input: Record<string, unknown>; dedupe: string }>(
    "select id::text, state, input, dedupe from task where brain_id = $1 and worker = 'reporter' order by dedupe",
    [brainId],
  );

describe("the scope check", () => {
  it("answers 400 and 404 on each line of it", async () => {
    const b = await made();
    const other = await made();
    await type(other.id, "orn_tur");
    const t = await thing(b.id, null);
    const merged = await thing(b.id, null, t);
    const foreign = await thing(other.id, null);
    const id = await plant(other.id, { scope: "brain", edition: 1 });
    const bad = [
      "reports?scope=brain&key=x",
      "reports?scope=group",
      "reports?scope=thing&key=not-a-uuid",
      "reports?scope=thing",
      "reports?scope=batch",
      "reports?scope=other",
      // With no query at all it is Raporlar (P.1); a query without a scope is still refused.
      "reports?key=x",
    ];
    for (const path of bad) {
      const r = await get(b.slug, path);
      expect(r.status, path).toBe(400);
      expect(code(r.json)).toBe("bad_request");
    }
    const gone = [
      "reports?scope=group&key=orn_tur",
      `reports?scope=thing&key=${foreign}`,
      `reports?scope=thing&key=${merged}`,
      `reports/${crypto.randomUUID()}`,
      `reports/${id}`,
    ];
    for (const path of gone) expect((await get(b.slug, path)).status, path).toBe(404);
    expect((await get(b.slug, "reports?scope=thing&key=" + t)).status).toBe(200);
    expect((await get(other.slug, "reports?scope=group&key=orn_tur")).status).toBe(200);
    expect((await get(other.slug, `reports/${id}`)).status).toBe(200);
    expect((await get("yok-boyle-bir-defter", "reports?scope=brain")).status).toBe(404);
  });

  it("a person thing is read from level 3 only", async () => {
    const b = await made();
    await type(b.id, "orn_kisi", "role");
    const p = await thing(b.id, "orn_kisi");
    // The route's asker is level 4; a view of level 2 sees no such thing.
    expect(await h.data.reports.list(b.slug, "thing", p, { level: 2, sections: ["B"] })).toBeNull();
    expect(
      await h.data.reports.list(b.slug, "thing", p, { level: 3, sections: ["B"] }),
    ).not.toBeNull();
  });
});

describe("the reads", () => {
  it("latest skips a room edition; editions lists both, newest first", async () => {
    const b = await made();
    await plant(b.id, { scope: "brain", edition: 1, at: "2033-01-01T10:00:00Z" });
    const second = await plant(b.id, { scope: "brain", edition: 2, at: "2033-01-02T10:00:00Z" });
    const room = await plant(b.id, {
      scope: "brain",
      edition: 3,
      room: true,
      at: "2033-01-03T10:00:00Z",
    });
    const r = await get(b.slug, "reports?scope=brain");
    expect(r.status).toBe(200);
    const got = reportsReply.parse(r.json);
    expect(got.latest?.id).toBe(second);
    expect(got.editions.map((e) => e.edition)).toEqual([3, 2, 1]);
    expect(got.editions[0]?.id).toBe(room);
    const one = reportReply.parse((await get(b.slug, `reports/${room}`)).json);
    expect(one.report.room).toBe(true);
    const empty = reportsReply.parse((await get(b.slug, "reports?scope=brain")).json);
    expect(empty.editions).toHaveLength(3);
    const none = await made();
    expect(reportsReply.parse((await get(none.slug, "reports?scope=brain")).json)).toEqual({
      latest: null,
      editions: [],
    });
  });

  it("Raporlar: a Brain with three rounds lists R-0001 to R-0003, newest first, with kind, date and title", async () => {
    const b = await made();
    expect(reportListReply.parse((await get(b.slug, "reports")).json)).toEqual({
      reports: [],
      made: "files",
    });
    const room = await plant(b.id, {
      scope: "brain",
      edition: 1,
      room: true,
      at: "2033-01-01T09:00:00Z",
    });
    const lead = (text: string) => ({
      lead: { text, claims: [] },
      notable: [],
      people: [],
      changed: [],
      gaps: [],
      next: [],
    });
    const ids = [];
    for (const n of [1, 2, 3]) {
      ids.push(
        await plant(b.id, {
          scope: "brain",
          edition: n,
          at: `2033-01-0${n + 1}T10:00:00Z`,
          body: lead(`Örnek tur ${n}`),
        }),
      );
    }
    await type(b.id, "orn_rapor");
    await plant(b.id, { scope: "group", key: "orn_rapor", edition: 1 });
    const r = await get(b.slug, "reports");
    expect(r.status).toBe(200);
    const list = reportListReply.parse(r.json).reports;
    expect(list.map((x) => [x.number, x.kind, x.title])).toEqual([
      [4, "our_view", "Örnek tur 3"],
      [3, "our_view", "Örnek tur 2"],
      [2, "first", "Örnek tur 1"],
      [1, "guest", "Örnek özet"],
    ]);
    expect(list.map((x) => x.id)).toEqual([...ids].reverse().concat(room));
    expect(list[0]).toMatchObject({
      written_at: "2033-01-04T10:00:00.000Z",
      frozen: true,
      // P.3: no PDF address until the loop has printed the file (work/print.ts, 0065 printed_at).
      pdf: null,
      printing: true,
    });
    // A research round started in the Brain names its first report "İlk araştırma raporu" on the screen.
    await asOwner(
      "insert into task (brain_id, worker, kind, trigger, state) values ($1, 'research-plan', 'research', 'hand', 'done')",
      [b.id],
    );
    expect(reportListReply.parse((await get(b.slug, "reports")).json).made).toBe("research");
    // The window's read names the number and the kind; a group report has neither.
    const one = reportReply.parse((await get(b.slug, `reports/${ids[0]}`)).json).report;
    expect([one.number, one.kind]).toEqual([2, "first"]);
    const editions = reportsReply.parse(
      (await get(b.slug, "reports?scope=group&key=orn_rapor")).json,
    );
    expect([editions.latest?.number, editions.latest?.kind]).toEqual([null, null]);
  });

  it("D-R2: a sheet gives its topic and its headline in Raporlar, and its topic in the window and the scope's read", async () => {
    const b = await made();
    const old = await plant(b.id, { scope: "brain", edition: 1, at: "2033-01-01T10:00:00Z" });
    const headline = `Örnek Lojistik\n  ${"ö".repeat(REPORT_TITLE_MAX)}`;
    const sheet = {
      form: "sheet",
      style: "profil",
      topic: "sirket-ozeti",
      headline: { text: headline, claims: [] },
      under: [],
      figures: [],
      readings: [],
      blocks: [],
      sources: [{ kind: "web", count: 3 }],
    };
    const id = await plant(b.id, {
      scope: "brain",
      edition: 2,
      at: "2033-01-02T10:00:00Z",
      body: sheet,
      topic: "sirket-ozeti",
    });
    const list = reportListReply.parse((await get(b.slug, "reports")).json).reports;
    expect(list.map((x) => [x.id, x.topic, x.title])).toEqual([
      [id, "sirket-ozeti", ""],
      [old, null, "Örnek özet"],
    ]);
    expect(list[1]?.headline).toBeNull();
    // Cut as the title is: one line, at most REPORT_TITLE_MAX, ending in "…".
    expect(list[0]?.headline).toBe(titleOf(headline));
    expect(list[0]?.headline?.startsWith("Örnek Lojistik ö")).toBe(true);
    expect(list[0]?.headline).toHaveLength(REPORT_TITLE_MAX);
    const one = reportReply.parse((await get(b.slug, `reports/${id}`)).json).report;
    expect(one.topic).toBe("sirket-ozeti");
    expect(isReportSheet(one.body) && one.body.headline.text).toBe(headline);
    const before = reportReply.parse((await get(b.slug, `reports/${old}`)).json).report;
    expect(before.topic).toBeNull();
    const scoped = reportsReply.parse((await get(b.slug, "reports?scope=brain")).json);
    expect([scoped.latest?.id, scoped.latest?.topic]).toEqual([id, "sirket-ozeti"]);
  });

  it("D-R2: a customer's headline that rests on a fact only we see is empty, as the title is", async () => {
    const b = await made();
    const ours = await asOwner<{ id: string }>(
      `insert into claim (brain_id, kind, section_code, short, body, origin, state, seen_by)
       values ($1, 'fact', 'H', 'Örnek', 'Örnek', 'hand', 'live', 'us') returning id::text`,
      [b.id],
      true,
    );
    const hidden = ours[0]?.id ?? "";
    const sheet = (text: string, claims: string[]) => ({
      form: "sheet",
      style: "profil",
      topic: "sirket-ozeti",
      headline: { text, claims },
      under: [],
      figures: [],
      readings: [],
      blocks: [],
      sources: [],
    });
    // The guest edition (a room sheet, no claim) and the first report (its headline on our H fact).
    const client = new pg.Client({ connectionString: OWNER_URL });
    await client.connect();
    try {
      await client.query("begin");
      await client.query("set local hq.all_brains = 'on'");
      const plain = sheet("Örnek görünen başlık", []);
      await client.query(
        `insert into report (brain_id, scope, edition, room, body, sensitivity, written_by, topic)
         values ($1, 'brain', 1, true, $2::jsonb, 1, 'reporter', 'sirket-ozeti')`,
        [b.id, JSON.stringify(plain)],
      );
      const row = await client.query<{ id: string }>(
        `insert into report (brain_id, scope, edition, body, sensitivity, written_by, topic)
         values ($1, 'brain', 1, $2::jsonb, 1, 'reporter', 'sirket-ozeti') returning id::text`,
        [b.id, JSON.stringify(sheet("Örnek gizli başlık", [hidden]))],
      );
      await client.query(
        "insert into report_claim (report_id, brain_id, claim_id, used) values ($1, $2, $3, true)",
        [row.rows[0]?.id, b.id, hidden],
      );
      await client.query("commit");
    } finally {
      await client.end();
    }
    const asUs = reportListReply.parse(await h.data.reports.all(b.slug)).reports;
    expect(asUs.map((r) => [r.kind, r.topic, r.headline])).toEqual([
      ["first", "sirket-ozeti", "Örnek gizli başlık"],
      ["guest", "sirket-ozeti", "Örnek görünen başlık"],
    ]);
    // A customer at every level, held to the areas they may see: the headline on our fact is empty, the other stays.
    const theirs = reportListReply.parse(
      await h.data.reports.all(b.slug, { level: 4, sections: ["B"] }),
    ).reports;
    expect(theirs.map((r) => [r.kind, r.topic, r.headline])).toEqual([
      ["first", "sirket-ozeti", ""],
      ["guest", "sirket-ozeti", "Örnek görünen başlık"],
    ]);
  });

  it("a report's title is its lead on one line, cut with … past the most", () => {
    expect(titleOf("  Örnek\n  başlık  ")).toBe("Örnek başlık");
    expect(titleOf(null)).toBe("");
    const long = titleOf("ö".repeat(REPORT_TITLE_MAX + 5));
    expect(long).toHaveLength(REPORT_TITLE_MAX);
    expect(long.endsWith("…")).toBe(true);
    // Counted as the contract counts (UTF-16), never cut inside a character.
    const wide = titleOf("😀".repeat(REPORT_TITLE_MAX));
    expect(wide.length).toBeLessThanOrEqual(REPORT_TITLE_MAX);
    expect(wide).toBe(`${"😀".repeat((REPORT_TITLE_MAX - 2) / 2)}…`);
  });

  it("an edition at level 3 is left out for level 2 and shown at level 4", async () => {
    const b = await made();
    await plant(b.id, { scope: "brain", edition: 1, at: "2033-01-01T10:00:00Z" });
    const high = await plant(b.id, {
      scope: "brain",
      edition: 2,
      level: 3,
      at: "2033-01-02T10:00:00Z",
    });
    const level = await asOwner<{ sensitivity: number }>(
      "select sensitivity::int from report where id = $1",
      [high],
      true,
    );
    expect(level[0]?.sensitivity).toBe(3);
    const low = await h.data.reports.list(b.slug, "brain", undefined, {
      level: 2,
      sections: ["B"],
    });
    if (low === null || low === "bad") throw new Error("no read");
    expect(low.editions.map((e) => e.edition)).toEqual([1]);
    expect(low.latest?.edition).toBe(1);
    const full = reportsReply.parse((await get(b.slug, "reports?scope=brain")).json);
    expect(full.latest?.id).toBe(high);
    expect(await h.data.reports.byId(b.slug, high, { level: 2, sections: ["B"] })).toBeNull();
  });

  it("a body that does not parse gives latest null and a log line, never a 500", async () => {
    const b = await made();
    await plant(b.id, { scope: "brain", edition: 1, body: { lead: "yok" } });
    const r = await get(b.slug, "reports?scope=brain");
    expect(r.status).toBe(200);
    const got = reportsReply.parse(r.json);
    expect(got.latest).toBeNull();
    expect(got.editions).toHaveLength(1);
    expect(h.logs.some((l) => l.includes("does not read"))).toBe(true);
  });
});

describe("the ask", () => {
  it("queues one task with the scope, the key and the edition and nothing else; twice is one task", async () => {
    const b = await made();
    const first = await ask(b.slug, { scope: "brain" });
    expect(first.status, JSON.stringify(first.json)).toBe(202);
    const id = taskStarted.parse(first.json).task_id;
    const again = taskStarted.parse((await ask(b.slug, { scope: "brain" })).json);
    expect(again.task_id).toBe(id);
    const tasks = await tasksOf(b.id);
    expect(tasks).toHaveLength(1);
    expect(Object.keys(tasks[0]?.input ?? {}).sort()).toEqual(["edition", "key", "scope"]);
    expect(tasks[0]?.input).toEqual({ scope: "brain", key: "", edition: 1 });
    expect(tasks[0]?.dedupe).toBe(`report:${b.id}:brain:-:1:1`);
    await plant(b.id, { scope: "brain", edition: 1 });
    await asOwner("update task set state = 'done' where id = $1", [id], true);
    const next = await ask(b.slug, { scope: "brain" });
    expect((await tasksOf(b.id)).map((t) => t.input.edition)).toEqual([1, 2]);
    expect(taskStarted.parse(next.json).task_id).not.toBe(id);
  });

  it("two calls at once give one task", async () => {
    const b = await made();
    const [x, y] = await Promise.all([
      ask(b.slug, { scope: "brain" }),
      ask(b.slug, { scope: "brain" }),
    ]);
    expect([x.status, y.status]).toEqual([202, 202]);
    expect(taskStarted.parse(x.json).task_id).toBe(taskStarted.parse(y.json).task_id);
    expect(await tasksOf(b.id)).toHaveLength(1);
  });

  it("a failed task gives k = 2, three failed give no new task and the third's id", async () => {
    const b = await made();
    await type(b.id, "orn_grup");
    const ids: string[] = [];
    for (let k = 1; k <= 3; k++) {
      const r = await ask(b.slug, { scope: "group", key: "orn_grup" });
      expect(r.status).toBe(202);
      const id = taskStarted.parse(r.json).task_id;
      ids.push(id);
      await asOwner("update task set state = 'failed' where id = $1", [id], true);
    }
    expect(new Set(ids).size).toBe(3);
    expect((await tasksOf(b.id)).map((t) => t.dedupe.split(":").pop())).toEqual(["1", "2", "3"]);
    const last = await ask(b.slug, { scope: "group", key: "orn_grup" });
    expect(last.status).toBe(202);
    expect(taskStarted.parse(last.json).task_id).toBe(ids[2]);
    expect(await tasksOf(b.id)).toHaveLength(3);
  });

  it("only failed tries use the three up: done without writing does not count, a newer edition is not blocked", async () => {
    const b = await made();
    await type(b.id, "orn_grup");
    const g = { scope: "group", key: "orn_grup" };
    const settle = async (id: string, state: string) =>
      asOwner("update task set state = $2 where id = $1", [id, state], true);
    // Two tries end done without writing: they hold their dedupes (1, 2) but use no try.
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const id = taskStarted.parse((await ask(b.slug, g)).json).task_id;
      ids.push(id);
      await settle(id, "done");
    }
    // Three more fail (k = 3, 4, 5): now the three tries are spent.
    for (let i = 0; i < 3; i++) {
      const r = await ask(b.slug, g);
      expect(r.status).toBe(202);
      const id = taskStarted.parse(r.json).task_id;
      expect(ids).not.toContain(id);
      ids.push(id);
      await settle(id, "failed");
    }
    expect((await tasksOf(b.id)).map((t) => t.dedupe.split(":").pop())).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
    ]);
    // Blocked: the newest failed try's id, nothing written.
    const blocked = await ask(b.slug, g);
    expect(taskStarted.parse(blocked.json).task_id).toBe(ids[4]);
    expect(await tasksOf(b.id)).toHaveLength(5);
    // A newer edition (the first was written) is not blocked.
    await plant(b.id, { scope: "group", key: "orn_grup", edition: 1 });
    const fresh = await ask(b.slug, g);
    expect(fresh.status).toBe(202);
    const rows = await tasksOf(b.id);
    expect(rows).toHaveLength(6);
    expect(rows.at(-1)?.input.edition).toBe(2);
    expect(taskStarted.parse(fresh.json).task_id).toBe(rows.at(-1)?.id);
  });

  it("refuses: bad scope 400, unknown group 404, archived 409, no room 429, no card throws (the route will answer 500)", async () => {
    const b = await made();
    expect((await ask(b.slug, { scope: "brain", key: "x" })).status).toBe(400);
    expect((await ask(b.slug, { scope: "batch" })).status).toBe(400);
    expect((await ask(b.slug, { scope: "nope" })).status).toBe(400);
    expect((await ask(b.slug, { scope: "group", key: "orn_yok" })).status).toBe(404);
    expect((await ask("yok-boyle-bir-defter", { scope: "brain" })).status).toBe(404);

    const cap = await asOwner<{ usd: string }>(
      "select usd::text from budget where scope = 'month'",
    );
    try {
      await asOwner("update budget set usd = 0 where scope = 'month'");
      const r = await ask(b.slug, { scope: "brain" });
      expect(r.status).toBe(429);
      expect(code(r.json)).toBe("budget_reached");
      expect(await tasksOf(b.id)).toHaveLength(0);
    } finally {
      if (cap[0]) await asOwner("update budget set usd = $1 where scope = 'month'", [cap[0].usd]);
    }

    await asOwner(
      "update worker_card set status = 'retired' where worker = 'reporter' and status = 'current'",
    );
    try {
      await expect(ask(b.slug, { scope: "brain" })).rejects.toThrow(/no current card/);
      expect(await tasksOf(b.id)).toHaveLength(0);
    } finally {
      await asOwner(
        `update worker_card set status = 'current'
          where worker = 'reporter' and n = (select max(n) from worker_card where worker = 'reporter')`,
      );
    }

    const gone = await made();
    await asOwner("update brain set life = 'archived' where id = $1", [gone.id], true);
    const r = await ask(gone.slug, { scope: "brain" });
    expect(r.status).toBe(409);
    expect(code(r.json)).toBe("brain_archived");
  });
});

describe("groups", () => {
  it("come from the kept counts, most facts first, then most things", async () => {
    const b = await made();
    await type(b.id, "orn_a");
    await type(b.id, "orn_b");
    await type(b.id, "orn_c");
    await type(b.id, "orn_bos");
    const a1 = await thing(b.id, "orn_a");
    await thing(b.id, "orn_a");
    const b1 = await thing(b.id, "orn_b");
    await thing(b.id, "orn_b");
    await thing(b.id, "orn_b");
    await thing(b.id, "orn_c");
    for (let i = 0; i < 4; i++) await claim(b.id, a1);
    await claim(b.id, b1);
    const r = await get(b.slug, "groups");
    expect(r.status).toBe(200);
    const got = groupsReply.parse(r.json).groups;
    expect(got.map((g) => [g.key, g.things, g.claims])).toEqual([
      ["orn_a", 2, 4],
      ["orn_b", 3, 1],
      ["orn_c", 1, 0],
    ]);
    expect(got[0]).toMatchObject({ source: "own", area: "B" });
  });

  it("our own Brain has none", async () => {
    const own = await asOwner<{ slug: string }>("select slug from brain where kind = 'own'");
    const slug = own[0]?.slug ?? "";
    expect(groupsReply.parse((await get(slug, "groups")).json)).toEqual({ groups: [] });
  });
});

describe("at scale", () => {
  // Each test plants tens of thousands of rows before it measures, and that set-up may take longer than the
  // default 5 s on a busy machine. So each has a time limit of its own; what is measured stays under 100 ms.
  it("1,000 editions read in one statement on report, under 100 ms, through a keyed index of report", async () => {
    const b = await made();
    await type(b.id, "orn_buyuk");
    await asOwner(
      `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by, written_at)
       select $1, 'group', 'orn_buyuk', g, false,
              '{"lead":{"text":"Örnek","claims":[]},"notable":[],"people":[],"changed":[],"gaps":[],"next":[]}'::jsonb,
              1, 'reporter', '2033-01-01T00:00:00Z'::timestamptz + g * interval '1 minute'
         from generate_series(1, 1000) g`,
      [b.id],
      true,
    );
    for (const key of ["orn_a", "orn_b", "orn_c", "orn_d"]) {
      await asOwner(
        `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
         select $1, 'group', $2, g, false,
                '{"lead":{"text":"Örnek","claims":[]},"notable":[],"people":[],"changed":[],"gaps":[],"next":[]}'::jsonb,
                1, 'reporter'
           from generate_series(1, 30) g`,
        [b.id, key],
        true,
      );
    }
    // Other Brains and scopes beside it, so that a scan of the whole table is not the cheaper plan.
    const other = await made();
    await asOwner(
      `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
       select $1, 'group', 'orn_x' || (g % 300), g, false,
              '{"lead":{"text":"Örnek","claims":[]},"notable":[],"people":[],"changed":[],"gaps":[],"next":[]}'::jsonb,
              1, 'reporter'
         from generate_series(1, 30000) g`,
      [other.id],
      true,
    );
    await asOwner("analyze report", [], true);
    // The plan the planner really takes, with its normal settings, on analyzed data.
    const client = new pg.Client({ connectionString: OWNER_URL });
    await client.connect();
    let plan: { "QUERY PLAN": string }[];
    try {
      await client.query("begin");
      await client.query("set local hq.all_brains = 'on'");
      plan = (await client.query(`explain ${REPORTS_SQL}`, [b.id, "group", "orn_buyuk", 4, 1000]))
        .rows;
      await client.query("rollback");
    } finally {
      await client.end();
    }
    const text = plan.map((r) => r["QUERY PLAN"]).join("\n");
    // report_one_edition holds the same columns as report_latest, and the planner may take either, as an index scan
    // or a bitmap scan: both are keyed. What must never happen is a scan of the whole table.
    expect(text).toMatch(
      /(Bitmap )?Index (Only )?Scan (on|using) (report_latest|report_one_edition)|Bitmap Index Scan on (report_latest|report_one_edition)/,
    );
    expect(text).not.toMatch(/Seq Scan on report\b/);

    const key = "orn_buyuk";
    const type_ = await asOwner<{ n: string }>(
      "select count(*)::text as n from report where brain_id = $1 and scope_key = $2",
      [b.id, key],
      true,
    );
    expect(type_[0]?.n).toBe("1000");

    let statements = 0;
    const real = h.pool.connect.bind(h.pool);
    const wrapped = new WeakSet<object>();
    (h.pool as { connect: unknown }).connect = async () => {
      const client = await real();
      if (wrapped.has(client)) return client;
      wrapped.add(client);
      const q = client.query.bind(client) as (...a: unknown[]) => unknown;
      (client as { query: unknown }).query = (...a: unknown[]) => {
        if (typeof a[0] === "string" && /\bfrom report\b/.test(a[0])) statements += 1;
        return q(...a);
      };
      return client;
    };
    const slug = b.slug;
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const at = performance.now();
      const r = await get(slug, `reports?scope=group&key=${key}`);
      times.push(Math.round(performance.now() - at));
      expect(r.status).toBe(200);
    }
    (h.pool as { connect: unknown }).connect = real;
    expect(statements).toBe(5);
    const best = Math.min(...times);
    console.log(`GET reports, 1,000 editions: ${times.join(", ")} ms (fastest ${best})`);
    expect(best).toBeLessThan(100);
  }, 60_000);

  it("50 types with 20,000 things: GET groups in two statements, under 100 ms", async () => {
    const b = await made();
    await asOwner(
      `insert into brain_type (brain_id, key, label, plural, area, base, state, approved_by)
       select $1, 'orn_t' || g, 'Örnek ' || g, 'Örnek ' || g, 'B', 'org', 'approved', $2 from generate_series(1, 50) g`,
      [b.id, me],
      true,
    );
    await asOwner(
      `insert into thing (brain_id, name, section_code, kind, type_key)
       select $1, 'Örnek ' || g, 'B', 'other', 'orn_t' || (1 + g % 50) from generate_series(1, 20000) g`,
      [b.id],
      true,
    );
    await asOwner("analyze thing", [], true);
    let statements = 0;
    const real = h.pool.connect.bind(h.pool);
    const wrapped = new WeakSet<object>();
    (h.pool as { connect: unknown }).connect = async () => {
      const client = await real();
      if (wrapped.has(client)) return client;
      wrapped.add(client);
      const q = client.query.bind(client) as (...a: unknown[]) => unknown;
      (client as { query: unknown }).query = (...a: unknown[]) => {
        if (typeof a[0] === "string" && /(from brain_type|tally_sum)/.test(a[0])) statements += 1;
        return q(...a);
      };
      return client;
    };
    const times: number[] = [];
    let count = 0;
    for (let i = 0; i < 5; i++) {
      const at = performance.now();
      const r = await get(b.slug, "groups");
      times.push(Math.round(performance.now() - at));
      count = groupsReply.parse(r.json).groups.length;
    }
    (h.pool as { connect: unknown }).connect = real;
    expect(count).toBe(GROUPS_MAX);
    expect(statements).toBe(10);
    const best = Math.min(...times);
    console.log(`GET groups, 50 types, 20,000 things: ${times.join(", ")} ms (fastest ${best})`);
    expect(best).toBeLessThan(100);
  }, 60_000);
});
