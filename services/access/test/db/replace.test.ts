// Task R20b: step (c), the replaced-fact pass, in the database (src/data/replace.ts). A mark writes the new fact's
// `replaces` and the old fact's `true_to` only when both facts are held; undo clears exactly what a run wrote; two
// Brains never meet; the facts read follow a thing's merges. Made-up "Örnek" text only. Needs the database
// (pnpm with-db ...).

import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { replaceCommand } from "../../src/cli/engine-replace.js";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { Mark } from "../../src/replace/types.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const data = createData(pool);
afterAll(() => pool.end());

const OLD = "Örnek Depo kirası 40.000 TL'dir";
const NEW = "1. madde: Örnek Depo kirası 55.000 TL olarak değiştirilmiştir";
let brain = "";
let other = "";

const newBrain = async (name: string) =>
  (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name) values ('company', $1, $2) returning id::text",
      [unique("r20b"), name],
    )
  )[0]?.id as string;

async function paper(
  b: string,
  title: string,
  bodies: string[],
  docDate: string | null = null,
  meta: unknown = {},
) {
  const rec = (
    await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, state, sha256, sensitivity, sorted_by, doc_date, doc_date_basis, meta)
       values ($1, 'file', 'upload', $2, 'read', $3, 1, 'rule', $4::date, case when $4::date is null then 'none' else 'stated' end, $5::jsonb)
       returning id::text`,
      [b, title, unique("sha"), docDate, JSON.stringify(meta)],
      true,
    )
  )[0]?.id as string;
  const passages: string[] = [];
  // Written last-first, so the order must come from start_char, not from the insert.
  for (let i = bodies.length - 1; i >= 0; i -= 1) {
    passages[i] = (
      await asOwner<{ id: string }>(
        `insert into passage (brain_id, record_id, body, start_char, end_char, sensitivity) values ($1, $2, $3, $4, $5, 1) returning id::text`,
        [b, rec, bodies[i], i * 100, i * 100 + 90],
        true,
      )
    )[0]?.id as string;
  }
  return { rec, passages };
}

async function thing(b: string, name: string, mergedInto: string | null = null) {
  return (
    await asOwner<{ id: string }>(
      "insert into thing (brain_id, kind, name, section_code, merged_into) values ($1, 'company', $2, 'B', $3) returning id::text",
      [b, name, mergedInto],
      true,
    )
  )[0]?.id as string;
}

async function fact(
  b: string,
  rec: string,
  passage: string,
  o: {
    quote: string;
    trust?: string;
    state?: string;
    from?: string | null;
    basis?: string | null;
    about?: string | null;
    to?: string | null;
  },
) {
  const trust = o.trust ?? "checked";
  return (
    await asOwner<{ id: string }>(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, worker, worker_version,
                          quote, trust, state, true_from, date_basis, about_id, true_to, check_verdict, checked_by_worker,
                          checked_by_version, checked_at)
       values ($1, 'fact', 'B', 'Örnek kira', 'Örnek kira', 'worker', $2, $3, 'ornek-reader', 1, $4, $5, $6, $7::date, $8,
               $9, $10::date, $11, $12, 1, case when $12::text is null then null else now() end)
       returning id::text`,
      [
        b,
        rec,
        passage,
        o.quote,
        trust,
        o.state ?? "live",
        o.from === undefined ? "2025-01-10" : o.from,
        o.basis === undefined ? "stated" : o.basis,
        o.about ?? null,
        o.to ?? null,
        trust === "draft" ? null : "holds",
        trust === "draft" ? null : "ornek-checker",
      ],
      true,
    )
  )[0]?.id as string;
}

const ends = async (id: string) =>
  (
    await asOwner<{ true_to: string | null; replaces: string | null; state: string }>(
      "select true_to::text, replaces::text, state from claim where id = $1",
      [id],
      true,
    )
  )[0];

/** A held pair in two papers of one Brain: the old rent and the addendum that changes it. */
async function pair(b: string, o: { oldTrust?: string; newTrust?: string } = {}) {
  const p1 = await paper(b, "Örnek kira sözleşmesi", [`${OLD}.`], "2025-01-10");
  const p2 = await paper(b, "Örnek kira eki", [`Ek. ${NEW}.`], "2025-03-01");
  const oldId = await fact(b, p1.rec, p1.passages[0] as string, {
    quote: OLD,
    trust: o.oldTrust,
  });
  const newId = await fact(b, p2.rec, p2.passages[0] as string, {
    quote: NEW,
    trust: o.newTrust,
    from: "2025-03-01",
  });
  const mark: Mark = {
    newId,
    oldId,
    closeOn: "2025-03-01",
    passageId: p2.passages[0] as string,
    start: 4,
    end: 4 + NEW.length,
    status: "in_force",
    scope: "yes",
  };
  return { oldId, newId, mark };
}

