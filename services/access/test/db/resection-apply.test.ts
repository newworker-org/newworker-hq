// Plan 6, S3.2 "Uygula" and "Geri al": a previewed re-sort applied and undone (routes/resections.ts,
// data/resection.ts, data/sections.ts; migrations 0073 and 0074). Against a real database, as hq_access. The model is a stub that
// places each fact where the test wrote by hand: no paid call. Örnek data only.
//
// Done when: on 100 Örnek facts with the right section written by hand, the apply moves exactly the previewed set
// (counts equal, every fact where the set says), and the undo puts every row back (sections, levels, room marks,
// brain_section) while sections_version moves forward. Also: a stale preview is refused, a failing copy stops the act,
// engineers, customers and Onlar get 403, an undo after 30 days is refused, and no share link reads more.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newBrainReply, resectionReply, resectionUndoReply } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guestWork } from "../../src/data/guest.js";
import type { Answer } from "../../src/model/index.js";
import { folderStore, nodeCrypto } from "../../src/platform/node.js";
import type { DbPool, FileStore } from "../../src/platform/types.js";
import { readLoopCard } from "../../src/work/card.js";
import { resectionHandler } from "../../src/work/resection.js";
import type { LoopTask, Tools } from "../../src/work/run.js";
import { devSettings, TestClock } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const CARD = load(readFileSync(join(ROOT, "workers", "resection.yaml"), "utf8"), {
  schema: CORE_SCHEMA,
}) as Record<string, unknown>;
const DRAFT = { N: "Örnek: kira, tesis ve ofis giderleri", H: "Örnek: iç notlar ve fiyatlar" };
const SECTIONS = ["I", "B", "D", "N", "P", "Y", "H", "F"] as const;

const store = folderStore(mkdtempSync(join(tmpdir(), "hq-resection-")));
const failing: FileStore = {
  ...store,
  put: () => Promise.reject(new Error("Örnek: the bucket is down")),
};
const email = `${unique("founder")}@example.com`;
const engineerEmail = `${unique("engineer")}@example.com`;
const customerEmail = `${unique("customer")}@example.com`;
let h: ReturnType<typeof harness>;
let eng: ReturnType<typeof harness>;
let customer: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email), { clock: new TestClock(Date.now()), copies: store });
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
  eng = harness(devSettings(engineerEmail), { copies: store });
  await addPerson(eng.data, { email: engineerEmail, name: "Örnek Mühendis", role: "engineer" });
  customer = harness(devSettings(customerEmail), { copies: store });
  await customer.data.addPerson({ email: customerEmail, name: "Örnek Müşteri", role: "customer" });
  await asOwner(
    `insert into worker_card (worker, n, card, status)
     select 'resection', 1, $1::jsonb, 'current'
      where not exists (select from worker_card where worker = 'resection' and status = 'current')`,
    [JSON.stringify(CARD)],
  );
});
afterAll(async () => {
  await Promise.all([h.end(), eng.end(), customer.end()]);
});

const owner = <R extends Record<string, unknown>>(sql: string, values: unknown[] = []) =>
  asOwner<R>(sql, values, true);

/** A definition written by hand (the PATCH route refuses one since S3.3): the row and one more sections_version. */
async function setByHand(brainId: string, code: string, definition: string) {
  await owner(
    `insert into brain_section (brain_id, code, definition) values ($1, $2, $3)
     on conflict (brain_id, code) do update set definition = excluded.definition`,
    [brainId, code, definition],
  );
  await owner("update brain set sections_version = sections_version + 1 where id = $1", [brainId]);
}

