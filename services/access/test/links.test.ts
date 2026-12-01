import { describe, expect, it } from "vitest";
import type { ReplacePassage, ScanRecord } from "../src/data/links-scan.js";
import { allowedLinks } from "../src/links/answer-side.js";
import { findLinks } from "../src/links/find.js";
import { judgeOwner, pairAllowed } from "../src/links/owner.js";
import {
  chainSentence,
  linkSentence,
  newestOf,
  type PaperLink,
  pickExtras,
} from "../src/links/sentence.js";
import { decidePair, familyKey, replaceHits, versionMark } from "../src/links/signals.js";
import {
  capPairs,
  pairShaKey,
  parseReply,
  replyHolds,
  STEP_B_DEFAULT,
} from "../src/links/step-b.js";
import { brainKeys } from "../src/load/owner.js";

const OWN = brainKeys("Örnek Foo A.Ş.", [{ name: "Örnek Foo A.Ş.", aliases: ["Foo Yazılım"] }]);
const rec = (id: string, over: Partial<ScanRecord> = {}): ScanRecord => ({
  id,
  title: "Örnek Fiyat Listesi Yönergesi",
  docKind: "report",
  docDate: null,
  dateBasis: null,
  meta: {},
  sha256: id,
  level: 1,
  areas: ["O"],
  firstPassageId: `p-${id}`,
  firstBody: "Örnek Fiyat Listesi Yönergesi. Bu yönerge fiyat ve indirim kurallarını gösterir.",
  ...over,
});

describe("family key and marks", () => {
  it("drops dates, numbers and version words", () => {
    expect(familyKey("Örnek Fiyat Listesi v2.1 (12.03.2025)")).toBe(
      familyKey("Örnek Fiyat Listesi 2024 Rev. 3"),
    );
    expect(familyKey("Fatura 12")).toBeNull();
  });
  it("reads a version mark", () => {
    expect(versionMark("Fiyat Listesi Sürüm 2.1 yürürlüktedir")?.numbers).toEqual([2, 1]);
    expect(versionMark("hiçbir şey")).toBeNull();
  });
});

describe("replace phrases", () => {
  it("counts phrases, not single words", () => {
    expect(
      replaceHits(
        "Bu değişik fiyatlar sunulur ve bu kâğıtta birçok değişik seçenek vardır.",
        null,
        null,
      ),
    ).toEqual([]);
    const h = replaceHits(
      "Önceki liste 01.01.2024 tarihli olup (Değişik: 12.03.2025 tarihli karar ile) yeni fiyatlar uygulanır.",
      null,
      null,
    );
    expect(h).toHaveLength(1);
  });
  it("cancelled counts only with a named paper", () => {
    expect(
      replaceHits("Eski liste iptal edilmiştir ve artık kullanılmaz.", "Örnek Fiyat Listesi", null),
    ).toEqual([]);
    const h = replaceHits(
      "Örnek Fiyat Listesi iptal edilmiştir ve artık kullanılmaz.",
      "Örnek Fiyat Listesi",
      null,
    );
    expect(h).toHaveLength(1);
    expect(h[0]?.namesOther).toBe(true);
  });
});

describe("owner rule", () => {
  const names = OWN;
  const own = judgeOwner({ owner: { names: ["ÖRNEK FOO Anonim Şirketi"], bodies: [] } }, names);
  const other = judgeOwner({ owner: { names: ["Örnek Bar Ltd. Şti."], bodies: [] } }, names);
  const other2 = judgeOwner({ owner: { names: ["Örnek Baz Ltd. Şti."], bodies: [] } }, names);
  const unk = judgeOwner({}, names);
  it("is three ways", () => {
    expect([own.owner, other.owner, unk.owner]).toEqual(["own", "other", "unknown"]);
  });
  it("allows the right pairs only", () => {
    expect(pairAllowed(own, own, false)).toBe(true);
    expect(pairAllowed(own, unk, false)).toBe(true);
    expect(pairAllowed(unk, unk, false)).toBe(false);
    expect(pairAllowed(unk, unk, true)).toBe(true);
    expect(pairAllowed(other, other, false)).toBe(true);
    expect(pairAllowed(other, other2, true)).toBe(false);
    expect(pairAllowed(other, own, true)).toBe(false);
    expect(pairAllowed(other, unk, true)).toBe(false);
  });
});

