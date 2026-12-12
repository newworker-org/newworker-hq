// Alt gruplar in Ayarlar, Alanlar (build plan 6, task S6.1). On a fixture Brain of Örnek names, against a real
// database, as hq_access: a merge and its undo leave every fact where it was; raising the line to 3 hides subgroups at
// once and moves nothing stored; each act writes exactly one Geçmiş line.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { THINGS_DEFAULT } from "../../src/work/things-config-text.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
const guestEmail = `${unique("guest")}@example.com`;
let h: ReturnType<typeof harness>;
let guest: ReturnType<typeof harness>;
let person = "";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

beforeAll(async () => {
  // The house's line comes from config/things.yaml as the service loads it: 2.
  h = harness(devSettings(email), { things: THINGS_DEFAULT });
  person = (await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" })).id;
  guest = harness(devSettings(guestEmail), { things: THINGS_DEFAULT });
  await addPerson(guest.data, { email: guestEmail, name: "Örnek Misafir", role: "guest" });
});
afterAll(async () => {
  await Promise.all([h.end(), guest.end()]);
});

/**
 * A Brain with five things in area B: Örnek Kervan A.Ş. (3 facts and the link it makes: 4 signs), Örnek Kervan Ltd. (2 facts, newer), Örnek Liman
 * (1 fact and 1 link from Kervan: 2 signs), Örnek Çay (1 fact: a candidate), Örnek Boş (nothing: a candidate).
 */
async function fixture() {
  const slug = unique("ornek-altgrup");
  const brain =
    (
      await owner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Alt Grup') returning id::text",
        [slug],
      )
    )[0]?.id ?? "";
  const thing = async (name: string, at: string) =>
    (
      await owner<{ id: string }>(
        `insert into thing (brain_id, name, kind, section_code, created_at) values ($1, $2, 'org', 'B', $3)
         returning id::text`,
        [brain, name, at],
      )
    )[0]?.id ?? "";
  const facts = (about: string, n: number) =>
    owner(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state)
       select $1, 'fact', $2::uuid, 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live' from generate_series(1, $3::int)`,
      [brain, about, n],
    );
  const as = await thing("Örnek Kervan A.Ş.", "2026-03-01");
  const ltd = await thing("Örnek Kervan Ltd.", "2026-03-02");
  const liman = await thing("Örnek Liman", "2026-03-03");
  const cay = await thing("Örnek Çay", "2026-03-04");
  const bos = await thing("Örnek Boş", "2026-03-05");
  await facts(as, 3);
  await facts(ltd, 2);
  await facts(liman, 1);
  await facts(cay, 1);
  await owner(
    `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, state)
     values ($1, 'relation', $2, $3, 'part_of', 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live')`,
    [brain, as, liman],
  );
  return { slug, brain, as, ltd, liman, cay, bos };
}

/** Every stored row of the Brain's things and facts, as they are, in one fixed order. */
async function rows(brain: string) {
  const things = await owner(
    `select id::text, name, aliases, kind, section_code, merged_into::text, made_by::text, sensitivity
       from thing where brain_id = $1 order by id`,
    [brain],
  );
  const claims = await owner(
    `select id::text, about_id::text, to_id::text, state, trust, section_code, sensitivity, short
       from claim where brain_id = $1 order by id`,
    [brain],
  );
  return { things, claims };
}
const lines = (brain: string) =>
  owner<{ kind: string; act: string; source: string; person_id: string; detail: unknown }>(
    `select kind, act, source, person_id::text, detail from history_line where brain_id = $1
      order by at, id`,
    [brain],
  );
const counts = async (slug: string) => {
  const r = await h.call(`/api/brains/${slug}/subgroups`);
  expect(r.status).toBe(200);
  return r.json as {
    line: { value: number; house: number; own: boolean };
    sections: { code: string; subgroups: number; candidates: number }[];
  };
};
const section = async (slug: string) => {
  const r = await h.call(`/api/brains/${slug}/subgroups/B`);
  expect(r.status).toBe(200);
  return r.json as {
    line: number;
    subgroups: { id: string; name: string; signs: number; form: string | null }[];
    candidates: { total: number; items: { id: string; name: string; signs: number }[] };
  };
};
const mapThings = async (slug: string) => {
  const r = await h.call(`/api/brains/${slug}/map`);
  expect(r.status).toBe(200);
  return (r.json as { things: { name: string }[] }).things.map((t) => t.name).sort();
};

