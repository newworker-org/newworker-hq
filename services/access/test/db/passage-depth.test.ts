// D4: only the measure asks for a depth. The Answerer's passage search is as it was: 100 of each list.
// With a depth, a Brain's lists go that deep, by the exact pass and by the index (never short because of the index).
// Made-up "Örnek" data.
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuse } from "../../src/data/fuse.js";
import {
  findPassages,
  INDEX_EF_SEARCH,
  meaningIndexName,
  passageLists,
} from "../../src/data/passages.js";
import { work } from "../../src/data/tx.js";
import { vectorText } from "../../src/model/meaning.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, OWNER_URL, unique } from "./support.js";

const DIM = 1024;
const point = (k: number) =>
  vectorText(
    Array.from({ length: DIM }, (_, i) =>
      i === 0 ? Math.cos(0.01 * k) : i === 1 ? Math.sin(0.01 * k) : 0,
    ),
  );
const FULL = { level: 4, sections: ["B"] };
const N = 160;

describe("passage search depth (D4)", () => {
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  let indexed = false;

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    brain = (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
        [unique("ornek-depth")],
      )
    )[0]?.id as string;
    for (let k = 0; k < N; k++) {
      const rec = (
        await asOwner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, state, sensitivity)
           values ($1, 'note', 'typed', $2, 'parsed', 1) returning id::text`,
          [brain, `Örnek belge ${k}`],
          true,
        )
      )[0]?.id as string;
      await asOwner(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, sensitivity_stated,
                            trust, check_verdict, checked_by_worker, checked_by_version, checked_at)
         values ($1, 'need', 'B', 'k', $2, 'hand', $3, 1, 'checked', 'holds', 'ornek-checker', 1, now())`,
        [brain, `Örnek gerçek ${k}.`, rec],
        true,
      );
      await asOwner(
        "insert into passage (record_id, brain_id, body, sensitivity, meaning) values ($1, $2, $3, 1, $4::vector)",
        [rec, brain, `Örnek paragraf ${k}.`, point(k)],
        true,
      );
    }
    const v = await asOwner<{ extversion: string }>(
      "select extversion from pg_extension where extname = 'vector'",
    );
    const [maj = 0, min = 0] = (v[0]?.extversion ?? "0.0").split(".").map(Number);
    indexed = maj > 0 || min >= 8;
    if (indexed) {
      const c = new pg.Client({ connectionString: OWNER_URL });
      await c.connect();
      try {
        // An HNSW index is approximate and its graph is built with chance in it: with the default links (m 16) a read
        // of 150 of 160 points once left two of the true 150 out (CI, 11 Dec: 148 the same as the exact pass). With
        // 64 links a point, the graph of 160 points links nearly every point to every other, so a read that goes as
        // deep as it is asked to finds them all. The test is about the depth (150 rows, the same ones as the exact
        // pass), not about how well the default graph recalls.
        await c.query(
          `create index ${c.escapeIdentifier(meaningIndexName(brain))} on passage
             using hnsw ((meaning::halfvec(1024)) halfvec_cosine_ops) with (m = 64, ef_construction = 200)
             where brain_id = ${c.escapeLiteral(brain)}`,
        );
      } finally {
        await c.end();
      }
    }
  }, 120_000);
  afterAll(() => pool?.end());

  const lists = (search: object, force = false) =>
    work(pool, async (tx) => {
      if (force) {
        await tx.query("set local enable_seqscan = off");
        await tx.query("set local enable_sort = off");
      }
      return passageLists(tx, brain, FULL, {
        words: ["paragraf"],
        meaning: point(0),
        ...search,
      });
    });

  it("without a depth the lists keep 100 each, as before, and the same as a depth of 100", async () => {
    const a = await lists({});
    const b = await lists({ depth: 100 });
    expect(a.meanings[0]).toHaveLength(100);
    expect(a.words).toHaveLength(100);
    expect(b.meanings).toEqual(a.meanings);
    expect(b.words.map((p) => p.id)).toEqual(a.words.map((p) => p.id));
  });

  it("the Answerer's search (no depth) is the mix of those 100-long lists, nothing deeper", async () => {
    const l = await lists({});
    const mix = { wordWeight: 1, k: 20 };
    const got = await work(pool, (tx) =>
      findPassages(tx, brain, FULL, { words: ["paragraf"], meaning: point(0), mix }),
    );
    const want = fuse(
      l.words.map((p) => p.id),
      l.meanings,
      mix,
    ).map((m) => m.id);
    expect(got.passages.map((p) => p.id)).toEqual(want);
    expect(got.passages.length).toBeLessThanOrEqual(200);
  });

  it("with a depth of 150 each list goes 150 deep, and its first 100 are the usual 100", async () => {
    const usual = await lists({});
    const deep = await lists({ depth: 150 });
    expect(deep.meanings[0]).toHaveLength(150);
    expect(deep.words).toHaveLength(150);
    expect(deep.meanings[0]?.slice(0, 100)).toEqual(usual.meanings[0]);
    expect(deep.words.slice(0, 100).map((p) => p.id)).toEqual(usual.words.map((p) => p.id));
  });

  it("by the index too, a depth of 150 gives 150 rows, and the same ones as the exact pass", async () => {
    if (!indexed) return console.warn("pgvector below 0.8: index test skipped");
    const exact = await lists({ depth: 150 });
    const viaIndex = await lists({ depth: 150, scan: { exactUnder: 0 } }, true);
    expect(viaIndex.meaningPath).toBe("index");
    expect(viaIndex.meanings[0]).toHaveLength(150);
    const e = new Set(exact.meanings[0]);
    expect(viaIndex.meanings[0]?.filter((id) => e.has(id))).toHaveLength(150);
  });

  it("on the index path the Answerer's search (no depth) reads the index at INDEX_EF_SEARCH, a depth of 500 at 1000 (never below the depth)", async () => {
    if (!indexed) return console.warn("pgvector below 0.8: index test skipped");
    const efOf = async (search: object) => {
      const seen: string[] = [];
      await work(pool, async (tx) => {
        await tx.query("set local enable_seqscan = off");
        await tx.query("set local enable_sort = off");
        const spy = {
          query: async <R>(sql: string, values?: unknown[]) => {
            if (sql.includes("hnsw.ef_search")) seen.push(String(values?.[0]));
            return tx.query<R>(sql, values);
          },
        };
        await findPassages(spy, brain, FULL, {
          words: [],
          meaning: point(0),
          scan: { exactUnder: 0 },
          ...search,
        });
      });
      return seen;
    };
    expect(await efOf({})).toEqual([String(INDEX_EF_SEARCH)]);
    expect(await efOf({ depth: 500 })).toEqual([String(INDEX_EF_SEARCH)]);
    expect(await efOf({ depth: 1500 })).toEqual(["1000"]); // pgvector takes 1000 at most
  });
});
