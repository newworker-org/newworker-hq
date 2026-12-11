// Geçmiş (migration 0057; plan 4, task G.1): every act writes exactly one line, from the service's side, against a
// real database, as hq_access. The database's own writers are proved by the seal probes p659 to p665; here the acts go
// through the real calls. Örnek data only.

import { historyLine } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Team } from "../../src/teams.js";
import { devSettings, TestClock } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
/** One made-up team, so a pause has a team to name. */
const TEAMS = [
  {
    key: "ornek-gecmis-ekip",
    mark: "OG",
    name: "Örnek Geçmiş ekibi",
    starts_on: ["hand"],
    brains: "all",
    steps: [{ id: "first", worker: unique("ornek-gecmis-ilk") }],
  } as unknown as Team,
];

beforeAll(async () => {
  h = harness(devSettings(email), { clock: new TestClock(Date.now()), teams: TEAMS });
  await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" });
});
afterAll(() => h.end());

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

async function newBrain() {
  const slug = unique("ornek-gecmis");
  const rows = await owner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Geçmiş', 'customer') returning id::text",
    [slug],
  );
  return { id: rows[0]?.id as string, slug };
}

/** Every line of one Brain, oldest first, parsed by the contract's schema. */
const linesOf = async (brainId: string) =>
  (await owner("select * from history_line where brain_id = $1 order by at, id", [brainId])).map(
    (r) => historyLine.parse(r),
  );

const post = (path: string, body?: unknown) => h.call(path, { method: "POST", body });

describe("one Geçmiş line for every act", () => {
  it("a life move writes one switch line with who, from and to; a move that changes nothing writes none", async () => {
    const b = await newBrain();
    expect((await post(`/api/brains/${b.slug}/pause`)).status).toBe(200);
    expect((await post(`/api/brains/${b.slug}/pause`)).status).toBe(200); // already paused: "same"
    expect((await post(`/api/brains/${b.slug}/resume`)).status).toBe(200);
    expect((await post(`/api/brains/${b.slug}/archive`)).status).toBe(200);
    const lines = await linesOf(b.id);
    expect(lines.map((l) => `${l.kind}:${l.act}:${l.source}`)).toEqual([
      "switch:pause:brain",
      "switch:resume:brain",
      "switch:archive:brain",
    ]);
    expect(lines.every((l) => l.person_id !== null && l.worker === null)).toBe(true);
    expect(lines[0]?.detail).toEqual({ from: "active", to: "paused" });
  });

  it("a team paused and resumed in a Brain each write one switch line naming the team", async () => {
    const b = await newBrain();
    const pause = await post(`/api/brains/${b.slug}/teams/ornek-gecmis-ekip/pause`, {
      reason: "Örnek: veriler gözden geçiriliyor",
    });
    expect(pause.status, JSON.stringify(pause.json)).toBe(200);
    expect((await post(`/api/brains/${b.slug}/teams/ornek-gecmis-ekip/resume`)).status).toBe(200);
    const lines = await linesOf(b.id);
    expect(lines.map((l) => `${l.kind}:${l.act}:${l.target}`)).toEqual([
      "switch:team_pause:ornek-gecmis-ekip",
      "switch:team_resume:ornek-gecmis-ekip",
    ]);
    expect(lines[0]?.detail).toEqual({
      team: "ornek-gecmis-ekip",
      reason: "Örnek: veriler gözden geçiriliyor",
    });
  });

  it("a section changed and put back each write one setting line with before and after", async () => {
    const b = await newBrain();
    const set = await h.call(`/api/brains/${b.slug}/sections/B`, {
      method: "PATCH",
      body: { name: "Örnek İş" },
    });
    expect(set.status, JSON.stringify(set.json)).toBe(200);
    expect((await post(`/api/brains/${b.slug}/sections/B/reset`)).status).toBe(200);
    const lines = await linesOf(b.id);
    expect(lines.map((l) => `${l.kind}:${l.act}:${l.target}`)).toEqual([
      "setting:section:B",
      "setting:section_reset:B",
    ]);
    expect(lines[0]?.detail).toMatchObject({ before: { name: null }, after: { name: "Örnek İş" } });
    expect(lines[1]?.detail).toMatchObject({ before: { name: "Örnek İş" }, after: { name: null } });
  });

  it("a lift, an act on a fact and its undo each write one line, in the act's own Brain", async () => {
    const b = await newBrain();
    const lift = await post(`/api/brains/${b.slug}/package/lifts`, {
      amount_usd: 5,
      reason: "Örnek neden",
    });
    expect(lift.status, JSON.stringify(lift.json)).toBe(201);
    const thing = await owner<{ id: string }>(
      "insert into thing (brain_id, name, section_code, kind) values ($1, 'Örnek Şey', 'B', 'other') returning id::text",
      [b.id],
    );
    const fact = await owner<{ id: string }>(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state, trust, true_from)
       values ($1, 'fact', $2, 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live', 'draft', '2026-01-01')
       returning id::text`,
      [b.id, thing[0]?.id],
    );
    const f = fact[0]?.id as string;
    const act = await post(`/api/brains/${b.slug}/claims/${f}/acts`, { act: "confirm" });
    expect(act.status, JSON.stringify(act.json)).toBe(201);
    const actId = (act.json as { act: { id: string } }).act.id;
    const undo = await post(`/api/brains/${b.slug}/claims/${f}/acts/${actId}/undo`);
    expect(undo.status, JSON.stringify(undo.json)).toBe(200);
    const lines = await linesOf(b.id);
    expect(lines.map((l) => `${l.kind}:${l.act}:${l.source}:${l.target}`)).toEqual([
      "lift:package_lift:package_lift:Örnek neden",
      "fact:confirm:claim_act:Örnek kısa",
      "undo:confirm:claim_act_undo:Örnek kısa",
    ]);
    expect(lines[1]?.source_id).toBe(actId);
    expect(lines[2]?.source_id).toBe(actId);
  });

  it("an act that is refused writes no line", async () => {
    const b = await newBrain();
    await owner("update brain set life = 'archived' where id = $1", [b.id]);
    expect((await post(`/api/brains/${b.slug}/pause`)).status).not.toBe(200);
    const c = await newBrain();
    const bad = await h.call(`/api/brains/${c.slug}/sections/Z`, {
      method: "PATCH",
      body: { name: "Örnek" },
    });
    expect(bad.status).toBe(404);
    expect(await linesOf(b.id)).toEqual([]);
    expect(await linesOf(c.id)).toEqual([]);
  });
});