async function made() {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Uygula ${unique("x")}`, kind: "company" },
  });
  expect(reply.status).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

/** A live fact; a room fact is checked (the room asks for it), as the share tests plant them. */
async function fact(brainId: string, section: string, body: string, room = false) {
  const rows = await owner<{ id: string }>(
    `insert into claim (brain_id, kind, section_code, short, body, origin, state, seen_by, trust,
                        check_verdict, checked_by_worker, checked_at)
     values ($1, 'fact', $2, 'Örnek kısa', $3, 'hand', 'live', $4, $5,
             case when $4 = 'room' then 'holds' end, case when $4 = 'room' then 'checker' end,
             case when $4 = 'room' then now() end)
     returning id::text`,
    [brainId, section, body, room ? "room" : "us", room ? "checked" : "draft"],
  );
  return rows[0]?.id as string;
}

/** Every row an apply touches and an undo must put back, as one comparable value. */
async function liveOf(brainId: string) {
  return {
    facts: await owner(
      `select id::text, section_code, state, trust, seen_by, sensitivity, sensitivity_stated from claim
        where brain_id = $1 order by id`,
      [brainId],
    ),
    sections: await owner(
      `select code, name, color, definition from brain_section where brain_id = $1 order by code`,
      [brainId],
    ),
  };
}

const versionOf = async (brainId: string) =>
  (
    await owner<{ v: number }>("select sections_version as v from brain where id = $1", [brainId])
  )[0]?.v as number;

/** The stub model: each fact line "F<n> [<code>] <words>" goes where `to` says for its words, else stays. */
function stubTools(to: Map<string, string>): Tools {
  const step = { n: 0, seq: 0, brain_id: null };
  let calls = 0;
  const ask = async (input: Parameters<Tools["ask"]>[0]): Promise<Answer> => {
    calls += 1;
    const text = String(input.messages.at(-1)?.content ?? "");
    const places: Record<string, string> = {};
    for (const line of text.split("\n")) {
      const m = /^F(\d+) \[([A-Z])\] (.*)$/.exec(line);
      if (m) places[`F${m[1]}`] = to.get((m[3] as string).trim()) ?? (m[2] as string);
    }
    return {
      ok: true,
      costUsd: "0",
      step: { n: calls, seq: calls, brain_id: null },
      message: {
        id: "stub",
        model: "stub",
        role: "assistant",
        content: [{ type: "text", text: JSON.stringify(places) }],
        stop_reason: "end_turn",
        usage: { input_tokens: 10, output_tokens: 10 },
      },
    } as unknown as Answer;
  };
  return { ask, step: async () => step } as unknown as Tools;
}

/** A draft for this Brain, its Önizle, and its run with the stub: the set is ready. */
async function ready(slug: string, brainId: string, to: Map<string, string>) {
  const drafted = await h.call(`/api/brains/${slug}/resections`, {
    method: "POST",
    body: { definitions: DRAFT },
  });
  expect(drafted.status, JSON.stringify(drafted.json)).toBe(201);
  const draft = resectionReply.parse(drafted.json).resection;
  const started = await h.call(`/api/brains/${slug}/resections/${draft.id}/preview`, {
    method: "POST",
  });
  expect(started.status, JSON.stringify(started.json)).toBe(202);
  // Held back from any other test's loop: this test runs it.
  const [task] = await owner<{ id: string }>(
    `update task set wake_at = now() + interval '1 day'
      where id = (select task_id from resection where id = $1) returning id::text`,
    [draft.id],
  );
  const loopTask: LoopTask = {
    id: task?.id as string,
    brainId,
    worker: "resection",
    kind: "manual",
    input: { resection_id: draft.id },
    dryRun: false,
    attempts: 1,
    parentId: null,
  };
  const result = await resectionHandler(h.data)(
    loopTask,
    readLoopCard("resection", CARD),
    stubTools(to),
  );
  expect(result.failed).toBeUndefined();
  const read = await h.call(`/api/brains/${slug}/resections/${draft.id}`);
  const line = resectionReply.parse(read.json).resection;
  expect(line.state).toBe("ready");
  return line;
}

const apply = (who: ReturnType<typeof harness>, slug: string, id: string, body?: unknown) =>
  who.call(`/api/brains/${slug}/resections/${id}/apply`, { method: "POST", body });
const undo = (who: ReturnType<typeof harness>, slug: string, id: string) =>
  who.call(`/api/brains/${slug}/resections/${id}/undo`, { method: "POST" });

/** A small Brain with a ready set of two moves (B to N, D to H). */
async function small() {
  const b = await made();
  const kira = await fact(b.id, "B", "Örnek kira bedeli");
  const not = await fact(b.id, "D", "Örnek iç not");
  await fact(b.id, "B", "Örnek satış");
  const to = new Map([
    ["Örnek kira bedeli", "N"],
    ["Örnek iç not", "H"],
  ]);
  const line = await ready(b.slug, b.id, to);
  expect(line.moves).toBe(2);
  return { b, line, kira, not };
}

const copiesOf = async (brainId: string) =>
  (
    await owner<{ n: number }>("select count(*)::int as n from brain_copy where brain_id = $1", [
      brainId,
    ])
  )[0]?.n;

describe("a re-sort applied and undone (S3.2)", () => {
  // Run twice: as the founder leaves it (the moves out of H and F stay where they are) and with them ticked on purpose.
  it.each([false, true])(
    "on 100 facts with their sections written by hand (out of ours ticked: %s): applied equals the preview, and undo puts every row back",
    async (include) => {
      const b = await made();
      // H has a name of its own: the apply writes its definition and keeps the name; the undo keeps it too.
      const named = await h.call(`/api/brains/${b.slug}/sections/H`, {
        method: "PATCH",
        body: { name: "Örnek Hassas" },
      });
      expect(named.status).toBe(200);
      // 100 facts, from every section. Each odd one moves to a section written here by hand, the even ones stay. Some
      // are for the room, so the undo has room marks to put back.
      const to = new Map<string, string>();
      const want = new Map<string, string>();
      for (let i = 0; i < 100; i++) {
        const from = SECTIONS[i % 8] as string;
        let target = from;
        if (i % 2 === 1) {
          target = SECTIONS[(i + 1 + Math.floor(i / 8)) % 8] as string;
          if (target === from) target = SECTIONS[(i + 1) % 8] as string;
        }
        const body = `Örnek olgu ${i}`;
        const open = !["P", "H", "F"].includes(from);
        const id = await fact(b.id, from, body, open && i % 3 === 0);
        to.set(body, target);
        want.set(id, target);
      }
      const intoP = [...want].filter(([, t]) => t === "P").length;
      const intoUs = [...want].filter(([, t]) => t === "H" || t === "F").length;
      expect(intoP).toBeGreaterThan(0);
      expect(intoUs).toBeGreaterThan(0);
      const before = await liveOf(b.id);
      const startFacts = new Map(before.facts.map((f) => [f.id as string, f]));
      const expectedMoves = [...want].filter(([id, t]) => startFacts.get(id)?.section_code !== t);
      expect(expectedMoves).toHaveLength(50);
      // The moves out of ours only (H, F) into a section customers see: a group of their own, off unless ticked.
      const ours = new Set(["H", "F"]);
      const group = expectedMoves.filter(
        ([id, t]) => ours.has(startFacts.get(id)?.section_code as string) && !ours.has(t),
      );
      expect(group.length).toBeGreaterThan(0);
      const grouped = new Set(group.map(([id]) => id));
      const willMove = include ? 50 : 50 - group.length;
      const where = (id: string) =>
        grouped.has(id) && !include ? startFacts.get(id)?.section_code : want.get(id);
      const v0 = await versionOf(b.id);

      const preview = await ready(b.slug, b.id, to);
      expect(preview.moves).toBe(50);
      expect(preview.out_of_ours).toMatchObject({ count: group.length, customer_sees: true });
      expect(preview.out_of_ours?.examples).toHaveLength(Math.min(10, group.length));
      for (const e of preview.out_of_ours?.examples ?? [])
        expect(grouped.has(e.claim_id)).toBe(true);
      expect(preview.based_on).toBe(v0);
      expect(await liveOf(b.id)).toEqual(before);

      // Uygula.
      const applied = await apply(
        h,
        b.slug,
        preview.id,
        include ? { include_out_of_ours: true } : undefined,
      );
      expect(applied.status, JSON.stringify(applied.json)).toBe(200);
      const line = resectionReply.parse(applied.json).resection;
      expect(line).toMatchObject({ state: "applied", sections_version: v0 + 1, moves: 50 });
      expect(line.applied_at).not.toBeNull();
      expect(line.undo_until).not.toBeNull();
      expect(Date.parse(line.undo_until as string) - Date.parse(line.applied_at as string)).toBe(
        30 * 24 * 60 * 60 * 1000,
      );

      // Every fact where the set says (the group stays in H or F unless ticked); the counts per section are the
      // preview's "after" when ticked, its "after_default" when not.
      const after = await liveOf(b.id);
      for (const f of after.facts)
        expect(f.section_code, f.id as string).toBe(where(f.id as string));
      const changed = after.facts.filter(
        (f) => f.section_code !== startFacts.get(f.id as string)?.section_code,
      );
      expect(changed).toHaveLength(willMove);
      for (const c of preview.counts ?? []) {
        expect(after.facts.filter((f) => f.section_code === c.code).length, c.code).toBe(
          include ? c.after : c.after_default,
        );
      }
      // Levels: into P level 3; into H or F ours only; a room fact moved into P loses its mark too.
      for (const f of after.facts) {
        if (f.section_code === "P") expect(f.sensitivity, f.id as string).toBe(3);
        if (["H", "F", "P"].includes(f.section_code as string)) expect(f.seen_by).toBe("us");
      }
      // The draft's definitions are live; H keeps its own name; the version went up once.
      expect(after.sections).toEqual([
        { code: "H", name: "Örnek Hassas", color: null, definition: DRAFT.H },
        { code: "N", name: null, color: null, definition: DRAFT.N },
      ]);
      expect(await versionOf(b.id)).toBe(v0 + 1);
      // A copy came first.
      const copies = await owner<{ why: string }>(
        "select why from brain_copy where brain_id = $1",
        [b.id],
      );
      expect(copies).toEqual([{ why: "resort" }]);
      // One Geçmiş line, with codes and counts only.
      const lines = await owner<{ kind: string; act: string; source: string; detail: unknown }>(
        `select kind, act, source, detail from history_line
        where brain_id = $1 and source_id = $2 order by at`,
        [b.id, preview.id],
      );
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        kind: "setting",
        act: "resection_apply",
        source: "brain_section",
        detail: {
          moved: willMove,
          codes: ["H", "N"],
          out_of_ours: include ? group.length : 0,
          out_of_ours_left: include ? 0 : group.length,
        },
      });
      expect(JSON.stringify(lines[0]?.detail)).not.toContain("Örnek");
      // The sections read says N and H changed with this apply.
      const sections = await h.call(`/api/brains/${b.slug}/sections`);
      const listed = (sections.json as { sections: { code: string; changed: unknown }[] }).sections;
      expect(listed.find((s) => s.code === "N")?.changed).not.toBeNull();
      // A second Uygula: the set is not ready any more.
      const twice = await apply(h, b.slug, preview.id);
      expect(twice.status).toBe(409);
      expect(twice.json).toEqual({ error: "not_ready" });

      // Geri al: every row back, the version forward again.
      const undone = await undo(h, b.slug, preview.id);
      expect(undone.status, JSON.stringify(undone.json)).toBe(200);
      const back = resectionUndoReply.parse(undone.json);
      expect(back.left).toBe(0);
      expect(back.resection).toMatchObject({
        state: "undone",
        sections_version: v0 + 2,
        undo_until: null,
        stale: false,
      });
      expect(await liveOf(b.id)).toEqual(before);
      expect(await versionOf(b.id)).toBe(v0 + 2);
      const all = await owner<{ act: string }>(
        "select act from history_line where brain_id = $1 and source_id = $2 order by at",
        [b.id, preview.id],
      );
      expect(all.map((l) => l.act)).toEqual(["resection_apply", "resection_undo"]);
      const again = await undo(h, b.slug, preview.id);
      expect(again.status).toBe(409);
      expect(again.json).toEqual({ error: "not_applied" });

      // A customer's Geçmiş (Onlar) shows neither line.
      const theirs = await h.call(`/api/brains/${b.slug}/history`, {
        headers: { "x-hq-view": "owner" },
      });
      expect(theirs.status).toBe(200);
      expect(JSON.stringify(theirs.json)).not.toContain("resection");
    },
    60_000,
  );

  it("refuses a stale preview: the definitions moved, a fact moved, or a fact left live; nothing is copied", async () => {
    // The definitions changed by hand after the preview.
    const one = await small();
    await setByHand(one.b.id, "D", "Örnek: başka bir tanım");
    const stale = await apply(h, one.b.slug, one.line.id);
    expect(stale.status).toBe(409);
    expect(stale.json).toEqual({ error: "stale" });

    // A fact of the set is no longer where the run read it.
    const two = await small();
    await owner("update claim set section_code = 'Y' where id = $1", [two.kira]);
    const moved = await apply(h, two.b.slug, two.line.id);
    expect(moved.status).toBe(409);
    expect(moved.json).toEqual({ error: "set_changed" });

    // A fact of the set left live.
    const three = await small();
    await owner("update claim set state = 'closed' where id = $1", [three.not]);
    const closed = await apply(h, three.b.slug, three.line.id);
    expect(closed.status).toBe(409);
    expect(closed.json).toEqual({ error: "set_changed" });

    // A fact of the set went: its move went with it, and the count no longer holds.
    const four = await small();
    await owner("delete from claim where id = $1", [four.not]);
    const gone = await apply(h, four.b.slug, four.line.id);
    expect(gone.status).toBe(409);
    expect(gone.json).toEqual({ error: "set_changed" });

    for (const x of [one, two, three, four]) {
      expect(await copiesOf(x.b.id)).toBe(0);
      const [r] = await owner<{ state: string }>("select state from resection where id = $1", [
        x.line.id,
      ]);
      expect(r?.state).toBe("ready");
    }

    // A draft not previewed is not ready.
    const b = await made();
    await fact(b.id, "B", "Örnek satış");
    const drafted = await h.call(`/api/brains/${b.slug}/resections`, {
      method: "POST",
      body: { definitions: DRAFT },
    });
    const draft = resectionReply.parse(drafted.json).resection;
    const odd = await apply(h, b.slug, draft.id, { include_out_of_ours: "evet" });
    expect(odd.status).toBe(400);
    const early = await apply(h, b.slug, draft.id);
    expect(early.status).toBe(409);
    expect(early.json).toEqual({ error: "not_ready" });
  }, 60_000);

  it("two Uygula at once: one applies, the other is refused; a fact changed while the apply waits is seen", async () => {
    const one = await small();
    const both = await Promise.all([
      apply(h, one.b.slug, one.line.id),
      apply(h, one.b.slug, one.line.id),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(both.find((r) => r.status === 409)?.json).toEqual({ error: "not_ready" });
    const applied = resectionReply.parse(both.find((r) => r.status === 200)?.json).resection;
    expect(applied.stale).toBe(false);
    expect(await versionOf(one.b.id)).toBe(applied.based_on + 1);

    // Another writer holds a fact of the set, moved, and not yet committed: the apply waits for it, then sees it.
    const two = await small();
    const c = new pg.Client({ connectionString: OWNER_URL });
    await c.connect();
    try {
      await c.query("begin");
      await c.query("set local hq.all_brains = 'on'");
      await c.query("update claim set section_code = 'Y' where id = $1", [two.kira]);
      let settled = false;
      const pending = apply(h, two.b.slug, two.line.id).then((r) => {
        settled = true;
        return r;
      });
      await new Promise((done) => setTimeout(done, 700));
      expect(settled).toBe(false);
      await c.query("commit");
      const got = await pending;
      expect(got.status).toBe(409);
      expect(got.json).toEqual({ error: "set_changed" });
    } finally {
      await c.end();
    }
    const [kira] = await owner<{ section_code: string }>(
      "select section_code from claim where id = $1",
      [two.kira],
    );
    expect(kira?.section_code).toBe("Y");
    expect(await copiesOf(two.b.id)).toBe(0);
  }, 60_000);

  it("Geri al leaves a fact moved by hand since, and one that may no longer carry its room mark, and counts them", async () => {
    const b = await made();
    const kira = await fact(b.id, "B", "Örnek kira bedeli");
    const roomy = await fact(b.id, "B", "Örnek paylaşılan not", true);
    const other = await fact(b.id, "D", "Örnek iç not");
    const to = new Map([
      ["Örnek kira bedeli", "N"],
      ["Örnek paylaşılan not", "H"],
      ["Örnek iç not", "H"],
    ]);
    const line = await ready(b.slug, b.id, to);
    expect(line.moves).toBe(3);
    expect((await apply(h, b.slug, line.id)).status).toBe(200);
    // By hand after the apply: one fact moved on, and the fact that lost its room mark became an idea (never room).
    await owner("update claim set section_code = 'Y' where id = $1", [kira]);
    await owner("update claim set kind = 'idea' where id = $1", [roomy]);
    const undone = await undo(h, b.slug, line.id);
    expect(undone.status, JSON.stringify(undone.json)).toBe(200);
    const back = resectionUndoReply.parse(undone.json);
    expect(back.left).toBe(2);
    const rows = new Map(
      (
        await owner<{ id: string; section_code: string; seen_by: string }>(
          "select id::text, section_code, seen_by from claim where brain_id = $1",
          [b.id],
        )
      ).map((r) => [r.id, r]),
    );
    expect(rows.get(kira)).toMatchObject({ section_code: "Y" });
    expect(rows.get(roomy)).toMatchObject({ section_code: "H", seen_by: "us" });
    expect(rows.get(other)).toMatchObject({ section_code: "D" });
    const [l] = await owner<{ detail: { left: number } }>(
      "select detail from history_line where source_id = $1 and act = 'resection_undo'",
      [line.id],
    );
    expect(l?.detail.left).toBe(2);
  }, 60_000);

  it("a copy that fails stops the act: nothing changes", async () => {
    const { b, line } = await small();
    const before = await liveOf(b.id);
    const v = await versionOf(b.id);
    const broken = harness(devSettings(email), { copies: failing });
    const noStore = harness(devSettings(email));
    try {
      for (const who of [broken, noStore]) {
        const got = await apply(who, b.slug, line.id);
        expect(got.status).toBe(503);
        expect(got.json).toEqual({ error: "copy_failed" });
      }
    } finally {
      await Promise.all([broken.end(), noStore.end()]);
    }
    expect(await liveOf(b.id)).toEqual(before);
    expect(await versionOf(b.id)).toBe(v);
    const [r] = await owner<{ state: string }>("select state from resection where id = $1", [
      line.id,
    ]);
    expect(r?.state).toBe("ready");
    const lines = await owner("select 1 from history_line where source_id = $1", [line.id]);
    expect(lines).toHaveLength(0);
  }, 60_000);

  it("refuses an engineer, a customer's person and Onlar on apply and undo", async () => {
    const { b, line } = await small();
    const before = await liveOf(b.id);
    for (const path of [
      `/api/brains/${b.slug}/resections/${line.id}/apply`,
      `/api/brains/${b.slug}/resections/${line.id}/undo`,
    ]) {
      expect((await eng.call(path, { method: "POST" })).status, path).toBe(403);
      expect((await customer.call(path, { method: "POST" })).status, path).toBe(403);
      for (const view of ["owner", "member"]) {
        const asThem = await h.call(path, { method: "POST", headers: { "x-hq-view": view } });
        expect(asThem.status, `${view} ${path}`).toBe(403);
      }
    }
    expect(await liveOf(b.id)).toEqual(before);
    expect(await copiesOf(b.id)).toBe(0);
  }, 60_000);

  it("undoes for 30 days and no longer; an undo after another definition change is refused", async () => {
    const { b, line } = await small();
    expect((await apply(h, b.slug, line.id)).status).toBe(200);
    await owner("update resection set applied_at = now() - interval '31 days' where id = $1", [
      line.id,
    ]);
    const late = await undo(h, b.slug, line.id);
    expect(late.status).toBe(409);
    expect(late.json).toEqual({ error: "undo_expired" });
    await owner("update resection set applied_at = now() - interval '29 days' where id = $1", [
      line.id,
    ]);
    // Another definition change on top of the apply: undoing would take it back too.
    await setByHand(b.id, "D", "Örnek: başka bir tanım");
    const stale = await undo(h, b.slug, line.id);
    expect(stale.status).toBe(409);
    expect(stale.json).toEqual({ error: "stale" });
    // Inside the 30 days with nothing changed on top, the undo is taken.
    const fresh = await small();
    expect((await apply(h, fresh.b.slug, fresh.line.id)).status).toBe(200);
    await owner("update resection set applied_at = now() - interval '29 days' where id = $1", [
      fresh.line.id,
    ]);
    const inTime = await undo(h, fresh.b.slug, fresh.line.id);
    expect(inTime.status, JSON.stringify(inTime.json)).toBe(200);
  }, 60_000);

  it("no share link reads more after the apply: what it reads is a subset of before; the undo puts the marks back", async () => {
    const b = await made();
    const f = {
      bToI: await fact(b.id, "B", "Örnek paylaşılan bir", true), // to a section the link does not list
      iToD: await fact(b.id, "I", "Örnek paylaşılan iki", true), // into a listed section: would be read anew
      bToH: await fact(b.id, "B", "Örnek paylaşılan üç", true), // ours only
      dToB: await fact(b.id, "D", "Örnek paylaşılan dört", true), // listed to listed: still read
      bToP: await fact(b.id, "B", "Örnek paylaşılan beş", true), // level 3
    };
    // A frozen room edition citing four (not the one bound for P: at level 3 it would lift the edition's level, and the
    // link would read nothing at all), and a link that lists B and D.
    const c = new pg.Client({ connectionString: OWNER_URL });
    await c.connect();
    let reportId: string;
    try {
      await c.query("begin");
      await c.query("set local hq.all_brains = 'on'");
      const r = await c.query<{ id: string }>(
        `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
         values ($1, 'brain', '', 1, true, '{"people": []}'::jsonb, 1, 'reporter') returning id::text`,
        [b.id],
      );
      reportId = r.rows[0]?.id as string;
      await c.query(
        "insert into report_claim (report_id, brain_id, claim_id, used) select $1, $2, x, true from unnest($3::uuid[]) x",
        [reportId, b.id, [f.bToI, f.iToD, f.bToH, f.dToB]],
      );
      await c.query("set constraints report_cites_linked immediate");
      await c.query("update report set frozen = true where id = $1", [reportId]);
      await c.query("commit");
    } finally {
      await c.end();
    }
    const token = nodeCrypto.randomToken();
    const code = "482913";
    await owner(
      `insert into share_link (brain_id, token_sha256, code_sha256, sections, allow_flags, allow_answers, expires_at,
                               report_id)
       values ($1, $2, $3, $4, false, false, now() + interval '5 days', $5)`,
      [
        b.id,
        await nodeCrypto.sha256Hex(token),
        await nodeCrypto.sha256Hex(code),
        ["B", "D"],
        reportId,
      ],
    );
    const pool = h.platform.guestDb as DbPool;
    const th = await nodeCrypto.sha256Hex(token);
    const ch = await nodeCrypto.sha256Hex(code);
    const reads = async () =>
      new Set(
        (
          await guestWork(pool, th, ch, (tx) =>
            tx.query<{ id: string }>("select id::text from claim"),
          )
        ).map((r) => r.id),
      );
    const seenBefore = await reads();
    expect(seenBefore).toEqual(new Set([f.bToI, f.bToH, f.dToB]));

    const to = new Map([
      ["Örnek paylaşılan bir", "I"],
      ["Örnek paylaşılan iki", "D"],
      ["Örnek paylaşılan üç", "H"],
      ["Örnek paylaşılan dört", "B"],
      ["Örnek paylaşılan beş", "P"],
    ]);
    const before = await liveOf(b.id);
    const line = await ready(b.slug, b.id, to);
    expect(line.moves).toBe(5);
    expect((await apply(h, b.slug, line.id)).status).toBe(200);
    const seenAfter = await reads();
    for (const id of seenAfter) expect(seenBefore.has(id), id).toBe(true);
    expect(seenAfter).toEqual(new Set([f.dToB]));
    const marks = new Map(
      (
        await owner<{ id: string; seen_by: string }>(
          "select id::text, seen_by from claim where brain_id = $1",
          [b.id],
        )
      ).map((r) => [r.id, r.seen_by]),
    );
    expect(marks.get(f.iToD)).toBe("us");
    expect(marks.get(f.bToH)).toBe("us");
    expect(marks.get(f.bToP)).toBe("us");
    expect(marks.get(f.dToB)).toBe("room");
    expect(marks.get(f.bToI)).toBe("room");

    expect((await undo(h, b.slug, line.id)).status).toBe(200);
    expect(await liveOf(b.id)).toEqual(before);
    expect(await reads()).toEqual(seenBefore);
  }, 60_000);
});