beforeAll(async () => {
  brain = await newBrain("Örnek Şirket");
  other = await newBrain("Örnek Öteki");
});

describe("the mark (R20b)", () => {
  it("writes the new fact's replaces and the old fact's true_to; the old fact stays live", async () => {
    const { oldId, newId, mark } = await pair(brain);
    const task = await data.startReplaceTask(brain);
    const done = await data.writeReplaceMarks(brain, task, [mark], { no_candidate: 3 });
    expect(done).toEqual({ applied: 1, refused: {} });
    expect(await ends(oldId)).toEqual({ true_to: "2025-03-01", replaces: null, state: "live" });
    expect(await ends(newId)).toMatchObject({ replaces: oldId, true_to: null, state: "live" });

    // one note: ids, offsets, labels and counts; never quote text
    const steps = await asOwner<{ message: unknown; verb: string; worker: string }>(
      "select message, verb, worker from run_step where task_id = $1",
      [task],
    );
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ verb: "replace_applied", worker: "replacer" });
    expect(steps[0]?.message).toEqual({
      items: [
        {
          kind: "link",
          claim: newId,
          old: oldId,
          closeOn: "2025-03-01",
          setOld: true,
          passageId: mark.passageId,
          start: mark.start,
          end: mark.end,
          status: "in_force",
          scope: "yes",
        },
      ],
      counts: { no_candidate: 3 },
    });
    expect(JSON.stringify(steps[0]?.message)).not.toContain("kira");
  });

  it("a draft new fact writes nothing", async () => {
    const { oldId, newId, mark } = await pair(brain, { newTrust: "draft" });
    const task = await data.startReplaceTask(brain);
    const done = await data.writeReplaceMarks(brain, task, [mark], {});
    expect(done.applied).toBe(0);
    expect(done.refused).toEqual({ not_held: 1 });
    expect(await ends(oldId)).toMatchObject({ true_to: null, replaces: null });
    expect(await ends(newId)).toMatchObject({ true_to: null, replaces: null });
  });

  it("a draft old fact writes nothing", async () => {
    const { oldId, newId, mark } = await pair(brain, { oldTrust: "draft" });
    const task = await data.startReplaceTask(brain);
    const done = await data.writeReplaceMarks(brain, task, [mark], {});
    expect(done.applied).toBe(0);
    expect(await ends(oldId)).toMatchObject({ true_to: null, replaces: null });
    expect(await ends(newId)).toMatchObject({ true_to: null, replaces: null });
  });

  it("a fact never replaces itself", async () => {
    const { oldId, mark } = await pair(brain);
    const task = await data.startReplaceTask(brain);
    const done = await data.writeReplaceMarks(brain, task, [{ ...mark, newId: oldId }], {});
    expect(done).toEqual({ applied: 0, refused: { same_fact: 1 } });
    expect(await ends(oldId)).toMatchObject({ true_to: null, replaces: null });
  });
});

describe("undo (R20b)", () => {
  it("clears exactly what the run wrote and nothing else", async () => {
    const a = await pair(brain);
    const b = await pair(brain);
    const runA = await data.startReplaceTask(brain);
    const runB = await data.startReplaceTask(brain);
    await data.writeReplaceMarks(brain, runA, [a.mark], {});
    await data.writeReplaceMarks(brain, runB, [b.mark], {});
    // step (a)'s undo reads its own verb only: a replace run is not its to clear
    expect(await data.undoEndDates(brain, runA)).toEqual({ cleared: 0, steps: 0 });
    // another Brain's undo of this run finds no step
    expect(await data.undoReplace(other, runA)).toEqual({ cleared: 0, steps: 0 });
    expect(await ends(a.newId)).toMatchObject({ replaces: a.oldId });

    expect(await data.undoReplace(brain, runA)).toEqual({ cleared: 2, steps: 1 });
    expect(await ends(a.oldId)).toMatchObject({ true_to: null, state: "live" });
    expect(await ends(a.newId)).toMatchObject({ replaces: null });
    // run B's mark stands
    expect(await ends(b.oldId)).toMatchObject({ true_to: "2025-03-01" });
    expect(await ends(b.newId)).toMatchObject({ replaces: b.oldId });
  });

  it("leaves an end date that was there before the run, and a value somebody changed since", async () => {
    const before = await pair(brain);
    await asOwner("update claim set true_to = '2025-03-01' where id = $1", [before.oldId], true);
    const changed = await pair(brain);
    const run = await data.startReplaceTask(brain);
    const done = await data.writeReplaceMarks(brain, run, [before.mark, changed.mark], {});
    expect(done.applied).toBe(2);
    await asOwner("update claim set true_to = '2025-04-01' where id = $1", [changed.oldId], true);
    expect(await data.undoReplace(brain, run)).toEqual({ cleared: 2, steps: 1 });
    expect(await ends(before.oldId)).toMatchObject({ true_to: "2025-03-01" });
    expect(await ends(before.newId)).toMatchObject({ replaces: null });
    expect(await ends(changed.oldId)).toMatchObject({ true_to: "2025-04-01" });
    expect(await ends(changed.newId)).toMatchObject({ replaces: null });
  });
});

