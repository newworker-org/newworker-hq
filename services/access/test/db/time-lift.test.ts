// R19b: the date lift's query against a real database. Only stated dates count; file, assumed and no date do not; another
// Brain's claim is never read. Every passage stays in the list. Made-up "Örnek" data.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Fused } from "../../src/data/fuse.js";
import { timeLifted } from "../../src/data/passages.js";
import { inBrain, work } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

describe("the date lift query (R19b)", () => {
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  let other = "";
  const ids: Record<string, string> = {};

  const brainOf = async (slug: string) =>
    (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Kavak Yazılım A.Ş.', 'customer') returning id::text",
        [unique(slug)],
      )
    )[0]?.id as string;

  const add = async (
    b: string,
    key: string,
    o: { doc?: string; basis?: string; claim?: { from: string; basis: string } },
  ) => {
    const rec = (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity, sha256, doc_date, doc_date_basis)
         values ($1, 'note', 'typed', 'Örnek belge', 'parsed', 1, $2, $3::date, $4) returning id::text`,
        [b, unique("sha"), o.doc ?? null, o.basis ?? null],
        true,
      )
    )[0]?.id as string;
    const pas = (
      await asOwner<{ id: string }>(
        "insert into passage (record_id, brain_id, body, sensitivity) values ($1, $2, 'Örnek kira bedeli.', 1) returning id::text",
        [rec, b],
        true,
      )
    )[0]?.id as string;
    ids[key] = pas;
    if (o.claim)
      await asOwner(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id,
                            worker, worker_version, quote, trust, state, sensitivity_stated, true_from, date_basis)
         values ($1, 'fact', 'B', 'Örnek', 'Örnek kira bedeli.', 'worker', $2, $3, 'ornek-reader', 1, 'Örnek kira bedeli.',
                 'draft', 'live', 1, $4::date, $5)`,
        [b, rec, pas, o.claim.from, o.claim.basis],
        true,
      );
  };

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    brain = await brainOf("ornek-time");
    other = await brainOf("ornek-time-other");
    await add(brain, "doc_stated", { doc: "2024-03-10", basis: "stated" });
    await add(brain, "doc_file", { doc: "2024-03-12", basis: "file" });
    await add(brain, "claim_stated", { claim: { from: "2024-03-20", basis: "stated" } });
    await add(brain, "claim_assumed", { claim: { from: "2024-03-21", basis: "assumed" } });
    await add(brain, "undated", {});
    // A stated claim in the window, but in another Brain: it must never be read from this Brain's transaction.
    await add(other, "other_brain", { doc: "2024-03-15", basis: "stated" });
  }, 60_000);
  afterAll(() => pool?.end());

  const list = (): Fused[] =>
    ["undated", "claim_assumed", "doc_file", "other_brain", "claim_stated", "doc_stated"].map(
      (k, i) => ({ id: ids[k] as string, via: "words" as const, score: 1 / (20 + i + 1) }),
    );
  const lift = (question: string, b: number) =>
    work(pool, (tx) => inBrain(tx, brain, () => timeLifted(tx, brain, list(), { question, b })));

  it("lifts the two stated dates in the window and nothing else, and keeps all six", async () => {
    const got = await lift("Mart 2024 kirası nedir?", 0.1);
    expect(got.list).toHaveLength(6);
    expect(got.list.map((f) => f.id).sort()).toEqual(
      list()
        .map((f) => f.id)
        .sort(),
    );
    expect(
      got.list
        .slice(0, 2)
        .map((f) => f.id)
        .sort(),
    ).toEqual([ids.claim_stated, ids.doc_stated].sort());
    expect(got.applied).toMatchObject({ from: "2024-03-01", to: "2024-03-31", lifted: 2 });
    // The rest keep their order.
    expect(got.list.slice(2).map((f) => f.id)).toEqual(
      ["undated", "claim_assumed", "doc_file", "other_brain"].map((k) => ids[k]),
    );
  });

  it("with b 0, or no time word, the list is the same and nothing is applied", async () => {
    for (const [q, b] of [
      ["Mart 2024 kirası nedir?", 0],
      ["Kira nedir?", 0.1],
    ] as const) {
      const got = await lift(q, b);
      expect(got.list.map((f) => f.id)).toEqual(list().map((f) => f.id));
      expect(got.applied).toBeNull();
    }
  });
});