describe("finding links", () => {
  const replaceIn = (recordId: string, body: string): ReplacePassage => ({
    id: `r-${recordId}`,
    recordId,
    body,
  });
  it("links by version mark for two own papers", () => {
    const a = rec("a", {
      firstBody: "Örnek Fiyat Listesi Yönergesi Sürüm 1.0. Fiyat ve indirim kurallarını gösterir.",
    });
    const b = rec("b", {
      firstBody: "Örnek Fiyat Listesi Yönergesi Sürüm 2.0. Fiyat ve indirim kurallarını gösterir.",
    });
    const r = findLinks({ records: [a, b], replacePassages: [], own: OWN });
    expect(r.planned).toHaveLength(1);
    expect(r.planned[0]).toMatchObject({ oldRecordId: "a", newRecordId: "b", by: "version" });
  });
  it("does not link a look-alike of another company", () => {
    const a = rec("a", {
      meta: { owner: { names: ["Örnek Foo A.Ş."], bodies: [] } },
      firstBody: "Örnek Fiyat Listesi Yönergesi Sürüm 1.0. Fiyat ve indirim kurallarını gösterir.",
    });
    const b = rec("b", {
      meta: { owner: { names: ["Örnek Bar Ltd. Şti."], bodies: [] } },
      firstBody: "Örnek Fiyat Listesi Yönergesi Sürüm 2.0. Fiyat ve indirim kurallarını gösterir.",
    });
    const r = findLinks({ records: [a, b], replacePassages: [], own: OWN });
    expect(r.planned).toHaveLength(0);
    expect(r.gaps).toHaveLength(1);
  });
  it("a newer date alone is no link; it goes to Step B", () => {
    const a = rec("a", { docDate: "2024-01-01", dateBasis: "stated" });
    const b = rec("b", { docDate: "2025-01-01", dateBasis: "stated" });
    const r = findLinks({ records: [a, b], replacePassages: [], own: OWN });
    expect(r.planned).toHaveLength(0);
    expect(r.needsModel).toHaveLength(1);
  });
  it("a date plus replace words links", () => {
    const a = rec("a", { docDate: "2024-01-01", dateBasis: "stated" });
    const b = rec("b", { docDate: "2025-01-01", dateBasis: "stated" });
    const body =
      "Giriş. Bu liste, önceki Örnek Fiyat Listesi Yönergesi yerine geçer ve eskisi yürürlükten kaldırılmıştır. Son.";
    const r = findLinks({
      records: [a, b],
      replacePassages: [replaceIn("b", body)],
      own: OWN,
    });
    expect(r.planned).toHaveLength(1);
    expect(r.planned[0]?.date).toBe("2025-01-01");
    expect(body.includes(r.planned[0]?.quote ?? "?")).toBe(true);
  });
  it("monthly series do not chain", () => {
    const months = ["01", "02", "03", "04", "05", "06", "07"].map((m) =>
      rec(`m${m}`, { docKind: "invoice", docDate: `2025-${m}-01`, dateBasis: "stated" }),
    );
    expect(findLinks({ records: months, replacePassages: [], own: OWN }).planned).toHaveLength(0);
    // Not periodic by kind, but a big family: only replace words naming the other paper.
    const reports = months.map((m, i) => ({
      ...m,
      docKind: "report",
      firstBody: `${m.firstBody} Sürüm ${i + 1}.0`,
    }));
    expect(findLinks({ records: reports, replacePassages: [], own: OWN }).planned).toHaveLength(0);
  });
  it("same file twice (same SHA) is not a pair", () => {
    const a = rec("a", { sha256: "x", firstBody: "Sürüm 1.0 fiyat kuralları ve indirim şartları" });
    const b = rec("b", { sha256: "x", firstBody: "Sürüm 2.0 fiyat kuralları ve indirim şartları" });
    expect(findLinks({ records: [a, b], replacePassages: [], own: OWN }).pairs).toBe(0);
  });
  it("decidePair: different words are no pair", () => {
    const info = (id: string) => ({
      recordId: id,
      title: "t",
      docKind: null,
      statedDate: null,
      version: null,
    });
    expect(
      decidePair({ a: info("a"), b: info("b"), words: 0.05, hitsA: [], hitsB: [], familySize: 2 }),
    ).toMatchObject({ link: false });
  });
});