describe("never across Brains (R20b)", () => {
  it("a mark naming another Brain's fact writes nothing, on either side", async () => {
    const mine = await pair(brain);
    const theirs = await pair(other);
    const run = await data.startReplaceTask(brain);
    const done = await data.writeReplaceMarks(
      brain,
      run,
      [
        { ...mine.mark, oldId: theirs.oldId },
        { ...mine.mark, newId: theirs.newId },
      ],
      {},
    );
    expect(done.applied).toBe(0);
    expect(await ends(theirs.oldId)).toMatchObject({ true_to: null, replaces: null });
    expect(await ends(theirs.newId)).toMatchObject({ true_to: null, replaces: null });
    expect(await ends(mine.oldId)).toMatchObject({ true_to: null, replaces: null });
    expect(await ends(mine.newId)).toMatchObject({ true_to: null, replaces: null });
  });

  it("a run's task of another Brain is refused before anything is written", async () => {
    const mine = await pair(brain);
    const theirTask = await data.startReplaceTask(other);
    await expect(data.writeReplaceMarks(brain, theirTask, [mine.mark], {})).rejects.toThrow(
      /not of this Brain/,
    );
    expect(await ends(mine.oldId)).toMatchObject({ true_to: null });
  });

  it("replaceFacts and replacePassages never return another Brain's rows", async () => {
    const theirs = await pair(other);
    const facts = await data.replaceFacts(brain);
    expect(facts.length).toBeGreaterThan(0);
    expect(facts.map((f) => f.id)).not.toContain(theirs.oldId);
    expect(facts.map((f) => f.id)).not.toContain(theirs.newId);
    const theirPaper = (await data.replaceFacts(other)).find((f) => f.id === theirs.newId);
    expect(theirPaper).toBeDefined();
    expect(await data.replacePassages(brain, theirPaper?.paper.recordId as string)).toEqual([]);
  });
});

describe("the facts the pass reads (R20b)", () => {
  let b = "";
  beforeAll(async () => {
    b = await newBrain("Örnek Okuma");
  });

  it("follows merged_into to its end, gives passage order, replacedBy and the paper", async () => {
    const end = await thing(b, "Örnek Depo A.Ş.");
    const middle = await thing(b, "Örnek Depo", end);
    const first = await thing(b, "Örnek Depocu", middle);
    const alone = await thing(b, "Örnek Yalnız");
    const p = await paper(b, "Örnek kira sözleşmesi", ["§1 giriş.", `§2 ${OLD}.`, "§9 son."]);
    const merged = await fact(b, p.rec, p.passages[1] as string, { quote: OLD, about: first });
    const plain = await fact(b, p.rec, p.passages[2] as string, {
      quote: "§9 son",
      about: alone,
      from: null,
      basis: null,
    });
    const newer = await fact(b, p.rec, p.passages[2] as string, {
      quote: "§9 son.",
      from: "2025-03-01",
    });
    await asOwner("update claim set replaces = $1 where id = $2", [merged, newer], true);

    const facts = await data.replaceFacts(b);
    const m = facts.find((f) => f.id === merged);
    expect(m).toMatchObject({
      aboutId: end,
      section: "B",
      statement: "Örnek kira",
      quote: OLD,
      passageId: p.passages[1],
      passageOrder: 1,
      trueFrom: "2025-01-10",
      dateBasis: "stated",
      replacedBy: true,
      trust: "checked",
      state: "live",
      paper: {
        recordId: p.rec,
        title: "Örnek kira sözleşmesi",
        docDateBasis: "none",
        // record_seen is the database's own rule (0012): the paper's level and its facts' sections
        seenLevel: 1,
        seenAreas: ["B"],
      },
    });
    expect(facts.find((f) => f.id === plain)).toMatchObject({
      aboutId: alone,
      passageOrder: 2,
      replacedBy: false,
    });
    expect(facts.find((f) => f.id === newer)).toMatchObject({ aboutId: null, replaces: merged });
    // order date first (nulls last)
    expect(facts.map((f) => f.id)).toEqual([merged, newer, plain]);

    const passages = await data.replacePassages(b, p.rec);
    expect(passages.map((x) => [x.id, x.order])).toEqual([
      [p.passages[0], 0],
      [p.passages[1], 1],
      [p.passages[2], 2],
    ]);
  });

  it("leaves out facts that are not live (a worker fact always has a quote), and a draft replacing nothing counts", async () => {
    const p = await paper(b, "Örnek ikinci", ["Örnek bir. Örnek iki."]);
    const gone = await fact(b, p.rec, p.passages[0] as string, {
      quote: "Örnek bir.",
      state: "superseded",
    });
    const target = await fact(b, p.rec, p.passages[0] as string, { quote: "Örnek iki." });
    const draft = await fact(b, p.rec, p.passages[0] as string, {
      quote: "Örnek iki.",
      trust: "draft",
    });
    await asOwner("update claim set replaces = $1 where id = $2", [target, draft], true);
    const ids = (await data.replaceFacts(b)).map((f) => f.id);
    expect(ids).not.toContain(gone);
    const t = (await data.replaceFacts(b)).find((f) => f.id === target);
    expect(t?.replacedBy).toBe(false);
    expect((await data.replaceFacts(b)).find((f) => f.id === draft)?.trust).toBe("draft");
  });

  it("an assumed date counts for the order only when it equals a stated paper date", async () => {
    const c = await newBrain("Örnek Sıra");
    const stated = await paper(c, "Örnek belli", ["Örnek A."], "2024-06-01");
    const loose = await paper(c, "Örnek gevşek", ["Örnek B."]);
    const late = await fact(c, stated.rec, stated.passages[0] as string, {
      quote: "Örnek A.",
      from: "2024-06-01",
      basis: "assumed",
    });
    const noOrder = await fact(c, loose.rec, loose.passages[0] as string, {
      quote: "Örnek B.",
      from: "2020-01-01",
      basis: "assumed",
    });
    const early = await fact(c, loose.rec, loose.passages[0] as string, {
      quote: "Örnek B.",
      from: "2023-01-01",
    });
    expect((await data.replaceFacts(c)).map((f) => f.id)).toEqual([early, late, noOrder]);
  });

  it("the own keys are the Brain's own name, as O1 builds them", async () => {
    const keys = await data.replaceOwnKeys(b);
    expect(keys.size).toBeGreaterThan(0);
    expect([...keys].some((k) => k.includes("okuma"))).toBe(true);
  });
});

