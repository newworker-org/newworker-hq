import { describe, expect, it } from "vitest";
import type { ReplacePassage, ScanRecord } from "../src/data/links-scan.js";
import { allowedLinks } from "../src/links/answer-side.js";
import { findLinks } from "../src/links/find.js";
import { judgeOwner, pairAllowed } from "../src/links/owner.js";
import { linkSentence, newestOf, type PaperLink, pickExtras } from "../src/links/sentence.js";
import { decidePair, familyKey, replaceHits, versionMark } from "../src/links/signals.js";
import {
  capPairs,
  pairShaKey,
  parseReply,
  replyHolds,
  STEP_B_DEFAULT,
} from "../src/links/step-b.js";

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
    expect(versionMark("Fiyat Listesi Sürüm 2.1 yürürlüktedir")).toEqual([2, 1]);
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
  const names = ["Örnek Foo A.Ş."];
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
    const r = findLinks({ records: [a, b], replacePassages: [], brainNames: ["Örnek Foo"] });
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
    const r = findLinks({ records: [a, b], replacePassages: [], brainNames: ["Örnek Foo A.Ş."] });
    expect(r.planned).toHaveLength(0);
    expect(r.gaps).toHaveLength(1);
  });
  it("a newer date alone is no link; it goes to Step B", () => {
    const a = rec("a", { docDate: "2024-01-01", dateBasis: "stated" });
    const b = rec("b", { docDate: "2025-01-01", dateBasis: "stated" });
    const r = findLinks({ records: [a, b], replacePassages: [], brainNames: [] });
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
      brainNames: [],
    });
    expect(r.planned).toHaveLength(1);
    expect(r.planned[0]?.date).toBe("2025-01-01");
    expect(body.includes(r.planned[0]?.quote ?? "?")).toBe(true);
  });
  it("monthly series do not chain", () => {
    const months = ["01", "02", "03", "04", "05", "06", "07"].map((m) =>
      rec(`m${m}`, { docKind: "invoice", docDate: `2025-${m}-01`, dateBasis: "stated" }),
    );
    expect(
      findLinks({ records: months, replacePassages: [], brainNames: [] }).planned,
    ).toHaveLength(0);
    // Not periodic by kind, but a big family: only replace words naming the other paper.
    const reports = months.map((m, i) => ({
      ...m,
      docKind: "report",
      firstBody: `${m.firstBody} Sürüm ${i + 1}.0`,
    }));
    expect(
      findLinks({ records: reports, replacePassages: [], brainNames: [] }).planned,
    ).toHaveLength(0);
  });
  it("same file twice (same SHA) is not a pair", () => {
    const a = rec("a", { sha256: "x", firstBody: "Sürüm 1.0 fiyat kuralları ve indirim şartları" });
    const b = rec("b", { sha256: "x", firstBody: "Sürüm 2.0 fiyat kuralları ve indirim şartları" });
    expect(findLinks({ records: [a, b], replacePassages: [], brainNames: [] }).pairs).toBe(0);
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
      brainNames: ["Örnek Foo A.Ş."],
    });
    const gone = l("a", "b", {
      oldMeta: { owner: { names: ["Örnek Foo A.Ş."], bodies: [] } },
      newMeta: { owner: { names: ["Örnek Bar Ltd."], bodies: [] } },
      brainNames: ["Örnek Foo A.Ş."],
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