describe("the sentence", () => {
  const l = (o: string, n: string, over: Partial<PaperLink> = {}): PaperLink => ({
    oldRecordId: o,
    newRecordId: n,
    oldTitle: 'Eski "liste"',
    newTitle: "Yeni liste",
    date: "2025-03-12",
    proofPassageId: `p-${n}`,
    checked: false,
    ...over,
  });
  it("tells who is newer and since when, quotes titles, marks unchecked", () => {
    const s = linkSentence(l("a", "b"), "old");
    expect(s).toContain("replaced on 2025-03-12");
    expect(s).toContain("not checked");
    expect(s).toContain("use the newer paper");
    expect(s).not.toContain('""');
  });
  it("follows a chain to the newest, stops on a loop, refuses two newer", () => {
    const m = (...ls: PaperLink[]) => {
      const map = new Map<string, PaperLink[]>();
      for (const x of ls) map.set(x.oldRecordId, [...(map.get(x.oldRecordId) ?? []), x]);
      return map;
    };
    expect(newestOf("a", m(l("a", "b"), l("b", "c")))?.link.newRecordId).toBe("c");
    expect(newestOf("a", m(l("a", "b"), l("b", "a")))).toBeNull();
    expect(newestOf("a", m(l("a", "b"), l("a", "c")))).toBeNull();
    const long = ["a", "b", "c", "d", "e", "f", "g", "h"]
      .slice(0, 7)
      .flatMap((x, i, arr) => (i < arr.length - 1 ? [l(x, arr[i + 1] as string)] : []));
    expect(newestOf("a", m(...long))?.steps).toBe(5);
  });
  it("picks at most 2 extras, proof first, none already sent", () => {
    const got = pickExtras(
      [
        { rank: 0, proof: "p1", best: "p2" },
        { rank: 1, proof: "p3", best: "p4" },
      ],
      new Set(["p1"]),
    );
    expect(got).toEqual(["p2", "p3"]);
  });
  it("forgets a link the owner rule no longer allows", () => {
    const mine = l("a", "b", {
      oldMeta: { owner: { names: ["Örnek Foo A.Ş."], bodies: [] } },
      newMeta: { owner: { names: ["Örnek Foo A.Ş."], bodies: [] } },
      ownKeys: [...OWN],
    });
    const gone = l("a", "b", {
      oldMeta: { owner: { names: ["Örnek Foo A.Ş."], bodies: [] } },
      newMeta: { owner: { names: ["Örnek Bar Ltd."], bodies: [] } },
      ownKeys: [...OWN],
    });
    expect(allowedLinks([mine, gone])).toEqual([mine]);
  });
});

describe("Step B", () => {
  it("is off by default", () => expect(STEP_B_DEFAULT.on).toBe(false));
  it("takes only the fixed form", () => {
    expect(parseReply("replaces: yes\ndate: 2025-03-12\nquote: Eski liste yerine geçer")).toEqual({
      replaces: "yes",
      date: "2025-03-12",
      quote: "Eski liste yerine geçer",
    });
    expect(parseReply("Sure! yes it replaces")).toBeNull();
  });
  it("a yes needs a quote found in the newer paper that names the old one or its date", () => {
    const body = "Bu Örnek Fiyat Listesi yerine geçer. Tüm önceki sürümleri geçersiz kılar.";
    const key = familyKey("Örnek Fiyat Listesi");
    expect(
      replyHolds(
        { replaces: "yes", date: null, quote: "Bu Örnek Fiyat Listesi yerine geçer." },
        body,
        key,
        null,
      ),
    ).toBe(true);
    expect(
      replyHolds(
        { replaces: "yes", date: null, quote: "Tüm önceki sürümleri geçersiz kılar." },
        body,
        key,
        null,
      ),
    ).toBe(false);
    expect(replyHolds({ replaces: "yes", date: null, quote: "uydurma söz" }, body, key, null)).toBe(
      false,
    );
    expect(
      replyHolds(
        { replaces: "no", date: null, quote: "Bu Örnek Fiyat Listesi yerine geçer." },
        body,
        key,
        null,
      ),
    ).toBe(false);
  });
  it("caps pairs per run and per family, and skips a refused pair", () => {
    const pairs = Array.from({ length: 10 }, (_, i) => ({
      family: i < 6 ? "f1" : "f2",
      shaKey: pairShaKey(`a${i}`, `b${i}`),
    }));
    const out = capPairs(pairs, new Set([pairShaKey("a6", "b6")]), {
      on: true,
      maxPairsPerRun: 5,
      maxPairsPerFamily: 3,
    });
    expect(out).toHaveLength(5);
    expect(out.filter((p) => p.family === "f1")).toHaveLength(3);
    expect(pairShaKey("x", "y")).toBe(pairShaKey("y", "x"));
  });
});

