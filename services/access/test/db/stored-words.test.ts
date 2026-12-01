// 0008: the word list of a fact and of a passage is stored by the database. Made-up "Örnek" text only.
// The list must equal the expression of work/fold.ts, follow a changed statement, and be what the
// search reads. The answer level must be the same with the Brain named on the answer_fact reads.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { DbPool } from "../../src/platform/types.js";
import {
  CAPITALS,
  foldSql,
  LATIN_FROM,
  LATIN_TO,
  latinSql,
  MARK_SPACES,
  MARKS,
  SMALLS,
  unmarkSql,
} from "../../src/work/fold.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

// Every Turkish capital and small letter and every quote mark, each inside its own word.
const LETTERS = [...CAPITALS, ...SMALLS].map((c) => `ka${c}ba`).join(" ");
const QUOTED = [...MARKS].map((m) => `${m}ör${m}nek`).join(" ");
const SAMPLE = `${LETTERS} ${QUOTED}`;

describe("stored word lists (0008)", () => {
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  let record = "";
  let passage = "";
  const view = { level: 2, sections: ["B"] };
  const sent: string[] = [];
  const spy: DbPool = {
    connect: async () => {
      const c = await pool.connect();
      const query = c.query.bind(c) as (...a: unknown[]) => unknown;
      (c as { query: unknown }).query = (...a: unknown[]) => {
        sent.push(String(a[0]));
        return query(...a);
      };
      return c;
    },
  };

  async function claim(body: string, quote: string = body) {
    const passage = (
      await asOwner<{ id: string }>(
        "insert into passage (record_id, brain_id, body, sensitivity) values ($1, $2, $3, 1) returning id::text",
        [record, brain, quote],
        true,
      )
    )[0]?.id;
    return (
      await asOwner<{ id: string }>(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, worker,
                            worker_version, quote, trust, state, check_verdict,
                            checked_by_worker, checked_by_version, checked_at)
         values ($1, 'fact', 'B', 'k', $2, 'worker', $3, $4, 'ornek-reader', 1, $5, 'checked', 'live', 'holds', 'ornek-checker', 1, now())
         returning id::text`,
        [brain, body, record, passage, quote],
        true,
      )
    )[0]?.id as string;
  }

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    brain =
      (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
          [unique("ornek-words")],
        )
      )[0]?.id ?? "";
    record =
      (
        await asOwner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, state, sensitivity)
           values ($1, 'note', 'typed', 'Örnek belge', 'parsed', 1) returning id::text`,
          [brain],
          true,
        )
      )[0]?.id ?? "";
    passage =
      (
        await asOwner<{ id: string }>(
          `insert into passage (record_id, brain_id, body, sensitivity)
           values ($1, $2, $3, 1) returning id::text`,
          [record, brain, SAMPLE],
          true,
        )
      )[0]?.id ?? "";
  });
  afterAll(() => pool?.end());

  it("the stored list of a fact equals the fold.ts expression, exact and plain", async () => {
    const id = await claim(SAMPLE, SAMPLE);
    const folded = unmarkSql(foldSql("c.body || ' ' || coalesce(c.quote, '')", 1, 2), 3, 4);
    const [r] = await asOwner<{ same: boolean; plain: boolean; words: string }>(
      `select c.words = to_tsvector('turkish', ${folded}) as same,
              c.words_plain = to_tsvector('turkish', ${latinSql(folded, 5, 6)}) as plain, c.words::text as words
         from claim c where c.id = $7`,
      [CAPITALS, SMALLS, MARKS, MARK_SPACES, LATIN_FROM, LATIN_TO, id],
      true,
    );
    expect(r?.same).toBe(true);
    expect(r?.plain).toBe(true);
    expect(r?.words).toContain("nek");
    for (const m of MARKS) expect(r?.words).not.toContain(m);
  });

  it("the stored list of a passage equals the same expression", async () => {
    const folded = unmarkSql(foldSql("p.body", 1, 2), 3, 4);
    const [r] = await asOwner<{ same: boolean; plain: boolean }>(
      `select p.words = to_tsvector('turkish', ${folded}) as same,
              p.words_plain = to_tsvector('turkish', ${latinSql(folded, 5, 6)}) as plain
         from passage p where p.id = $7`,
      [CAPITALS, SMALLS, MARKS, MARK_SPACES, LATIN_FROM, LATIN_TO, passage],
      true,
    );
    expect(r).toEqual({ same: true, plain: true });
  });

  it("a changed statement changes its list, and nothing can set the list by hand", async () => {
    const id = await claim("Örnek eski cümle.", "Örnek kayıt.");
    const read = async () =>
      (
        await asOwner<{ w: string }>("select words::text as w from claim where id = $1", [id], true)
      )[0]?.w;
    const before = await read();
    expect(before).toContain("eski");
    await asOwner("update claim set body = 'Örnek yeni cümle.' where id = $1", [id], true);
    const after = await read();
    expect(after).not.toBe(before);
    expect(after).not.toContain("eski");
    await expect(
      asOwner("update claim set words = 'x'::tsvector where id = $1", [id], true),
    ).rejects.toThrow(/only be updated to DEFAULT/);
  });

  it("the search returns the same order as before the stored lists, and reads them", async () => {
    const data = createData(spy);
    const a = await claim("Örnek sözleşme teminat limiti.");
    const b = await claim("Örnek sozlesme kaydı.");
    const c = await claim("“Teminat” mektubu geldi.");
    sent.length = 0;
    const found = (await data.findFacts(brain, view, { names: [], words: ["sözleşme", "teminat"] }))
      .facts;
    // a holds both words (1 + 1); b holds one in plain letters (half); c holds one with the marks around it.
    expect(found[0]?.id).toBe(a);
    expect(new Set(found.slice(1, 3).map((f) => f.id))).toEqual(new Set([b, c]));
    const search = sent.find((s) => s.includes("plainto_tsquery")) ?? "";
    expect(search).toContain("c.words @@");
    expect(search).toContain("c.words_plain @@");
    expect(search).not.toContain("to_tsvector");
  });

  it("the passage search returns the same order as before the stored lists, and reads them", async () => {
    const data = createData(spy);
    await claim("Örnek tersane kuyumcu ortaklığı.");
    await claim("Örnek tersane kaydı.");
    await claim("“Kuyumcu” defteri.");
    await claim("Örnek tersane kuyumcu.");
    sent.length = 0;
    const found = (await data.findPassages(brain, view, { words: ["tersane", "kuyumcu"] }))
      .passages;
    // Both words (two passages: they tie), then one word each; the rarer word weighs more.
    const bodies = found.map((p) => p.body);
    expect(new Set(bodies.slice(0, 2))).toEqual(
      new Set(["Örnek tersane kuyumcu ortaklığı.", "Örnek tersane kuyumcu."]),
    );
    expect(new Set(bodies.slice(2))).toEqual(
      new Set(["“Kuyumcu” defteri.", "Örnek tersane kaydı."]),
    );
    // A word in plain letters finds the passage that holds it with Turkish letters (the plain list).
    await claim("Örnek çalışma metni.");
    const plain = (await data.findPassages(brain, view, { words: ["calisma"] })).passages;
    expect(plain.map((p) => p.body)).toEqual(["Örnek çalışma metni."]);
    // Since 0011 the passage search reads the stored words from the word table, which the database fills from these
    // same lists (passage-words.test.ts). It makes stored words of the question's words only, never of a passage's text.
    const search = sent.find((s) => s.includes("from passage_word")) ?? "";
    expect(search).toContain("from passage_word");
    const made = [...search.matchAll(/to_tsvector\('turkish', ([^)]*)/g)].map((m) => m[1] ?? "");
    expect(made.length).toBeGreaterThan(0);
    expect(made.every((arg) => arg.includes("w.word") && !arg.includes("body"))).toBe(true);
  });

  it("an answer's level is the highest of the facts it names, with the Brain named on each read", async () => {
    const low = await claim("Örnek açık bilgi.");
    const high = await claim("Örnek gizli bilgi.");
    await asOwner("update claim set sensitivity_stated = 3 where id = $1", [high], true);
    const [q] = await asOwner<{ id: string }>(
      `with t as (insert into task (brain_id, worker, kind, trigger, state)
                  values ($1, 'answerer', 'ask', 'hand', 'done') returning id)
       insert into answer (brain_id, task_id, question, found, sensitivity)
       select $1, t.id, 'Örnek soru?', true, 2 from t returning id::text`,
      [brain],
      true,
    );
    const answer = q?.id as string;
    await asOwner(
      "insert into answer_fact (brain_id, answer_id, claim_id, use) values ($1, $2, $3, 'seen')",
      [brain, answer, low],
      true,
    );
    const level = async () =>
      (
        await asOwner<{ s: number }>(
          "select sensitivity::int as s from answer where id = $1",
          [answer],
          true,
        )
      )[0]?.s;
    expect(await level()).toBe(2);
    await asOwner(
      "insert into answer_fact (brain_id, answer_id, claim_id, use) values ($1, $2, $3, 'seen')",
      [brain, answer, high],
      true,
    );
    expect(await level()).toBe(3);
  });
});
