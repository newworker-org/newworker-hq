// S3 of the screen walk of 7 Dec 2026: one count for each word, the same on every read.
//   bilgi = the kept live facts (`facts:live`, `area:<code>` of tally_sum). These keys hold live gap
//           claims too; leaving them out needs a contract key (reported to the coordinator).
//   boşluk = the open questions (holes), the same on the card, the list, the Map and tally().
//   `gaps` keeps api.md's meaning: live claims of kind gap.

import { type BrainCard, brainReply, brainsReply, mapReply, newBrainReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tally } from "../../src/data/brains.js";
import { inBrain, work } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

async function made(): Promise<BrainCard> {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Sayı ${unique("x")}`, kind: "company" },
  });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

async function claim(
  brainId: string,
  kind: string,
  state: string,
  section: string,
  question: string | null,
  about: string | null,
) {
  await asOwner(
    `insert into claim (brain_id, kind, section_code, question_code, about_id, short, body, origin, state)
     values ($1, $2, $3, $4, $5, 'Örnek kısa', 'Örnek cümle.', 'hand', $6)`,
    [brainId, kind, section, question, about, state],
    true,
  );
}

describe("one count of bilgi and of boşluk", () => {
  it("the card, the page, the list, the Map and tally() give the same two numbers", async () => {
    const qs = await asOwner<{ code: string; section_code: string }>(
      "select code, section_code from question where brain_kind = 'company' order by pos, code",
    );
    const [q1, q2, q3, q4] = qs;
    if (!q1 || !q2 || !q3 || !q4) throw new Error("the company kind has too few questions");
    const brain = await made();
    const [thing] = await asOwner<{ id: string }>(
      `insert into thing (brain_id, name, section_code) values ($1, 'Örnek Fatura 1', $2) returning id`,
      [brain.id, q1.section_code],
      true,
    );
    const about = thing?.id ?? "";
    // Two live facts (one about the thing), one proposed fact, one live gap claim about the thing,
    // and a missing answer (a gap claim on question 2).
    await claim(brain.id, "fact", "live", q1.section_code, q1.code, about);
    await claim(brain.id, "fact", "live", q3.section_code, q3.code, null);
    await claim(brain.id, "fact", "proposed", q4.section_code, q4.code, null);
    await claim(brain.id, "gap", "live", q1.section_code, null, about);
    await claim(brain.id, "gap", "live", q2.section_code, q2.code, null);

    // Live: two facts and two gap claims. The proposed fact is not counted. Questions 1, 2 and 3
    // have a live claim (any live claim closes a question, as everywhere else).
    const bilgi = 4;
    const bosluk = qs.length - 3;
    const card = brainReply.parse((await h.call(`/api/brains/${brain.slug}`)).json).brain;
    expect([card.claims, card.gaps, card.holes]).toEqual([bilgi, 2, bosluk]);
    const listed = brainsReply
      .parse((await h.call("/api/brains")).json)
      .brains.find((b) => b.id === brain.id);
    expect([listed?.claims, listed?.gaps, listed?.holes]).toEqual([bilgi, 2, bosluk]);
    const map = mapReply.parse((await h.call(`/api/brains/${brain.slug}/map`)).json);
    expect([map.total.claims, map.total.holes]).toEqual([bilgi, bosluk]);
    expect(map.sections.reduce((n, s) => n + s.claims, 0)).toBe(bilgi);

    const pool = nodePool(ACCESS_URL, () => {});
    try {
      const read = (of?: { section?: string }) =>
        work(pool, (tx) => inBrain(tx, brain.id, () => tally(tx, brain.id, "company", of)));
      expect(await read()).toEqual({ bilgi, bosluk });
      const areas = await Promise.all(map.sections.map((s) => read({ section: s.code })));
      expect(areas.map((a) => a.bilgi)).toEqual(map.sections.map((s) => s.claims));
      expect(areas.map((a) => a.bosluk)).toEqual(map.sections.map((s) => s.holes));
      // Read from the kept sums, never counted on load: a delta of the sum alone moves every read.
      await asOwner(
        "insert into tally_delta (brain_id, batch_id, key, n) values ($1, null, 'facts:live', 5)",
        [brain.id],
        true,
      );
      expect((await read()).bilgi).toBe(bilgi + 5);
      const again = brainReply.parse((await h.call(`/api/brains/${brain.slug}`)).json).brain;
      expect(again.claims).toBe(bilgi + 5);
    } finally {
      await pool.end();
    }
  });
});