describe("pnpm engine:replace --dry (R20b)", () => {
  it("prints counts only and writes nothing", async () => {
    const c = await newBrain("Örnek Kavak Yazılım");
    const slug = (await asOwner<{ slug: string }>("select slug from brain where id = $1", [c]))[0]
      ?.slug as string;
    const about = await thing(c, "Örnek Depo");
    const meta = {
      owner: { names: ["Örnek Kavak Yazılım A.Ş."], bodies: [], build: "o1", from: "title" },
    };
    const p1 = await paper(c, "Örnek kira sözleşmesi", [`${OLD}.`], "2025-01-10", meta);
    const p2 = await paper(c, "Örnek kira eki", [`Ek. ${NEW}.`], "2025-03-01", meta);
    const oldId = await fact(c, p1.rec, p1.passages[0] as string, { quote: OLD, about });
    const newId = await fact(c, p2.rec, p2.passages[0] as string, {
      quote: NEW,
      about,
      from: "2025-03-01",
    });
    await fact(c, p2.rec, p2.passages[0] as string, { quote: NEW, about, trust: "draft" });
    const lines: string[] = [];
    const env = { ACCESS_DATABASE_URL: ACCESS_URL };
    const empty = join(tmpdir(), unique("ornek-root")); // no config/replace.yaml: the defaults
    expect(await replaceCommand(env, [slug, "--dry"], (l) => lines.push(l), empty)).toBe(0);
    const out = lines.join("\n");
    expect(out).toContain("max_candidates 5, overlap_min 0.3");
    expect(out).toContain("facts seen 3, held 2");
    expect(out).toContain("refused (new side): no_candidate 1, not_held 1");
    expect(out).toContain("would call 1, pairs 1");
    expect(out).toContain("out of order: facts with a newer one 1, new pairs 0");
    expect(out).not.toContain("kira");
    expect(out).not.toContain(oldId);
    expect(await ends(oldId)).toMatchObject({ true_to: null, replaces: null });
    expect(await ends(newId)).toMatchObject({ replaces: null });
    expect(await asOwner("select 1 from run_step where brain_id = $1", [c])).toHaveLength(0);

    // the undo path and the use line
    lines.length = 0;
    const none = "00000000-0000-4000-8000-000000000000";
    expect(await replaceCommand(env, [slug, "--undo", none], (l) => lines.push(l), empty)).toBe(0);
    expect(lines).toEqual(["undo: 0 steps read, 0 facts cleared"]);
    expect(await replaceCommand(env, [slug, "--dry", "--undo", none], () => {}, empty)).toBe(2);
    expect(await replaceCommand(env, [slug], () => {}, empty)).toBe(2);
    expect(await replaceCommand(env, [slug, "--write"], () => {}, empty)).toBe(2);
  });
});
