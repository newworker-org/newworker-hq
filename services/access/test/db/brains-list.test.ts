// Contract line C1 (10 Dec 2026): Beyinler's columns in GET /api/brains, per Brain: files, waiting items, the next
// step with who owes it and since when, and the health word (null until page 7's rules). Örnek data only.

import { randomUUID } from "node:crypto";
import { brainsReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

async function brain(phase: string | null, kind = "company") {
  const slug = unique("ornek-liste");
  const rows = await asOwner<{ id: string }>(
    `insert into brain (kind, slug, name, state, phase) values ($1, $2, 'Örnek Liste A.Ş.', 'prospect', $3)
     returning id::text`,
    [kind, slug, phase],
  );
  return { id: rows[0]?.id ?? "", slug };
}
const line = async (slug: string) => {
  const r = await h.call("/api/brains");
  expect(r.status).toBe(200);
  const found = brainsReply.parse(r.json).brains.find((b) => b.slug === slug);
  if (!found) throw new Error("the Brain is not in the list");
  return found;
};

describe("Beyinler's columns", () => {
  it("a new Brain has no files, nothing waiting, its first gate item owed by its owner since it was made, no health word", async () => {
    const b = await brain("P0");
    const l = await line(b.slug);
    expect(l).toMatchObject({ files: 0, waiting: 0, health: null });
    expect(l.next_step).toMatchObject({ item: "p0-dis-beyin", owner: "team" });
    expect(Date.parse(l.next_step?.since ?? "")).toBeGreaterThan(Date.now() - 60_000);
  });

  it("a tick moves the next step to the next item and its since to the tick; an untick brings it back", async () => {
    const b = await brain("P1");
    expect((await line(b.slug)).next_step?.item).toBe("p1-siparis");
    await asOwner(
      `insert into phase_event (brain_id, kind, item, at) values ($1, 'tick', 'p1-siparis', '2026-12-01T09:00:00Z')`,
      [b.id],
      true,
    );
    expect((await line(b.slug)).next_step).toEqual({
      item: "p1-veri",
      owner: "them",
      since: "2026-12-01T09:00:00.000000Z",
    });
    await asOwner(
      `insert into phase_event (brain_id, kind, item, at) values ($1, 'untick', 'p1-siparis', '2026-12-02T09:00:00Z')`,
      [b.id],
      true,
    );
    expect((await line(b.slug)).next_step).toEqual({
      item: "p1-siparis",
      owner: "them",
      since: "2026-12-02T09:00:00.000000Z",
    });
  });

  it("P5, a gate all ticked and our own Brain have no next step", async () => {
    const p5 = await brain("P5");
    expect((await line(p5.slug)).next_step).toBeNull();
    const p4 = await brain("P4");
    for (const item of ["p4-sinav", "p4-kabul"]) {
      await asOwner(
        `insert into phase_event (brain_id, kind, item) values ($1, 'tick', $2)`,
        [p4.id, item],
        true,
      );
    }
    expect((await line(p4.slug)).next_step).toBeNull();
    const all = brainsReply.parse((await h.call("/api/brains")).json).brains;
    for (const own of all.filter((b) => b.kind === "own")) expect(own.next_step).toBeNull();
  });

  it("counts the files of its drops and its open Bekleyen items, its own only", async () => {
    const b = await brain("P3");
    const other = await brain("P3");
    for (const [id, files] of [
      [b.id, 3],
      [b.id, 2],
      [other.id, 7],
    ] as const) {
      const batch = randomUUID();
      await asOwner("insert into batch (id, brain_id) values ($1, $2)", [batch, id], true);
      await asOwner(
        "insert into tally_delta (brain_id, batch_id, key, n) values ($1, $2, 'files', $3)",
        [id, batch, files],
        true,
      );
    }
    await asOwner(
      "insert into queue_item (brain_id, kind, title) values ($1, 'clash', 'Örnek bekleyen'), ($1, 'sort', 'Örnek bekleyen 2')",
      [b.id],
      true,
    );
    expect(await line(b.slug)).toMatchObject({ files: 5, waiting: 2 });
    expect(await line(other.slug)).toMatchObject({ files: 7, waiting: 0 });
  });
});