describe("Alt gruplar (S6.1)", () => {
  it("reads subgroups with their signs and candidates under the line", async () => {
    const f = await fixture();
    expect(await counts(f.slug)).toEqual({
      line: { value: 2, house: 2, own: false },
      sections: [{ code: "B", subgroups: 3, candidates: 2 }],
    });
    const s = await section(f.slug);
    expect(s.subgroups.map((x) => [x.name, x.signs, x.form])).toEqual([
      ["Örnek Kervan A.Ş.", 4, "A.Ş."],
      ["Örnek Kervan Ltd.", 2, "Ltd."],
      ["Örnek Liman", 2, null],
    ]);
    expect(s.candidates.total).toBe(2);
    expect(s.candidates.items.map((x) => [x.name, x.signs])).toEqual([
      ["Örnek Çay", 1],
      ["Örnek Boş", 0],
    ]);
    expect(await lines(f.brain)).toEqual([]);
  });

  it("a merge and its undo leave every fact where it was, one Geçmiş line each", async () => {
    const f = await fixture();
    const before = await rows(f.brain);

    // Two legal forms: never merged by the engine, but a person may.
    const m = await h.call(`/api/brains/${f.slug}/subgroups/merge`, {
      method: "POST",
      body: { a: f.ltd, b: f.as },
    });
    expect(m.status).toBe(200);
    const merged = m.json as { match_id: string; kept: string; merged: string };
    expect(merged).toMatchObject({ kept: f.as, merged: f.ltd });

    const during = await rows(f.brain);
    // Not one fact moved: the merge set merged_into on the newer thing, and nothing else.
    expect(during.claims).toEqual(before.claims);
    expect(during.things).toEqual(
      before.things.map((t) => (t.id === f.ltd ? { ...t, merged_into: f.as } : t)),
    );
    // The kept subgroup now counts the facts of both.
    const s = await section(f.slug);
    expect(s.subgroups.map((x) => [x.name, x.signs])).toEqual([
      ["Örnek Kervan A.Ş.", 6],
      ["Örnek Liman", 2],
    ]);
    expect((await lines(f.brain)).map((l) => [l.kind, l.act, l.source, l.person_id])).toEqual([
      ["setting", "subgroup_merge", "brain_section", person],
    ]);

    const u = await h.call(`/api/brains/${f.slug}/subgroups/merges/${merged.match_id}/undo`, {
      method: "POST",
    });
    expect(u.status).toBe(200);
    expect(await rows(f.brain)).toEqual(before);
    expect((await lines(f.brain)).map((l) => [l.kind, l.act])).toEqual([
      ["setting", "subgroup_merge"],
      ["undo", "subgroup_merge"],
    ]);
    // Once only, and the pair is refused for good.
    const again = await h.call(`/api/brains/${f.slug}/subgroups/merges/${merged.match_id}/undo`, {
      method: "POST",
    });
    expect([again.status, again.json]).toEqual([409, { error: "not_undoable" }]);
    const refused = await h.call(`/api/brains/${f.slug}/subgroups/merge`, {
      method: "POST",
      body: { a: f.as, b: f.ltd },
    });
    expect([refused.status, refused.json]).toEqual([409, { error: "refused_pair" }]);
    expect((await lines(f.brain)).length).toBe(2);
  });

  it("raising the line to 3 hides subgroups at once and moves nothing stored; one click takes it back", async () => {
    const f = await fixture();
    const before = await rows(f.brain);
    expect(await mapThings(f.slug)).toEqual([
      "Örnek Kervan A.Ş.",
      "Örnek Kervan Ltd.",
      "Örnek Liman",
    ]);

    const up = await h.call(`/api/brains/${f.slug}/subgroups/line`, {
      method: "PUT",
      body: { value: 3 },
    });
    expect(up.status).toBe(200);
    expect(up.json).toEqual({
      line: { value: 3, house: 2, own: true },
      sections: [{ code: "B", subgroups: 1, candidates: 4 }],
    });
    expect((await section(f.slug)).subgroups.map((x) => x.name)).toEqual(["Örnek Kervan A.Ş."]);
    // The Map reads the same line.
    expect(await mapThings(f.slug)).toEqual(["Örnek Kervan A.Ş."]);
    // Row-level: no thing and no fact changed.
    expect(await rows(f.brain)).toEqual(before);
    expect((await lines(f.brain)).map((l) => [l.kind, l.act, l.source, l.detail])).toEqual([
      ["setting", "rule_set", "brain_rule", { key: "things.subgroup_at", from: null, to: "3" }],
    ]);

    // One click back: the house's line, the row gone, one more line.
    const back = await h.call(`/api/brains/${f.slug}/subgroups/line`, { method: "DELETE" });
    expect(back.json).toMatchObject({ line: { value: 2, house: 2, own: false } });
    expect(await mapThings(f.slug)).toHaveLength(3);
    expect(await rows(f.brain)).toEqual(before);
    expect((await lines(f.brain)).map((l) => l.act)).toEqual(["rule_set", "rule_reset"]);
    const left = await owner("select 1 from brain_rule where brain_id = $1", [f.brain]);
    expect(left).toEqual([]);

    // The house's value sent as the Brain's own is no difference: nothing stored, no line.
    await h.call(`/api/brains/${f.slug}/subgroups/line`, { method: "PUT", body: { value: 2 } });
    expect((await lines(f.brain)).length).toBe(2);
    const bad = await h.call(`/api/brains/${f.slug}/subgroups/line`, {
      method: "PUT",
      body: { value: 0 },
    });
    expect(bad.status).toBe(400);
  });

  it("rename keeps the old name as an alias; Alt grup yap makes a candidate a subgroup at any line", async () => {
    const f = await fixture();
    const before = await rows(f.brain);
    const r = await h.call(`/api/brains/${f.slug}/subgroups/things/${f.liman}/name`, {
      method: "POST",
      body: { name: "Örnek Liman İşletmesi" },
    });
    expect(r.status).toBe(200);
    const named = (
      await owner<{ name: string; aliases: string[] }>(
        "select name, aliases from thing where id = $1",
        [f.liman],
      )
    )[0];
    expect(named).toEqual({ name: "Örnek Liman İşletmesi", aliases: ["Örnek Liman"] });

    const make = await h.call(`/api/brains/${f.slug}/subgroups/things/${f.cay}/make`, {
      method: "POST",
    });
    expect(make.status).toBe(200);
    await h.call(`/api/brains/${f.slug}/subgroups/line`, { method: "PUT", body: { value: 3 } });
    expect((await section(f.slug)).subgroups.map((x) => x.name)).toEqual([
      "Örnek Kervan A.Ş.",
      "Örnek Çay",
    ]);
    // Its facts did not move, and its own row is as it was.
    const after = await rows(f.brain);
    expect(after.claims).toEqual(before.claims);
    expect(after.things.find((t) => t.id === f.cay)).toEqual(
      before.things.find((t) => t.id === f.cay),
    );
    // A second press changes nothing.
    const twice = await h.call(`/api/brains/${f.slug}/subgroups/things/${f.cay}/make`, {
      method: "POST",
    });
    expect(twice.status).toBe(409);
    expect((await lines(f.brain)).map((l) => [l.kind, l.act])).toEqual([
      ["setting", "subgroup_rename"],
      ["setting", "subgroup_make"],
      ["setting", "rule_set"],
    ]);
  });

  it("refuses: a guest, Onlar, a stranger's id, an archived Brain", async () => {
    const f = await fixture();
    expect((await guest.call(`/api/brains/${f.slug}/subgroups`)).status).toBe(403);
    expect(
      (
        await guest.call(`/api/brains/${f.slug}/subgroups/things/${f.cay}/make`, {
          method: "POST",
        })
      ).status,
    ).toBe(403);
    expect(
      (await h.call(`/api/brains/${f.slug}/subgroups`, { headers: { "x-hq-view": "owner" } }))
        .status,
    ).toBe(403);
    expect(
      (
        await h.call(
          `/api/brains/${f.slug}/subgroups/things/00000000-0000-4000-8000-000000000000/make`,
          { method: "POST" },
        )
      ).status,
    ).toBe(404);
    expect((await h.call(`/api/brains/${f.slug}/subgroups/line`)).status).toBe(404);
    await owner("update brain set life = 'archived' where id = $1", [f.brain]);
    const shut = await h.call(`/api/brains/${f.slug}/subgroups/merge`, {
      method: "POST",
      body: { a: f.as, b: f.ltd },
    });
    expect([shut.status, shut.json]).toEqual([409, { error: "brain_archived" }]);
    expect(await lines(f.brain)).toEqual([]);
  });
});
