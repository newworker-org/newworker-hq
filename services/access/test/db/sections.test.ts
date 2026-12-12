// A Brain's own sections (api.md, "A Brain's sections"; 0039): read, write, reset, one audit line each. Örnek data only.

import {
  apiError,
  brainReply,
  brainSectionReply,
  brainSectionsReply,
  mapReply,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
const guestEmail = `${unique("guest")}@example.com`;
let h: ReturnType<typeof harness>;
let g: ReturnType<typeof harness>;

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

// 0037: archived is a life, not a state. Such a Brain is made as a target, then archived.
async function newBrain(life = "active") {
  const slug = unique("ornek-alan");
  const rows = await owner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Şirket', 'target') returning id::text",
    [slug],
  );
  if (life !== "active") {
    await owner("update brain set life = $2 where id = $1", [rows[0]?.id, life]);
  }
  return { id: rows[0]?.id as string, slug };
}
const auditOf = (id: string) =>
  owner<{ action: string; detail: Record<string, unknown> }>(
    "select action, detail from audit where action like 'brain.section%' and object = $1 order by id",
    [`brain:${id}`],
  );
const sections = async (slug: string) => {
  const r = await h.call(`/api/brains/${slug}/sections`);
  expect(r.status).toBe(200);
  return brainSectionsReply.parse(r.json);
};
const patch = (slug: string, code: string, body: unknown, on = h) =>
  on.call(`/api/brains/${slug}/sections/${code}`, { method: "PATCH", body });
const reset = (slug: string, code: string) =>
  h.call(`/api/brains/${slug}/sections/${code}/reset`, { method: "POST" });

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" });
  g = harness(devSettings(guestEmail));
  await addPerson(g.data, { email: guestEmail, name: "Örnek Misafir", role: "guest" });
});
afterAll(async () => {
  await h.end();
  await g.end();
});

describe("a Brain's own sections", () => {
  it("reads every section of the kind, as the kind says, with nothing changed", async () => {
    const b = await newBrain();
    const view = await sections(b.slug);
    const kind = await owner<{ code: string; name: string; color: string }>(
      "select code, name, color from section where brain_kind = 'company' order by pos, code",
    );
    expect(view.sections_version).toBe(1);
    expect(view.sections.map((s) => [s.code, s.name, s.color])).toEqual(
      kind.map((s) => [s.code, s.name, s.color]),
    );
    expect(view.sections.every((s) => !s.own.name && !s.own.color && !s.own.definition)).toBe(true);
  });

  it("rename then reset: two audit lines, the name back to the kind's, another Brain untouched", async () => {
    const b = await newBrain();
    const other = await newBrain();
    const before = (await sections(b.slug)).sections.find((s) => s.code === "B");
    expect(before).toBeDefined();

    const renamed = await patch(b.slug, "B", { name: "Örnek Pazar", color: "data-6" });
    expect(renamed.status).toBe(200);
    const r = brainSectionReply.parse(renamed.json);
    expect(r.section).toMatchObject({
      code: "B",
      name: "Örnek Pazar",
      color: "data-6",
      own: { name: true, color: true, definition: false },
    });
    // A name or colour moves nothing: the version stays.
    expect(r.sections_version).toBe(1);

    // GET /api/brains/:slug and the Map show the Brain's own name and colour.
    const card = brainReply.parse((await h.call(`/api/brains/${b.slug}`)).json);
    expect(card.sections.find((s) => s.code === "B")).toMatchObject({
      name: "Örnek Pazar",
      color: "data-6",
    });
    const map = mapReply.parse((await h.call(`/api/brains/${b.slug}/map`)).json);
    expect(map.sections.find((s) => s.code === "B")).toMatchObject({
      name: "Örnek Pazar",
      color: "data-6",
    });

    // Another Brain is unaffected.
    const theirs = (await sections(other.slug)).sections.find((s) => s.code === "B");
    expect(theirs).toEqual(before);

    const back = await reset(b.slug, "B");
    expect(back.status).toBe(200);
    // Contract list 7, line 15: as before, but now it says when and who reset it.
    const { changed, ...rest } = brainSectionReply.parse(back.json).section;
    expect({ ...rest, changed: null }).toEqual(before);
    expect(changed?.by?.name).toBe("Örnek Kurucu");
    expect((await sections(b.slug)).sections.find((s) => s.code === "B")?.changed).toEqual(changed);
    expect(await auditOf(b.id)).toEqual([
      {
        action: "brain.section",
        detail: { code: "B", name: true, color: true, definition: false },
      },
      { action: "brain.section_reset", detail: { code: "B" } },
    ]);
    expect(await owner("select 1 from brain_section where brain_id = $1", [b.id])).toHaveLength(0);
    expect(await auditOf(other.id)).toEqual([]);
  });

  it("a direct PATCH with a definition is 409 use_resection and changes nothing; a name and a colour still write", async () => {
    const b = await newBrain();
    const rows = () => owner("select * from brain_section where brain_id = $1", [b.id]);
    const version = async () =>
      (
        await owner<{ v: number }>("select sections_version as v from brain where id = $1", [b.id])
      )[0]?.v;
    const before = await version();
    const refused = await patch(b.slug, "D", { definition: "Örnek: nasıl çalıştıkları." });
    expect(refused.status).toBe(409);
    expect(apiError.parse(refused.json).error).toBe("use_resection");
    // A definition with a name is refused whole.
    expect((await patch(b.slug, "D", { name: "Örnek", definition: "Örnek." })).status).toBe(409);
    expect(await rows()).toHaveLength(0);
    expect(await version()).toBe(before);
    expect(await auditOf(b.id)).toEqual([]);
    const ok = await patch(b.slug, "D", { name: "Örnek Operasyon", color: "data-5" });
    expect(ok.status).toBe(200);
    expect(await version()).toBe(before);
  });

  it("a reset puts name and colour back and leaves a definition a re-sort wrote", async () => {
    const b = await newBrain();
    await owner(
      "insert into brain_section (brain_id, code, name, color, definition) values ($1, 'D', 'Örnek Ad', null, 'Örnek yeni tanım.')",
      [b.id],
    );
    const back = brainSectionReply.parse((await reset(b.slug, "D")).json);
    expect(back.section.own.name).toBe(false);
    expect(back.section.definition).toBe("Örnek yeni tanım.");
    expect(back.section.own.definition).toBe(true);
  });

  it("a bad colour, an empty name or an empty body is 400 and writes nothing", async () => {
    const b = await newBrain();
    for (const body of [
      { color: "#FF0000" },
      { color: "grey-4" },
      { name: "  " },
      {},
      { code: "Z" },
    ]) {
      const r = await patch(b.slug, "B", body);
      expect(r.status).toBe(400);
      expect(apiError.parse(r.json).error).toBe("bad_request");
    }
    expect(await auditOf(b.id)).toEqual([]);
  });

  it("a letter the kind lacks is 404; an archived Brain is 409; a guest is 403", async () => {
    const b = await newBrain();
    expect((await patch(b.slug, "M", { name: "Örnek" })).status).toBe(404);
    const archived = await newBrain("archived");
    const r = await patch(archived.slug, "B", { name: "Örnek" });
    expect(r.status).toBe(409);
    expect(apiError.parse(r.json).error).toBe("brain_archived");
    expect((await reset(archived.slug, "B")).status).toBe(409);
    expect((await patch(b.slug, "B", { name: "Örnek" }, g)).status).toBe(403);
    expect(await auditOf(b.id)).toEqual([]);
  });
});