// Rules that must bite: each test below fails when its rule is taken out (the trials are in the PR report).
describe("rules that must bite", () => {
  const ver = (n: string) =>
    `Örnek Fiyat Listesi Yönergesi Sürüm ${n}. Fiyat ve indirim kurallarını gösterir.`;
  const find = (records: ScanRecord[], replacePassages: ReplacePassage[] = []) =>
    findLinks({ records, replacePassages, own: OWN });

  it("(a) two invoices of one family are no link, even with version marks", () => {
    const a = rec("a", { docKind: "invoice", firstBody: ver("1.0") });
    const b = rec("b", { docKind: "invoice", firstBody: ver("2.0") });
    expect(find([a, b]).planned).toHaveLength(0);
  });
  it("(b) six reports with version marks and no dates are no link (big family)", () => {
    const rs = [1, 2, 3, 4, 5, 6].map((i) => rec(`r${i}`, { firstBody: ver(`${i}.0`) }));
    expect(find(rs).planned).toHaveLength(0);
    // and five (not big) do link
    expect(find(rs.slice(0, 5)).planned.length).toBeGreaterThan(0);
  });
  it("(c) one family, version marks, different words: no link", () => {
    const a = rec("a", {
      firstBody:
        "Örnek Fiyat Listesi Yönergesi Sürüm 1.0. Kargo teslimat bölgeleri süreleri depo sevkiyat araç şoför rota harita lojistik paket zarf koli palet.",
    });
    const b = rec("b", {
      firstBody:
        "Örnek Fiyat Listesi Yönergesi Sürüm 2.0. Personel izin takvimi mesai saatleri bordro maaş eğitim sağlık sigorta kıdem terfi görev unvan.",
    });
    expect(find([a, b]).planned).toHaveLength(0);
  });
  it("(d) a proof quote that is not in the proof passage's body is no link", () => {
    const a = rec("a", { firstBody: ver("1.0") });
    const b = rec("b", { firstBody: ver("2.0") });
    expect(find([a, b]).planned).toHaveLength(1);
    // The passage that the proof points to (p-b) is read again and does not hold the quote: no link, a gap.
    const r = find(
      [a, b],
      [{ id: "p-b", recordId: "b", body: "Başka bir metin, hiçbir şey söylemez." }],
    );
    expect(r.planned).toHaveLength(0);
    expect(r.gaps).toHaveLength(1);
  });
  it("F3: the version link quotes the sentence of the mark, not an earlier number", () => {
    const body = (v: string) =>
      `Örnek Fiyat Listesi Yönergesi. KDV 20 dahildir. Fiyat ve indirim kurallarını gösterir. Sürüm ${v} yürürlüktedir ve geçerlidir.`;
    const r = find([rec("a", { firstBody: body("1.0") }), rec("b", { firstBody: body("2.0") })]);
    expect(r.planned).toHaveLength(1);
    expect(r.planned[0]?.quote).toContain("Sürüm 2.0");
    expect(r.planned[0]?.quote).not.toBe("KDV 20 dahildir.");
  });
  it("F5: 'yürürlükten kaldırılmıştır' about another regulation is no proof for a date link", () => {
    const a = rec("a", { docDate: "2024-01-01", dateBasis: "stated" });
    const b = rec("b", { docDate: "2025-01-01", dateBasis: "stated" });
    const other = "Başka bir yönetmelik yürürlükten kaldırılmıştır ve artık geçerli değildir.";
    const r = find([a, b], [{ id: "r-b", recordId: "b", body: other }]);
    expect(r.planned).toHaveLength(0);
    expect(r.needsModel).toHaveLength(1);
  });
  it("F1: O1's owner verdict: a letterhead 'Sayın ... A.Ş.' paper is own, an alias is own", () => {
    const own = brainKeys("Örnek Kavak Yazılım A.Ş.", [
      { name: "Örnek Kavak Yazılım A.Ş.", aliases: ["Kavak Bilişim"] },
    ]);
    const meta = (n: string) => ({
      owner: { names: [n], bodies: [], build: "owner-1", from: null },
    });
    expect(judgeOwner(meta("Sayın Örnek Kavak Yazılım A.Ş."), own).owner).toBe("own");
    expect(judgeOwner(meta("Kavak Bilişim A.Ş."), own).owner).toBe("own");
    expect(judgeOwner(meta("Örnek Çınar Ltd. Şti."), own).owner).toBe("other");
    expect(judgeOwner({}, own).owner).toBe("unknown");
  });
  it("chain of three: the sentence names the FIRST paper, goes through the middle one, uses the last date", () => {
    const l = (o: string, n: string, ot: string, nt: string, d: string): PaperLink => ({
      oldRecordId: o,
      newRecordId: n,
      oldTitle: ot,
      newTitle: nt,
      date: d,
      proofPassageId: `p-${n}`,
      checked: true,
    });
    const m = new Map<string, PaperLink[]>();
    for (const x of [
      l("a", "b", "Liste A", "Liste B", "2024-01-01"),
      l("b", "c", "Liste B", "Liste C", "2025-01-01"),
    ])
      m.set(x.oldRecordId, [x]);
    const n = newestOf("a", m);
    expect(n?.first.oldTitle).toBe("Liste A");
    expect(n?.via).toEqual(["Liste B"]);
    const text = chainSentence(n as NonNullable<typeof n>);
    expect(text).toContain('paper "Liste A"');
    expect(text).toContain('through "Liste B"');
    expect(text).toContain("2025-01-01");
    expect(text).toContain('by "Liste C"');
  });
});

