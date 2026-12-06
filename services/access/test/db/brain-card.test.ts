// The Brain card's `holes` and `hold_level3` (H3b), against a real database, as hq_access.

import { type BrainCard, brainReply, brainsReply, mapReply, newBrainReply } from "@hq/contracts";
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

async function made(): Promise<BrainCard> {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Kart ${unique("x")}`, kind: "company" },
  });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

/** The questions of the company kind, in no promised order. */
async function questions() {
  return asOwner<{ code: string; section_code: string }>(
    "select code, section_code from question where brain_kind = 'company' order by pos, code",
  );
}

async function claimFor(brainId: string, question: string, section: string, state: string) {
  await asOwner(
    `insert into claim (brain_id, kind, section_code, question_code, short, body, origin, state)
     values ($1, 'fact', $2, $3, 'Örnek kısa', 'Örnek cümle.', 'hand', $4)`,
    [brainId, section, question, state],
    true,
  );
}

const cardOf = async (slug: string) =>
  brainReply.parse((await h.call(`/api/brains/${slug}`)).json).brain;
const mapTotal = async (slug: string) =>
  mapReply.parse((await h.call(`/api/brains/${slug}/map`)).json).total.holes;

describe("the Brain card: holes", () => {
  it("a new Brain's holes are its kind's question count; a live fact answers one; proposed and superseded answer none", async () => {
    const qs = await questions();
    expect(qs.length).toBeGreaterThan(3);
    const brain = await made();
    expect((await cardOf(brain.slug)).holes).toBe(qs.length);

    const [q1, q2, q3] = qs;
    if (!q1 || !q2 || !q3) throw new Error("the company kind has too few questions");
    await claimFor(brain.id, q1.code, q1.section_code, "live");
    expect((await cardOf(brain.slug)).holes).toBe(qs.length - 1);

    await claimFor(brain.id, q2.code, q2.section_code, "proposed");
    await claimFor(brain.id, q3.code, q3.section_code, "superseded");
    expect((await cardOf(brain.slug)).holes).toBe(qs.length - 1);
  });

  it("equals the Map's total.holes, and is the same in the list", async () => {
    const qs = await questions();
    const brain = await made();
    const [q1, q2] = qs;
    if (!q1 || !q2) throw new Error("the company kind has too few questions");
    await claimFor(brain.id, q1.code, q1.section_code, "live");
    await claimFor(brain.id, q2.code, q2.section_code, "live");
    const one = await cardOf(brain.slug);
    expect(one.holes).toBe(await mapTotal(brain.slug));
    const { brains } = brainsReply.parse((await h.call("/api/brains")).json);
    expect(brains.find((b) => b.id === brain.id)?.holes).toBe(one.holes);
    // Our own Brain too: its card and its Map agree.
    expect(brains.find((b) => b.kind === "own")?.holes).toBe(await mapTotal("newworker"));
  });

  it("another Brain's live fact answers nothing here", async () => {
    const qs = await questions();
    const a = await made();
    const b = await made();
    const q = qs[0];
    if (!q) throw new Error("no question");
    await claimFor(a.id, q.code, q.section_code, "live");
    expect((await cardOf(b.slug)).holes).toBe(qs.length);
  });
});

describe("the Brain card: hold_level3", () => {
  it("is false on a new Brain and true after the switch is set; both calls carry it", async () => {
    const brain = await made();
    expect((await cardOf(brain.slug)).hold_level3).toBe(false);
    await asOwner("update brain set hold_level3 = true where id = $1", [brain.id]);
    expect((await cardOf(brain.slug)).hold_level3).toBe(true);
    const { brains } = brainsReply.parse((await h.call("/api/brains")).json);
    expect(brains.find((x) => x.id === brain.id)?.hold_level3).toBe(true);
    // A new Brain's own card, as the create call answers it, has the switch off.
    expect((await made()).hold_level3).toBe(false);
  });
});
