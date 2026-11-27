// The Brains calls, against a real database, signed in as hq_access.

import {
  apiError,
  type BrainCard,
  brainReply,
  brainsReply,
  NEW_BRAIN_STATES,
  newBrainReply,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, brainRow, harness, unique, writeClaims } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let founderId: string;

beforeAll(async () => {
  h = harness(devSettings(email));
  founderId = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
});
afterAll(() => h.end());

const errorOf = (json: unknown) => apiError.parse(json).error;
const create = (body: unknown) => h.call("/api/brains", { method: "POST", body });

/** A Brain with a name no other test uses. The tag is a plain word, so the slug is predictable. */
async function made(name: string, extra: Record<string, unknown> = {}): Promise<BrainCard> {
  const reply = await create({ name, kind: "company", ...extra });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

describe("POST /api/brains", () => {
  it("makes a company Brain: 201, the slug folded from a Turkish name, a fresh card", async () => {
    const tag = unique("x");
    const brain = await made(`Örnek Işık Gıda Şirketi ${tag}`, { sector: "Gıda" });
    expect(brain).toMatchObject({
      kind: "company",
      slug: `ornek-isik-gida-sirketi-${tag}`,
      name: `Örnek Işık Gıda Şirketi ${tag}`,
      state: "target",
      sector: "Gıda",
      next_meeting: null,
      claims: 0,
      gaps: 0,
    });
    const row = await brainRow(brain.slug);
    expect(row).toMatchObject({ id: brain.id, kind: "company", state: "target" });
    const audit = await asOwner<{ person_id: string; action: string }>(
      "select person_id, action from audit where object = $1",
      [`brain:${brain.id}`],
    );
    expect(audit).toEqual([{ person_id: founderId, action: "brain.create" }]);
  });

  it("a sector Brain starts in the state sector; a state given is kept", async () => {
    const sector = await create({ name: `Örnek Sektör ${unique("x")}`, kind: "sector" });
    expect(sector.status).toBe(201);
    expect(newBrainReply.parse(sector.json).brain).toMatchObject({
      kind: "sector",
      state: "sector",
    });
    const prospect = await made(`Örnek Aday ${unique("x")}`, { state: "prospect" });
    expect(prospect.state).toBe("prospect");
  });

  it("each state its kind may start in is taken, as the contract lists them", async () => {
    for (const [kind, states] of Object.entries(NEW_BRAIN_STATES)) {
      for (const state of states) {
        const reply = await create({ name: `Örnek ${kind} ${state} ${unique("x")}`, kind, state });
        expect(reply.status, `${kind} ${state}`).toBe(201);
        expect(newBrainReply.parse(reply.json).brain).toMatchObject({ kind, state });
      }
    }
  });

  it("the name is trimmed", async () => {
    const tag = unique("x");
    const brain = await made(`   Örnek Boşluk ${tag}   `);
    expect(brain.name).toBe(`Örnek Boşluk ${tag}`);
  });

  it.each([
    ["no body", undefined],
    ["not an object", ["Örnek"]],
    ["no name", { kind: "company" }],
    ["an empty name", { name: "   ", kind: "company" }],
    ["a name of nothing a slug can hold", { name: "!!! —— ???", kind: "company" }],
    ["a name of letters a slug cannot hold", { name: "漢字", kind: "company" }],
    ["a name too long", { name: `Örnek ${"a".repeat(120)}`, kind: "company" }],
    ["no kind", { name: "Örnek" }],
    ["kind own", { name: "Örnek", kind: "own" }],
    ["an unknown kind", { name: "Örnek", kind: "person" }],
    ["an unknown state", { name: "Örnek", kind: "company", state: "friend" }],
    ["the state of our own Brain", { name: "Örnek", kind: "company", state: "ours" }],
    ["a sector Brain as ours", { name: "Örnek", kind: "sector", state: "ours" }],
    ["a company Brain in the state sector", { name: "Örnek", kind: "company", state: "sector" }],
    ["a sector Brain in the state target", { name: "Örnek", kind: "sector", state: "target" }],
    ["a sector Brain as a customer", { name: "Örnek", kind: "sector", state: "customer" }],
    ["a number for a name", { name: 42, kind: "company" }],
    ["an empty sector", { name: "Örnek", kind: "company", sector: " " }],
  ])("400 bad_request: %s", async (_, body) => {
    const reply = await create(body);
    expect(reply.status).toBe(400);
    expect(errorOf(reply.json)).toBe("bad_request");
  });

  it("400 bad_request: a body that is not JSON", async () => {
    const reply = await h.call("/api/brains", { method: "POST", rawBody: "{name: Örnek" });
    expect(reply.status).toBe(400);
    expect(errorOf(reply.json)).toBe("bad_request");
  });

  it("400 bad_request: a body larger than 16 KB, before it is read", async () => {
    const reply = await h.call("/api/brains", {
      method: "POST",
      rawBody: JSON.stringify({ name: "Örnek", kind: "company", pad: "x".repeat(20_000) }),
    });
    expect(reply.status).toBe(400);
  });

  it("409 slug_taken: the same name twice, or another name with the same slug", async () => {
    const tag = unique("x");
    await made(`Örnek Çağ ${tag}`);
    for (const name of [`Örnek Çağ ${tag}`, `ORNEK CAG ${tag}`, `örnek—çağ ${tag}!`]) {
      const reply = await create({ name, kind: "company" });
      expect(reply.status, name).toBe(409);
      expect(errorOf(reply.json)).toBe("slug_taken");
    }
  });

  it("409 slug_taken: the slug of our own Brain", async () => {
    const reply = await create({ name: "newworker", kind: "company" });
    expect(reply.status).toBe(409);
    expect(errorOf(reply.json)).toBe("slug_taken");
  });

  it("two made at the same moment with the same name: one 201, one 409, no 500", async () => {
    for (let round = 0; round < 5; round++) {
      const name = `Örnek Aynı An ${unique("x")}`;
      const replies = await Promise.all([
        create({ name, kind: "company" }),
        create({ name, kind: "company" }),
        create({ name, kind: "sector" }),
      ]);
      expect(replies.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      for (const r of replies.filter((x) => x.status === 409)) {
        expect(errorOf(r.json)).toBe("slug_taken");
      }
    }
    expect(h.logs).toEqual([]);
  });

  it("from another site: refused, and nothing is made", async () => {
    const name = `Örnek Başka Site ${unique("x")}`;
    const reply = await h.call("/api/brains", {
      method: "POST",
      body: { name, kind: "company" },
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(reply.status).toBe(403);
    expect(errorOf(reply.json)).toBe("cross_site");
    const rows = await asOwner("select 1 from brain where name = $1", [name]);
    expect(rows).toHaveLength(0);
  });
});

describe("GET /api/brains", () => {
  it("our own Brain first, then by name as a Turkish reader sorts it", async () => {
    const tag = unique("s");
    // Created out of order. In Turkish "Ç" comes after "C", "Ö" after "O", "Ş" after "S".
    const names = ["Zeta", "Şahin", "Çınar", "Cam", "Ova", "Öykü", "Sarı", "alfa"].map(
      (n) => `${tag} ${n}`,
    );
    for (const name of names) await made(name);
    // By name alone this one would come before "newworker": our own Brain must still be first.
    const first = await made(`Aaa Örnek ${tag}`);
    const reply = await h.call("/api/brains");
    expect(reply.status).toBe(200);
    const { brains } = brainsReply.parse(reply.json);
    expect(brains[0]).toMatchObject({ kind: "own", slug: "newworker", state: "ours" });
    expect(brains[1]?.id).toBe(first.id);
    expect(brains.filter((b) => b.kind === "own")).toHaveLength(1);
    const ours = brains
      .filter((b) => b.name.startsWith(tag))
      .map((b) => b.name.slice(tag.length + 1));
    expect(ours).toEqual(["alfa", "Cam", "Çınar", "Ova", "Öykü", "Sarı", "Şahin", "Zeta"]);
  });

  it("each card counts its own Brain's live claims and gaps, never another Brain's", async () => {
    const a = await made(`Örnek Sayım A ${unique("x")}`);
    const b = await made(`Örnek Sayım B ${unique("x")}`);
    await writeClaims(a.id, [
      { kind: "fact", section: "B" },
      { kind: "fact", section: "I" },
      { kind: "quote", section: "B" },
      { kind: "gap", section: "D" },
      { kind: "gap", section: "D", state: "closed" },
      { kind: "fact", section: "B", state: "superseded" },
      { kind: "fact", section: "B", state: "proposed" },
    ]);
    await writeClaims(b.id, [
      { kind: "fact", section: "B" },
      { kind: "gap", section: "B" },
      { kind: "gap", section: "I" },
      { kind: "fact", section: "H" },
      { kind: "need", section: "H" },
    ]);
    const { brains } = brainsReply.parse((await h.call("/api/brains")).json);
    expect(brains.find((x) => x.id === a.id)).toMatchObject({ claims: 4, gaps: 1 });
    expect(brains.find((x) => x.id === b.id)).toMatchObject({ claims: 5, gaps: 2 });
  });

  it("updated_at is the newest claim's moment, or the Brain's own when it has none", async () => {
    const empty = await made(`Örnek Boş ${unique("x")}`);
    const full = await made(`Örnek Dolu ${unique("x")}`);
    await writeClaims(full.id, [
      { at: "2026-11-01T10:00:00Z" },
      { at: "2026-11-20T10:00:00Z", state: "superseded" },
      { at: "2026-11-10T10:00:00Z" },
    ]);
    const { brains } = brainsReply.parse((await h.call("/api/brains")).json);
    const created = await asOwner<{ created_at: Date }>(
      "select created_at from brain where id = $1",
      [empty.id],
    );
    expect(brains.find((x) => x.id === empty.id)?.updated_at).toBe(
      created[0]?.created_at.toISOString(),
    );
    expect(brains.find((x) => x.id === full.id)?.updated_at).toBe("2026-11-20T10:00:00.000Z");
  });
});

describe("GET /api/brains/:slug", () => {
  it("the card, the summary and the sections of its kind in screen order, with counts", async () => {
    const brain = await made(`Örnek Sayfa ${unique("x")}`);
    const other = await made(`Örnek Komşu ${unique("x")}`);
    await writeClaims(brain.id, [
      { section: "B" },
      { section: "B" },
      { section: "P", kind: "fact" },
      { section: "B", state: "superseded" },
    ]);
    await writeClaims(other.id, [{ section: "B" }, { section: "I" }, { section: "P" }]);
    await asOwner(
      "update brain set summary = 'Örnek özet.', next_meeting = '2026-12-03' where id = $1",
      [brain.id],
    );

    const reply = await h.call(`/api/brains/${brain.slug}`);
    expect(reply.status).toBe(200);
    const page = brainReply.parse(reply.json);
    expect(page.brain).toMatchObject({
      id: brain.id,
      slug: brain.slug,
      claims: 3,
      gaps: 0,
      next_meeting: "2026-12-03",
    });
    expect(page.summary).toBe("Örnek özet.");
    const sections = await asOwner<{ code: string }>(
      "select code from section where brain_kind = 'company' order by pos",
    );
    expect(page.sections.map((s) => s.code)).toEqual(sections.map((s) => s.code));
    const counts = Object.fromEntries(page.sections.map((s) => [s.code, s.claims]));
    expect(counts).toMatchObject({ B: 2, P: 1, I: 0 });
    expect(page.sections.reduce((n, s) => n + s.claims, 0)).toBe(3);
  });

  it("our own Brain, with its own kind's sections", async () => {
    const reply = await h.call("/api/brains/newworker");
    expect(reply.status).toBe(200);
    const page = brainReply.parse(reply.json);
    expect(page.brain.kind).toBe("own");
    const sections = await asOwner<{ code: string }>(
      "select code from section where brain_kind = 'own' order by pos",
    );
    expect(page.sections.map((s) => s.code)).toEqual(sections.map((s) => s.code));
  });

  it("a sector Brain has no sections yet", async () => {
    const reply = await create({ name: `Örnek Sektör Sayfa ${unique("x")}`, kind: "sector" });
    const brain = newBrainReply.parse(reply.json).brain;
    const page = brainReply.parse((await h.call(`/api/brains/${brain.slug}`)).json);
    expect(page.sections).toEqual([]);
  });

  it.each([
    "ornek-yok-boyle-bir-beyin",
    "Ornek",
    "ornek--iki",
    "-ornek",
    "ornek_alt",
    "%C3%B6rnek",
    "ornek%27%20or%201%3D1",
    "a".repeat(81),
  ])("404 not_found: %s", async (slug) => {
    const reply = await h.call(`/api/brains/${slug}`);
    expect(reply.status).toBe(404);
    expect(errorOf(reply.json)).toBe("not_found");
  });
});
