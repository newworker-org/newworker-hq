// Reports build R3: the pure parts of the gather (src/data/report-gather.ts). No database. The reads are in
// test/db/report-gather.test.ts.

import { describe, expect, it } from "vitest";
import {
  checkScope,
  GatherRefused,
  partsOf,
  sourceKind,
  sourcesOf,
  thingsOf,
} from "../src/data/report-gather.js";
import { loadReportTopics } from "../src/work/report-topics.js";

const topics = new Map(loadReportTopics().map((t) => [t.key, t]));
const topic = (key: string) => {
  const t = topics.get(key);
  if (!t) throw new Error(`no topic ${key}`);
  return t;
};
const ID = "6f1c2a52-0000-4000-8000-000000000001";

describe("what a topic reads", () => {
  it("reads only the parts its blocks need", () => {
    expect(partsOf(topic("pazar"), "brain")).toEqual(["counts", "sources", "things", "quotes"]);
    expect(partsOf(topic("ag"), "brain")).toEqual(["counts", "sources", "things", "links"]);
    expect(partsOf(topic("pazar"), "brain")).not.toContain("links");
    expect(partsOf(topic("kimlik"), "brain")).toContain("events");
    // its figures row reads the things for their numbers; it has no links, quote or people
    expect(partsOf(topic("para-ve-kurallar"), "brain")).toEqual([
      "counts",
      "sources",
      "events",
      "things",
    ]);
  });
  it("reads people for the whole Brain and for the people topic, never for another area", () => {
    expect(partsOf(topic("sirket-ozeti"), "brain")).toContain("people");
    expect(partsOf(topic("insanlar"), "brain")).toContain("people");
    expect(partsOf(topic("operasyon"), "brain")).not.toContain("people");
  });
  it("reads a drop's counts for the upload report only", () => {
    expect(partsOf(topic("yukleme"), "batch")).toContain("batch");
    expect(partsOf(topic("yukleme"), "batch")).not.toContain("people");
    expect(partsOf(topic("sirket-ozeti"), "brain")).not.toContain("batch");
  });
});

describe("the scope check", () => {
  it("takes an area topic as the whole Brain", () => {
    expect(() =>
      checkScope(topic("pazar"), { topic: topic("pazar"), scope: "brain", key: "" }),
    ).not.toThrow();
  });
  it("refuses a scope the topic does not serve, a bad key and a guest edition of what is ours", () => {
    const at =
      (topicKey: string, scope: "brain" | "group" | "thing" | "batch", key: string, room = false) =>
      () =>
        checkScope(topic(topicKey), { topic: topic(topicKey), scope, key, room });
    expect(at("pazar", "thing", ID)).toThrow(GatherRefused);
    expect(at("yukleme", "brain", "")).toThrow(GatherRefused);
    expect(at("sirket-ozeti", "brain", "x")).toThrow(GatherRefused);
    expect(at("grup-ya-da-sey", "thing", "not-a-uuid")).toThrow(GatherRefused);
    expect(at("grup-ya-da-sey", "group", "")).toThrow(GatherRefused);
    expect(at("grup-ya-da-sey", "group", "orn_tur")).not.toThrow();
    expect(at("grup-ya-da-sey", "thing", ID, true)).toThrow(GatherRefused);
    expect(at("bizim-gorusumuz", "brain", "", true)).toThrow(GatherRefused);
    expect(at("sirket-ozeti", "brain", "", true)).not.toThrow();
    expect(at("yukleme", "batch", ID)).not.toThrow();
  });
});

describe("the sheet foot's kinds", () => {
  it("joins the record kinds into site, haber, kayıt and dosya, in the foot's order", () => {
    expect(sourceKind("web")).toBe("site");
    expect(sourceKind("notice")).toBe("haber");
    expect(sourceKind("registry")).toBe("kayıt");
    expect(["file", "note", "meeting", "own"].map(sourceKind)).toEqual(Array(4).fill("dosya"));
    expect(
      sourcesOf([
        { kind: "note", n: 2 },
        { kind: "file", n: 3 },
        { kind: "web", n: 4 },
        { kind: "notice", n: 0 },
      ]),
    ).toEqual([
      { kind: "site", count: 4 },
      { kind: "dosya", count: 5 },
    ]);
  });
});

describe("things and numbers", () => {
  it("groups the rows of a thing and keeps their order", () => {
    const row = (tid: string, id: string, body: string) => ({
      tid,
      name: `Örnek ${tid}`,
      kind: "org",
      type_key: null,
      n: 3,
      id,
      body,
      sensitivity: 2,
    });
    const things = thingsOf([
      row("t1", "f1", "Örnek ciro 2.500 TL, yüzde 2,5 büyüdü."),
      row("t1", "f2", "Örnek bilgi."),
      row("t2", "f3", "12.03.2026 tarihinde açıldı."),
    ]);
    expect(things.map((t) => [t.id, t.claims])).toEqual([
      ["t1", ["f1", "f2"]],
      ["t2", ["f3"]],
    ]);
  });
});
