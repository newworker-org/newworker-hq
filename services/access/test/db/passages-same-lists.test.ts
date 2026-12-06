// P2 gate: the passage search made faster must give the SAME lists as before, id for id and score for score.
// The old statements (the visibility rule for each passage; one word statement for each word set, with whole
// columns for every passage in view) are kept below as the reference. Made-up "Örnek" text only.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { PASSAGE_FETCH_CAP, passageLists, TABLE_WORDS_MAX } from "../../src/data/passages.js";
import { inBrain, work } from "../../src/data/tx.js";
import { wordQueries } from "../../src/data/word-query.js";
import { nodePool } from "../../src/platform/node.js";
import { fold, LATIN_FROM, LATIN_TO, latinSql, unmark } from "../../src/work/fold.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

// ---- the reference: the statements as they were on main (2ec4a34) ----
const OLD_SEEN = `p.brain_id = $1 and p.sensitivity <= $2
     and p.record_id not in (select r.id from record r where r.brain_id = $1 and r.removed_at is not null)
     and exists (select 1 from claim c where c.brain_id = $1 and c.record_id = p.record_id)
     and not exists (select 1 from claim c where c.brain_id = $1 and c.record_id = p.record_id
                        and not coalesce(c.sensitivity <= $2 and c.section_code = any($3::text[]), false))
     and not exists (select 1 from claim c join thing t on t.brain_id = c.brain_id and t.id in (c.about_id, c.to_id)
                      where c.brain_id = $1 and c.record_id = p.record_id
                        and not coalesce(t.sensitivity <= $2 and t.section_code = any($3::text[]), false))`;
const OLD_COLUMNS = `p.id, p.record_id, p.body, p.words, p.words_plain, r.title, r.doc_date,
         (select array_agg(c.id::text order by c.id) from claim c
           where c.brain_id = $1 and c.record_id = p.record_id) as anchors
    from passage p join record r on r.brain_id = p.brain_id and r.id = p.record_id`;
const ASKER = "$2::int is not null and $3::text[] is not null";

type Row = {
  id: string;
  record_id: string;
  title: string;
  doc_date: string | null;
  body: string;
  anchors: string[];
  score: number;
};

async function oldWordList(
  tx: { query<R>(sql: string, v?: unknown[]): Promise<R[]> },
  brain: string,
  level: number,
  sections: string[],
  ids: string[],
  terms: string[],
  cut: number | null,
) {
  const words = [...new Set(terms.flatMap((w) => unmark(fold(w)).split(/\s+/)))].filter(
    (w) => w.length > 0,
  );
  if (words.length === 0) return [];
  const q = wordQueries("w.word", latinSql("w.word", 6, 7), cut === null ? null : 9);
  return tx.query<Row>(
    `with q as materialized (
         select w.i, ${q.ex} as ex, ${q.pl} as pl
           from unnest($4::text[]) with ordinality as w(word, i)),
       v as materialized (select ${OLD_COLUMNS} where p.brain_id = $1 and p.id = any($8::uuid[]) and ${ASKER}),
       n as (select count(*)::float8 as n from v),
       m as materialized (
         select * from (
           select v.id, v.doc_date, h.ex_hits, h.pl_hits
             from v
             cross join lateral (
               select coalesce(array_agg(q.i) filter (where v.words @@ q.ex), '{}'::bigint[]) as ex_hits,
                      coalesce(array_agg(q.i) filter (where v.words_plain @@ q.pl), '{}'::bigint[]) as pl_hits
                 from q) h) x
          where cardinality(ex_hits) > 0 or cardinality(pl_hits) > 0),
       df as (
         select u.i, count(*)::float8 as df
           from m cross join lateral (select distinct x as i from unnest(m.ex_hits || m.pl_hits) x) u
          group by u.i),
       wt as (select df.i, ln(1 + n.n / df.df) as w from df cross join n),
       top as (
         select m.id, m.doc_date,
                round(coalesce((select sum(wt.w * case when wt.i = any(m.ex_hits) then 1.0 else 0.5 end)
                                  from wt where wt.i = any(m.ex_hits || m.pl_hits)), 0)::numeric, 6)::float8 as score
           from m
          order by score desc, m.doc_date desc nulls last, m.id
          limit $5)
       select v.id::text, v.record_id::text, v.title, v.doc_date::text, v.body, v.anchors, top.score
         from top join v on v.id = top.id
        order by top.score desc, top.doc_date desc nulls last, top.id`,
    [
      brain,
      level,
      sections,
      words,
      PASSAGE_FETCH_CAP,
      LATIN_FROM,
      LATIN_TO,
      ids,
      ...(cut === null ? [] : [cut]),
    ],
  );
}