describe("the Answerer's link notes (links/answer-side.ts)", () => {
  it("tells the chain sentence for a sent paper, and adds the proof passage as an extra", async () => {
    const { linkNotes } = await import("../src/links/answer-side.js");
    const mk = (o: string, n: string, ot: string, nt: string, d: string): PaperLink => ({
      oldRecordId: o,
      newRecordId: n,
      oldTitle: ot,
      newTitle: nt,
      date: d,
      proofPassageId: `proof-${n}`,
      checked: true,
      ownKeys: [],
    });
    const links = [
      mk("a", "b", "Liste A", "Liste B", "2024-01-01"),
      mk("b", "c", "Liste B", "Liste C", "2025-01-01"),
    ];
    const tools = {
      brain: {
        answers: {
          linksSeenBy: async () => links,
          extraPassages: async () => [
            {
              id: "proof-c",
              recordId: "c",
              title: "Liste C",
              docDate: null,
              body: "Liste C geçerlidir ve öncekilerin yerine geçer.",
              anchors: [],
            },
          ],
        },
      },
    } as unknown as Parameters<typeof linkNotes>[0];
    const ordered = [
      {
        id: "pa",
        recordId: "a",
        recordTitle: "Liste A",
        recordDate: null,
        body: "Liste A metni burada.",
        anchors: [],
        score: 1,
      },
    ];
    const sent = [
      { index: 0, id: "pa", title: "Liste A", body: "x", blocks: ["x"], anchors: [], retired: [] },
    ];
    const add = await linkNotes(
      tools,
      { level: 2, sections: ["D"] },
      "güncel liste hangisi",
      ordered,
      sent,
    );
    expect(add.notes).toHaveLength(1);
    expect(add.notes[0]).toContain('paper "Liste A"');
    expect(add.notes[0]).toContain('through "Liste B"');
    expect(add.notes[0]).toContain('by "Liste C"');
    expect(add.extras.map((p) => p.id)).toEqual(["proof-c"]);
    expect(add.extras[0]?.index).toBe(1);
  });
  it("says nothing when no sent paper has a link", async () => {
    const { linkNotes } = await import("../src/links/answer-side.js");
    const tools = {
      brain: { answers: { linksSeenBy: async () => [], extraPassages: async () => [] } },
    } as unknown as Parameters<typeof linkNotes>[0];
    const add = await linkNotes(
      tools,
      { level: 2, sections: ["D"] },
      "q",
      [
        {
          id: "p",
          recordId: "r",
          recordTitle: "t",
          recordDate: null,
          body: "b",
          anchors: [],
          score: 1,
        },
      ],
      [],
    );
    expect(add).toEqual({ notes: [], extras: [] });
  });
});

describe("the Answerer calls the link notes", () => {
  it("answerer.ts calls linkNotes before the line titles and puts the notes in the question message", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/work/answerer.ts", import.meta.url), "utf8");
    const call = src.indexOf("linkNotes(tools, view, question, ordered, sent)");
    expect(call).toBeGreaterThan(0);
    expect(call).toBeLessThan(src.indexOf("lineOfPassages("));
    expect(src).toContain("linkAdd.notes.map");
    expect(src).toContain("sent.push(...linkAdd.extras)");
  });
  it("answer-side.ts tells the chain sentence", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/links/answer-side.ts", import.meta.url), "utf8");
    expect(src).toContain("chainSentence(newest)");
  });
});
