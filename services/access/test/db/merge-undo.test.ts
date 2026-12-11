// Geri al on a merge (contract list 1, line 42; task T8-5c): POST /api/brains/:slug/merges/:item_id/undo. A person's
// "Aynı" on an "Aynı mı?" card merged two things; this takes it back, refuses the pair, and writes the Geçmiş line.
// Against a real database, as hq_access. Örnek data only.

import { mergeRead, mergeUndoReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
  h = harness(devSettings(email));
  person = (await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" })).id;
  guest = harness(devSettings(guestEmail));
  await addPerson(guest.data, { email: guestEmail, name: "Örnek Misafir", role: "guest" });
});
afterAll(async () => {
  await Promise.all([h.end(), guest.end()]);
});

/** A Brain with two things of one name and their "Aynı mı?" card, as the engine makes it. */
async function cardFor() {
  const slug = unique("ornek-birlesme");
  const brain =
    (
      await owner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Birleşme') returning id::text",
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
  const keep = await thing("Örnek Kervan", "2026-03-01");
  const into = await thing("ÖRNEK KERVAN", "2026-03-02");
  const r = await h.data.suggestFromList(brain, [{ keep, into }], 20);
  expect(r.made).toBe(1);
  const item =
    (
      await owner<{ id: string }>(
        "select id::text from queue_item where brain_id = $1 and kind = 'match'",
        [brain],
      )
    )[0]?.id ?? "";
  return { slug, brain, keep, into, item };
}
const mergedInto = async (id: string) =>
  (
    await owner<{ m: string | null }>("select merged_into::text as m from thing where id = $1", [
      id,
    ])
  )[0]?.m ?? null;
const undo = (who: ReturnType<typeof harness>, slug: string, item: string, headers = {}) =>
  who.call(`/api/brains/${slug}/merges/${item}/undo`, { method: "POST", headers });

describe("Geri al on a merge (T8-5c)", () => {
  it("takes back a merge made with Aynı, refuses the pair for good, and writes the undo line", async () => {
    const c = await cardFor();
    const yes = await h.data.queue.decide(c.item, person, { decision: "approve" });
    expect(yes).not.toHaveProperty("refused");
    expect(await mergedInto(c.into)).toBe(c.keep);

    // What the Geçmiş line opens: the two names, and Geri al offered.
    const read = async () =>
      mergeRead.parse((await h.call(`/api/brains/${c.slug}/merges/${c.item}`)).json);
    expect(await read()).toMatchObject({
      state: "merged",
      a: { id: c.keep, name: "Örnek Kervan", source: null },
      b: { id: c.into, name: "ÖRNEK KERVAN" },
      undoable: true,
    });

    const r = await undo(h, c.slug, c.item);
    expect(r.status).toBe(200);
    const body = mergeUndoReply.parse(r.json);
    expect(await mergedInto(c.into)).toBeNull();
    const row = await owner<{ state: string; decided_by: string }>(
      "select state, decided_by::text from thing_match where id = $1",
      [body.match_id],
    );
    expect(row[0]).toEqual({ state: "refused", decided_by: person });
    // Geçmiş: the decision line and its undo, both pointing at the card.
    const lines = await owner<{ kind: string; act: string; person_id: string }>(
      `select kind, act, person_id::text from history_line
        where brain_id = $1 and source = 'queue_item' and source_id = $2 order by at, kind`,
      [c.brain, c.item],
    );
    expect(lines.map((l) => [l.kind, l.act])).toEqual([
      ["decision", "approve"],
      ["undo", "merge"],
    ]);
    expect(lines[1]?.person_id).toBe(person);
    expect(await read()).toMatchObject({ state: "refused", undoable: false });
    // Once only; and the refused pair never gets a card again.
    expect((await undo(h, c.slug, c.item)).json).toEqual({ error: "not_undoable" });
    expect((await h.data.suggestFromList(c.brain, [{ keep: c.keep, into: c.into }], 20)).made).toBe(
      0,
    );
  });

  it("refuses: a card answered Farklı, a merge built on since, a guest, Onlar, an archived Brain, a stranger's id", async () => {
    const no = await cardFor();
    await h.data.queue.decide(no.item, person, { decision: "dismiss" });
    const refusedNo = await undo(h, no.slug, no.item);
    expect([refusedNo.status, refusedNo.json]).toEqual([409, { error: "not_undoable" }]);

    // A later merge moved the thing that went in somewhere else: the row no longer holds, so nothing is taken back.
    const later = await cardFor();
    await h.data.queue.decide(later.item, person, { decision: "approve" });
    const third =
      (
        await owner<{ id: string }>(
          `insert into thing (brain_id, name, kind, section_code) values ($1, 'Örnek Kervan Han', 'org', 'B')
           returning id::text`,
          [later.brain],
        )
      )[0]?.id ?? "";
    await owner("update thing set merged_into = $2 where id = $1", [later.into, third]);
    expect((await undo(h, later.slug, later.item)).json).toEqual({ error: "not_undoable" });
    await owner("update thing set merged_into = $2 where id = $1", [later.into, later.keep]);

    expect((await undo(guest, later.slug, later.item)).status).toBe(403);
    expect((await guest.call(`/api/brains/${later.slug}/merges/${later.item}`)).status).toBe(403);
    expect(
      (await h.call(`/api/brains/${later.slug}/merges/00000000-0000-4000-8000-000000000000`))
        .status,
    ).toBe(404);
    expect((await undo(h, later.slug, later.item, { "x-hq-view": "owner" })).status).toBe(403);
    expect((await undo(h, later.slug, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await undo(h, "ornek-yok-boyle-beyin", later.item)).status).toBe(404);

    await owner("update brain set life = 'archived' where id = $1", [later.brain]);
    expect((await undo(h, later.slug, later.item)).json).toEqual({ error: "brain_archived" });
    expect(await mergedInto(later.into)).toBe(later.keep);
  });
});