// Each test also runs the old statements, and several take 2 to 4 seconds when the full check shares the
// machine: past vitest's 5 s default. So the tests here have a limit of their own.
describe("passage search: same lists as the old statements", { timeout: 30_000 }, () => {
  let data: Data;
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  const sectionsAll = ["B", "I", "P"];
  let seq = 0;
  const thingRecords: Record<string, string> = {};

  async function insert<R extends Record<string, unknown>>(sql: string, values: unknown[]) {
    return (await asOwner<R>(sql, values, true))[0] as R;
  }
  async function thing(name: string, section: string, level: number) {
    return (
      await insert<{ id: string }>(
        "insert into thing (brain_id, kind, name, section_code, sensitivity_stated) values ($1,'company',$2,$3,$4) returning id::text",
        [brain, name, section, level],
      )
    ).id;
  }

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    data = createData(pool);
    brain = (
      await insert<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
        [unique("ornek-same")],
      )
    ).id;
    const hidden = await thing("Örnek Gizli Ltd.", "P", 1);
    const shown = await thing("Örnek Açık Ltd.", "B", 1);
    const vocab = [
      "teklif",
      "sözleşme",
      "teslim",
      "bedel",
      "ödeme",
      "Ornek",
      "toplantı",
      "proje",
      "garanti",
      "kira",
    ];
    // 60 records of 1 to 3 passages, 1 to 5 facts each, mixed levels, areas, states, trust and things.
    for (let r = 0; r < 60; r++) {
      const level = 1 + (r % 3);
      const rec = await insert<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity, doc_date)
         values ($1,'note','typed',$2,'parsed',$3, $4) returning id::text`,
        [
          brain,
          `Örnek belge ${seq++}`,
          level,
          r % 4 === 0 ? null : `2020-0${1 + (r % 9)}-1${r % 9}`,
        ],
      );
      const passages: string[] = [];
      for (let k = 0; k < 1 + (r % 3); k++) {
        const text = `Örnek ${vocab[r % 10]} ${vocab[(r * 3 + k) % 10]} notu ${r} ${k} ${vocab[(r + k * 7) % 10]} hakkında; ödeme günü yazılı.`;
        passages.push(
          (
            await insert<{ id: string }>(
              `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
               values ($1,$2,1,0,$3,$4,$5) returning id::text`,
              [rec.id, brain, text.length, text, 1 + ((r + k) % 2)],
            )
          ).id,
        );
      }
      if (r % 17 === 16) continue; // a record with no fact: hidden
      for (let f = 0; f < 1 + (r % 5); f++) {
        const about = r % 11 === 3 && f === 0 ? hidden : r % 5 === 2 && f === 0 ? shown : null;
        await insert(
          `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id,
                              worker, worker_version, quote, trust, state, sensitivity_stated,
                              check_verdict, checked_by_worker, checked_by_version, checked_at, about_id)
           values ($1,'fact',$2,'Örnek','Örnek bilgi.','worker',$3,$4,'ornek-reader',1,'Örnek bilgi.',$5,$6,$7,
                   case when $5='checked' then 'holds' end, case when $5='checked' then 'ornek-checker' end,
                   case when $5='checked' then 1 end, case when $5='checked' then now() end, $8::uuid)`,
          [
            brain,
            sectionsAll[(r + f) % (r % 7 === 0 ? 3 : 2)],
            rec.id,
            passages[f % passages.length],
            f % 4 === 3 ? "draft" : "checked",
            f % 5 === 4 ? "rejected" : "live",
            f % 3 === 2 ? 1 + (r % 4) : null,
            about,
          ],
        );
      }
    }
    // Records whose only hidden part is a thing a fact is about (the fact itself is in view for a level-3 asker of area B).
    const secretLevel = await thing("Örnek Üst Düzey Ltd.", "B", 4);
    for (const [name, about] of [
      ["alan", hidden],
      ["seviye", secretLevel],
      ["açık", shown],
    ] as const) {
      const rec = await insert<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity)
         values ($1,'note','typed',$2,'parsed',1) returning id::text`,
        [brain, `Örnek belge ${name}`],
      );
      const text = `Örnek teklif sözleşme ödeme ${name} notu.`;
      const p = await insert<{ id: string }>(
        `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
         values ($1,$2,1,0,$3,$4,1) returning id::text`,
        [rec.id, brain, text.length, text],
      );
      await insert(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id,
                            worker, worker_version, quote, trust, state, check_verdict, checked_by_worker,
                            checked_by_version, checked_at, about_id)
         values ($1,'fact','B','Örnek','Örnek bilgi.','worker',$2,$3,'ornek-reader',1,'Örnek bilgi.',
                 'checked','live','holds','ornek-checker',1,now(),$4::uuid)`,
        [brain, rec.id, p.id, about],
      );
      thingRecords[name] = p.id;
    }
    // A relation fact about a thing in view that points to a thing out of view (area P): only `to_id` hides the record.
    const link = await insert<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, state, sensitivity)
       values ($1,'note','typed','Örnek belge ilişki','parsed',1) returning id::text`,
      [brain],
    );
    const linkText = "Örnek teklif sözleşme ödeme ilişki notu.";
    const linkPassage = await insert<{ id: string }>(
      `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
       values ($1,$2,1,0,$3,$4,1) returning id::text`,
      [link.id, brain, linkText.length, linkText],
    );
    await insert(
      `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, record_id,
                          passage_id, worker, worker_version, quote, trust, state, check_verdict,
                          checked_by_worker, checked_by_version, checked_at)
       values ($1,'relation',$2,$3,'owns','B','Örnek','Örnek bilgi.','worker',$4,$5,'ornek-reader',1,'Örnek bilgi.',
               'checked','live','holds','ornek-checker',1,now())`,
      [brain, shown, hidden, link.id, linkPassage.id],
    );
    thingRecords["ilişki"] = linkPassage.id;
    // A replaced fact above the asker's level: the rule says any state, so it hides the record from a level-3 asker.
    const old = await insert<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, state, sensitivity)
       values ($1,'note','typed','Örnek belge eski','parsed',1) returning id::text`,
      [brain],
    );
    const oldText = "Örnek teklif sözleşme ödeme eski notu.";
    const oldPassage = await insert<{ id: string }>(
      `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
       values ($1,$2,1,0,$3,$4,1) returning id::text`,
      [old.id, brain, oldText.length, oldText],
    );
    for (const [state, level] of [
      ["live", null],
      ["superseded", 4],
    ] as const) {
      await insert(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id,
                            worker, worker_version, quote, trust, state, sensitivity_stated, check_verdict,
                            checked_by_worker, checked_by_version, checked_at)
         values ($1,'fact','B','Örnek','Örnek bilgi.','worker',$2,$3,'ornek-reader',1,'Örnek bilgi.',
                 'checked',$4,$5,'holds','ornek-checker',1,now())`,
        [brain, old.id, oldPassage.id, state, level],
      );
    }
    thingRecords["eski"] = oldPassage.id;
    // Text whose words the word table must split exactly as the match did (task M11): a word with a hyphen, a
    // name with an apostrophe, stop words, capitals, quote marks, a number with a dot, plain-letter spellings.
    const tricky = [
      "Örnek'in e-posta adresi ve teslim tarihi bir hafta sonra.",
      "Örnek ödeme planı: e-posta ile, “garanti” şartı.",
      "ORNEK ODEME PLANI ve IŞIK projesi; isik notu.",
      "Örnek'in kira bedeli 12.5 milyon; a.ş. notu, eposta yok.",
    ];
    for (const [t, text] of tricky.entries()) {
      const rec = await insert<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity, doc_date)
         values ($1,'note','typed',$2,'parsed',1,$3) returning id::text`,
        [brain, `Örnek belge zor ${t}`, t % 2 === 0 ? "2021-03-04" : null],
      );
      const p = await insert<{ id: string }>(
        `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
         values ($1,$2,1,0,$3,$4,1) returning id::text`,
        [rec.id, brain, text.length, text],
      );
      await insert(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id,
                            worker, worker_version, quote, trust, state, check_verdict, checked_by_worker,
                            checked_by_version, checked_at)
         values ($1,'fact','B','Örnek','Örnek bilgi.','worker',$2,$3,'ornek-reader',1,'Örnek bilgi.',
                 'checked','live','holds','ornek-checker',1,now())`,
        [brain, rec.id, p.id],
      );
    }
    // 150 short records whose texts repeat, so a list passes PASSAGE_FETCH_CAP and many passages tie at its edge:
    // the record's date (some none, many equal) and the id decide there.
    await insert(
      `with r as (
         insert into record (brain_id, kind, origin, title, state, sensitivity, doc_date)
         select $1, 'note', 'typed', 'Örnek toplu ' || g, 'parsed', 1,
                case when g % 5 = 0 then null else date '2020-01-01' + (g % 7) end
           from generate_series(1, 150) g
         returning id, split_part(title, ' ', 3)::int as g),
       p as (
         insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
         select r.id, $1, 1, 0, 30,
                case r.g % 3 when 0 then 'Örnek teklif ödeme toplu notu.' when 1 then 'Örnek teklif toplu notu.'
                                 else 'Örnek sözleşme kira toplu notu.' end, 1
           from r
         returning record_id)
       insert into claim (brain_id, kind, section_code, short, body, origin, record_id)
       select $1, 'fact', 'B', 'Örnek', 'Örnek bilgi.', 'hand', p.record_id from p`,
      [brain],
    );
  }, 120_000);
  afterAll(() => pool?.end());

  const askers = [
    { level: 1, sections: ["B"] },
    { level: 2, sections: ["B", "I"] },
    { level: 3, sections: ["B", "P"] },
    { level: 4, sections: sectionsAll },
    { level: 4, sections: [] },
    { level: 2, sections: ["I"] },
    { level: 3, sections: ["B"] },
  ];
  const sets = [
    ["teklif", "sözleşme", "ödeme"],
    ["ornek", "toplanti", "kira"],
    ["TEKLİF", "“garanti”", "ödeme", "teklif"],
    ["bulunmayankelime"],
    ["proje", "teslim", "bedel", "garanti", "kira"],
  ];

  it("the passages in view are the same ones for every kind of asker", async () => {
    for (const a of askers) {
      const got = (await data.passageLists(brain, a, { words: [] })).visible;
      const want = await work(pool, (tx) =>
        inBrain(tx, brain, async () =>
          (
            await tx.query<{ id: string }>(`select p.id::text from passage p where ${OLD_SEEN}`, [
              brain,
              a.level,
              a.sections,
            ])
          ).map((r) => r.id),
        ),
      );
      expect([...got].sort()).toEqual([...want].sort());
    }
  });

  it("the counts are the same too (the rule for the count is the new one)", async () => {
    for (const a of askers) {
      const c = await data.countPassages(brain, a);
      const old = await work(pool, (tx) =>
        inBrain(
          tx,
          brain,
          async () =>
            (
              await tx.query<{ n: number }>(
                `select count(*)::int as n from passage p where ${OLD_SEEN}`,
                [brain, a.level, a.sections],
              )
            )[0]?.n,
        ),
      );
      expect(c.visible).toBe(old);
    }
  });

  it("every word list is the same: ids, order, scores, text, anchors; four lists in one call", async () => {
    let compared = 0;
    for (const a of askers) {
      const lists = await data.passageLists(brain, a, {
        words: sets[0] ?? [],
        alsoWords: sets.slice(1),
      });
      const got = [lists.words, ...lists.also];
      const want = await work(pool, (tx) =>
        inBrain(tx, brain, async () => {
          const ids = (
            await tx.query<{ id: string }>(`select p.id::text from passage p where ${OLD_SEEN}`, [
              brain,
              a.level,
              a.sections,
            ])
          ).map((r) => r.id);
          return Promise.all(
            sets.map((s) => oldWordList(tx, brain, a.level, a.sections, ids, s, null)),
          );
        }),
      );
      expect(got.length).toBe(want.length);
      got.forEach((list, i) => {
        expect(
          list.map((p) => ({
            id: p.id,
            recordId: p.recordId,
            title: p.recordTitle,
            date: p.recordDate,
            body: p.body,
            anchors: p.anchors,
            score: p.score,
          })),
        ).toEqual(
          (want[i] ?? []).map((r) => ({
            id: r.id,
            recordId: r.record_id,
            title: r.title,
            date: r.doc_date,
            body: r.body,
            anchors: r.anchors,
            score: r.score,
          })),
        );
        compared += list.length;
      });
    }
    // The comparison is not empty: the data has hits for the asker who sees most.
    expect(compared).toBeGreaterThan(50);
  });

  it("the cut-word list is the same", async () => {
    const a = { level: 4, sections: sectionsAll };
    const lists = await data.passageLists(brain, a, {
      words: ["sözleşmeler", "teklifler"],
      cutTo: 5,
    });
    const want = await work(pool, (tx) =>
      inBrain(tx, brain, async () => {
        const ids = (
          await tx.query<{ id: string }>(`select p.id::text from passage p where ${OLD_SEEN}`, [
            brain,
            a.level,
            a.sections,
          ])
        ).map((r) => r.id);
        return oldWordList(tx, brain, a.level, a.sections, ids, ["sözleşmeler", "teklifler"], 5);
      }),
    );
    expect(lists.cut.map((p) => [p.id, p.score])).toEqual(want.map((r) => [r.id, r.score]));
    expect(lists.cut.length).toBeGreaterThan(0);
  });

  it("a record whose only hidden part is a thing it is about is hidden; one about a visible thing is not", async () => {
    const seen = (await data.passageLists(brain, { level: 3, sections: ["B"] }, { words: [] }))
      .visible;
    expect(seen).not.toContain(thingRecords["alan"]); // the thing is in area P
    expect(seen).not.toContain(thingRecords["seviye"]); // the thing is at level 4
    expect(seen).toContain(thingRecords["açık"]);
    const top = (await data.passageLists(brain, { level: 4, sections: ["B", "P"] }, { words: [] }))
      .visible;
    expect(top).toContain(thingRecords["alan"]);
    expect(top).toContain(thingRecords["seviye"]);
    // Only the fact's `to_id` is out of view (area P): the record is hidden from this asker too.
    expect(seen).not.toContain(thingRecords["ilişki"]);
    expect(top).toContain(thingRecords["ilişki"]);
    // Only a replaced fact at level 4 is out of view: the rule counts every state.
    expect(seen).not.toContain(thingRecords["eski"]);
    expect(top).toContain(thingRecords["eski"]);
  });

  /** Every list of one call against the old statement, set by set, for each asker. Returns the passages compared. */
  async function sameAsOld(wordSets: string[][]): Promise<number> {
    let compared = 0;
    for (const a of askers) {
      const lists = await data.passageLists(brain, a, {
        words: wordSets[0] ?? [],
        alsoWords: wordSets.slice(1),
      });
      const want = await work(pool, (tx) =>
        inBrain(tx, brain, async () => {
          const ids = (
            await tx.query<{ id: string }>(`select p.id::text from passage p where ${OLD_SEEN}`, [
              brain,
              a.level,
              a.sections,
            ])
          ).map((r) => r.id);
          const out = [];
          for (const set of wordSets) {
            out.push(await oldWordList(tx, brain, a.level, a.sections, ids, set, null));
          }
          return out;
        }),
      );
      [lists.words, ...lists.also].forEach((list, i) => {
        expect(list.map((p) => [p.id, p.score, p.recordDate, p.anchors])).toEqual(
          (want[i] ?? []).map((r) => [r.id, r.score, r.doc_date, r.anchors]),
        );
        compared += list.length;
      });
    }
    return compared;
  }

  it("the word table splits words as the match did: hyphens, apostrophes, stop words, marks, plain letters", async () => {
    const compared = await sameAsOld([
      ["e-posta", "Örnek'in", "ve", "bir"],
      ["odeme", "ışık", "isik", "12.5", "eposta"],
      ["“garanti”", "a.ş.", "teslim", "e-posta", "ORNEK"],
      ["ve", "bir", "da"],
      ["ödeme", "ÖDEME", "Ödeme planı"],
    ]);
    expect(compared).toBeGreaterThan(20);
  });

  it("lists cut at PASSAGE_FETCH_CAP inside a group of equal scores are the same", async () => {
    const full: number[] = [];
    for (const a of askers) {
      const lists = await data.passageLists(brain, a, {
        words: ["teklif"],
        alsoWords: [["teklif", "ödeme"], ["toplu"], ["kira", "teklif"]],
      });
      full.push(...[lists.words, ...lists.also].map((l) => l.length));
    }
    expect(full).toContain(PASSAGE_FETCH_CAP);
    const compared = await sameAsOld([
      ["teklif"],
      ["teklif", "ödeme"],
      ["toplu"],
      ["kira", "teklif"],
    ]);
    expect(compared).toBeGreaterThan(PASSAGE_FETCH_CAP * 3);
  });

  it("a word in several sets, and sets that share all their words, give the same lists", async () => {
    const compared = await sameAsOld([
      ["teklif", "sözleşme", "ödeme", "proje"],
      ["sözleşme", "ödeme", "proje", "teklif"],
      ["teklif", "sözleşme"],
      ["ödeme", "kira", "teklif"],
    ]);
    expect(compared).toBeGreaterThan(50);
  });

  it(`with more than ${TABLE_WORDS_MAX} distinct words the match is used, with the same lists`, async () => {
    const many = Array.from({ length: TABLE_WORDS_MAX + 6 }, (_, i) => `örnekkelime${i}`);
    const statements: string[] = [];
    const spy = (tx: { query<R>(sql: string, v?: unknown[]): Promise<R[]> }) => ({
      query: <R>(sql: string, v?: unknown[]) => {
        statements.push(sql);
        return tx.query<R>(sql, v);
      },
    });
    const a = { level: 4, sections: sectionsAll };
    await work(pool, (tx) =>
      passageLists(spy(tx), brain, a, { words: ["teklif"], alsoWords: [["ödeme"]] }),
    );
    await work(pool, (tx) =>
      passageLists(spy(tx), brain, a, { words: ["teklif"], alsoWords: [many] }),
    );
    const words = statements.filter((q) => /words_plain @@|from passage_word/.test(q));
    expect(words.map((q) => q.includes("from passage_word"))).toEqual([true, false]);
    const compared = await sameAsOld([["teklif", "ödeme", ...many], ["sözleşme"]]);
    expect(compared).toBeGreaterThan(20);
  });
});
