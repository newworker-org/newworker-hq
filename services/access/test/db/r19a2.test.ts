// Task R19a2: the answer side of end dates, in the database. A replaced fact is retired only by a live, checked newer
// fact (with the switch on); a draft retires nothing; the pairs read for the answer stay inside the asker's view.
// Made-up "Örnek" text only. Needs the database (pnpm with-db ...).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const data = createData(pool);
afterAll(() => pool.end());

const OLD = "Örnek Depo kirası 1 Mart 2025'e kadar 40.000 TL idi";
const NEW = "bu tarihten sonra Örnek Depo kirası 55.000 TL'dir";
let brain = "";
let other = "";
const pas: Record<string, string> = {};
const claim: Record<string, string> = {};

async function passage(b: string, key: string, body: string) {
  const rec = (
    await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, state, sha256, sensitivity, sorted_by) values ($1, 'file', 'upload', $2, 'read', $3, 1, 'rule') returning id::text`,
      [b, `Örnek ${key}`, unique("sha")],
      true,
    )
  )[0]?.id as string;
  pas[key] = (
    await asOwner<{ id: string }>(
      `insert into passage (brain_id, record_id, body, start_char, end_char, sensitivity) values ($1, $2, $3, 0, 40, 1) returning id::text`,
      [b, rec, body],
      true,
    )
  )[0]?.id as string;
  return rec;
}

async function fact(
  b: string,
  key: string,
  rec: string,
  passageKey: string,
  o: {
    quote: string;
    trust?: string;
    state?: string;
    replaces?: string;
    to?: string;
    from?: string;
    level?: number;
  },
) {
  const trust = o.trust ?? "checked";
  claim[key] = (
    await asOwner<{ id: string }>(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, worker, worker_version,
                          quote, trust, state, replaces, true_to, true_from, check_verdict, checked_by_worker,
                          checked_by_version, checked_at, sensitivity_stated)
       values ($1, 'fact', 'B', $2, $2, 'worker', $3, $4, 'ornek-reader', 1, $5, $6, $7, $8, $9::date, $10::date,
               $11, $12, 1, case when $12::text is null then null else now() end, $13)
       returning id::text`,
      [
        b,
        `Kira ${key}`,
        rec,
        pas[passageKey],
        o.quote,
        trust,
        o.state ?? "live",
        o.replaces ?? null,
        o.to ?? null,
        o.from ?? null,
        trust === "draft" ? null : "holds",
        trust === "draft" ? null : "ornek-checker",
        o.level && o.level > 1 ? o.level : null,
      ],
      true,
    )
  )[0]?.id as string;
}

beforeAll(async () => {
  brain = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
      [unique("r19a2")],
    )
  )[0]?.id as string;
  other = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Öteki') returning id::text",
      [unique("r19a2o")],
    )
  )[0]?.id as string;
  const body = `${OLD}; ${NEW}.`;
  const r1 = await passage(brain, "paper", body);
  const r2 = await passage(brain, "later", `${NEW}.`);
  await fact(brain, "old", r1, "paper", { quote: OLD, to: "2025-03-01" });
  await fact(brain, "new", r2, "later", { quote: NEW, from: "2025-03-01", replaces: claim.old });
  // A second pair where the newer fact is only a draft.
  const r3 = await passage(brain, "draftOld", "Örnek Kasa 10 TL idi.");
  const r4 = await passage(brain, "draftNew", "Örnek Kasa artık 12 TL.");
  await fact(brain, "dOld", r3, "draftOld", { quote: "Örnek Kasa 10 TL idi." });
  await fact(brain, "dNew", r4, "draftNew", {
    quote: "Örnek Kasa artık 12 TL.",
    trust: "draft",
    replaces: claim.dOld,
  });
  // A correction: the old fact is superseded. It is not "replaced on a date".
  const r7 = await passage(brain, "corOld", "Örnek Yanlış 5 TL idi.");
  const r8 = await passage(brain, "corNew", "Örnek Doğru 6 TL.");
  await fact(brain, "cOld", r7, "corOld", { quote: "Örnek Yanlış 5 TL idi.", state: "superseded" });
  await fact(brain, "cNew", r8, "corNew", {
    quote: "Örnek Doğru 6 TL.",
    replaces: claim.cOld,
    from: "2025-05-01",
  });
  // A third pair, hidden from a low asker by level.
  const r5 = await passage(brain, "hiOld", "Örnek Gizli 1 TL idi.");
  const r6 = await passage(brain, "hiNew", "Örnek Gizli artık 2 TL.");
  await fact(brain, "hOld", r5, "hiOld", { quote: "Örnek Gizli 1 TL idi.", level: 4 });
  await fact(brain, "hNew", r6, "hiNew", {
    quote: "Örnek Gizli artık 2 TL.",
    replaces: claim.hOld,
    level: 4,
    from: "2025-04-01",
  });
});

describe("retiredQuotes with end dates", () => {
  it("off: any fact that something replaces is retired, a draft included (as today)", async () => {
    const got = await data.retiredQuotes(brain, [pas.draftOld as string, pas.paper as string]);
    expect(got.get(pas.draftOld as string)).toEqual(["Örnek Kasa 10 TL idi."]);
    expect(got.get(pas.paper as string)).toEqual([OLD]);
  });
  it("on: a draft retires nothing, a live checked fact does", async () => {
    const got = await data.retiredQuotes(
      brain,
      [pas.draftOld as string, pas.paper as string],
      true,
    );
    expect(got.has(pas.draftOld as string)).toBe(false);
    expect(got.get(pas.paper as string)).toEqual([OLD]);
  });
  it("never reads another Brain's passage", async () => {
    expect((await data.retiredQuotes(other, [pas.paper as string], true)).size).toBe(0);
  });
});

describe("replacedFacts", () => {
  const ids = () =>
    ["paper", "later", "draftOld", "draftNew", "hiOld", "hiNew"].map((k) => pas[k] as string);
  it("gives the pair with the date, and none for a draft", async () => {
    const rows = await data.replacedFacts(brain, { level: 2, sections: ["B"] }, ids());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      oldQuote: OLD,
      newQuote: NEW,
      replacedOn: "2025-03-01",
      oldStatement: "Kira old",
      newStatement: "Kira new",
    });
  });
  it("never reads a superseded (corrected) old fact", async () => {
    const rows = await data.replacedFacts(brain, { level: 2, sections: ["B"] }, [
      pas.corOld as string,
      pas.corNew as string,
    ]);
    expect(rows).toHaveLength(0);
  });
  it("hides a pair above the asker's level and a pair outside the asker's areas", async () => {
    const high = await data.replacedFacts(brain, { level: 4, sections: ["B"] }, ids());
    expect(high).toHaveLength(2);
    const area = await data.replacedFacts(brain, { level: 4, sections: ["D"] }, ids());
    expect(area).toHaveLength(0);
  });
  it("reads nothing from another Brain", async () => {
    expect(await data.replacedFacts(other, { level: 4, sections: ["B"] }, ids())).toHaveLength(0);
  });
});
