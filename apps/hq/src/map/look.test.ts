// Katmanlar and Görünüm (W4.2, B2): the choice survives a reload, an odd stored value falls back,
// and Durum, Yaş and Kaynak put each topic and each dot in its step.

import type { MapFact } from "@hq/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import { factDots } from "./bind.js";
import {
  ageStep,
  FILTERS,
  factState,
  hiddenThings,
  LAYERS,
  legendCounts,
  paint,
  saveColouring,
  savedColouring,
  savedLayers,
  saveLayers,
  sourceStep,
  stateStep,
} from "./look.js";
import { place } from "./place.js";
import { sampleMap } from "./sample.js";

const NOW = Date.parse("2026-12-10T12:00:00+03:00");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

beforeEach(() => localStorage.clear());

describe("the Map's layers and colouring", () => {
  it("start from today's drawing", () => {
    expect(savedLayers()).toEqual(LAYERS);
    expect(savedColouring()).toBe("alan");
  });

  it("are kept in this browser", () => {
    saveLayers({ names: "hepsi", ties: false, holes: false, topicsOnly: true });
    saveColouring("yas");
    expect(savedLayers()).toEqual({ names: "hepsi", ties: false, holes: false, topicsOnly: true });
    expect(savedColouring()).toBe("yas");
    saveColouring("durum");
    expect(savedColouring()).toBe("durum");
    saveColouring("kaynak");
    expect(savedColouring()).toBe("kaynak");
  });

  it("fall back field by field on an odd stored value", () => {
    localStorage.setItem(
      "hq.map.layers",
      JSON.stringify({ names: "kimse", ties: "no", holes: false }),
    );
    expect(savedLayers()).toEqual({ ...LAYERS, holes: false });
    localStorage.setItem("hq.map.layers", "{not json");
    expect(savedLayers()).toEqual(LAYERS);
    localStorage.setItem("hq.map.colouring", JSON.stringify("bakım"));
    expect(savedColouring()).toBe("alan");
  });

  it("reads an old saved Güven as Durum and Tazelik as Yaş", () => {
    localStorage.setItem("hq.map.colouring", JSON.stringify("güven"));
    expect(savedColouring()).toBe("durum");
    localStorage.setItem("hq.map.colouring", JSON.stringify("tazelik"));
    expect(savedColouring()).toBe("yas");
  });
});

describe("Yaş", () => {
  it("steps by age: up to 30 days, up to 182, older", () => {
    expect(ageStep(ago(2), NOW)).toBe(0);
    expect(ageStep(ago(30), NOW)).toBe(0);
    expect(ageStep(ago(30.01), NOW)).toBe(1);
    expect(ageStep(ago(182), NOW)).toBe(1);
    expect(ageStep(ago(182.01), NOW)).toBe(2);
    expect(ageStep("2025-01-01T10:00:00+03:00", NOW)).toBe(2);
  });

  it("gives a missing or odd date its own step", () => {
    expect(ageStep(null, NOW)).toBe(3);
    expect(ageStep("dün", NOW)).toBe(3);
  });
});

describe("Durum", () => {
  it("a topic is Denetlendi from half checked, else AI yazdı", () => {
    expect(stateStep(10, 10)).toBe(1);
    expect(stateStep(5, 10)).toBe(1);
    expect(stateStep(4, 10)).toBe(2);
    expect(stateStep(0, 10)).toBe(2);
  });

  it("gives a topic with no count, or no facts, Sayı yok", () => {
    expect(stateStep(undefined, 10)).toBe(5);
    expect(stateStep(0, 0)).toBe(5);
  });

  it("a fact's dot: Onaylı, Denetlendi, AI yazdı, Size soruluyor, and Çelişkide over all", () => {
    expect(factState({ trust: "confirmed", flags: [] })).toBe(0);
    expect(factState({ trust: "checked", flags: [] })).toBe(1);
    expect(factState({ trust: "draft", flags: [] })).toBe(2);
    expect(factState({ trust: "draft", flags: ["waiting"] })).toBe(3);
    expect(factState({ trust: "confirmed", flags: ["waiting", "clash"] })).toBe(4);
    expect(factState({ trust: "checked", flags: ["old"] })).toBe(1);
  });
});

describe("Kaynak", () => {
  const f = (kind: string | null, flags: MapFact["flags"] = []) => ({
    source: kind ? { kind, origin: "x" } : null,
    flags,
  });
  it("a file is Şirket belgesi, the web Açık web, a meeting or a note Toplantı notu", () => {
    expect(sourceStep(f("file"))).toBe(0);
    expect(sourceStep(f("web"))).toBe(1);
    expect(sourceStep(f("meeting"))).toBe(2);
    expect(sourceStep(f("note"))).toBe(2);
  });

  it("a hand-written fact is Elle; anything else Diğer", () => {
    expect(sourceStep(f(null, ["hand"]))).toBe(3);
    expect(sourceStep(f("registry"))).toBe(4);
    expect(sourceStep(f(null))).toBe(4);
  });
});

describe("the paint of a view", () => {
  const placed = place(sampleMap);
  const byId = new Map(sampleMap.things.map((t) => [t.id, t]));
  const ti = placed.things.findIndex((t) => t.rest === 0);
  const dots = factDots(placed, ti);
  const fact = (
    trust: MapFact["trust"],
    source: MapFact["source"],
    flags: MapFact["flags"] = [],
    learned = ago(3),
  ): MapFact => ({
    id: "00000000-0000-4000-8000-000000000001",
    kind: "fact",
    trust,
    source,
    learned_at: learned,
    flags,
  });

  it("is none for Alan", () => {
    expect(paint("alan", placed, byId, new Map(), NOW)).toBeNull();
  });

  it("Durum: topics by their share checked, never a grey scale", () => {
    const p = paint("durum", placed, byId, new Map(), NOW);
    const used = new Set(p?.thing.map((i) => p.tokens[i]));
    expect(used.size).toBeGreaterThanOrEqual(2);
    expect(p?.tokens.slice(0, 5)).toEqual([
      "--nw-data-5",
      "--nw-data-1",
      "--nw-data-3",
      "--nw-yellow",
      "--nw-risk",
    ]);
  });

  it("Durum: a dot of the selected topic takes its own fact's state", () => {
    const facts = new Map([
      [dots[0] as number, fact("confirmed", null)],
      [dots[1] as number, fact("draft", null, ["waiting"])],
      [dots[2] as number, fact("checked", null, ["clash", "waiting"])],
    ]);
    const p = paint("durum", placed, byId, facts, NOW, [dots[3] as number]);
    const tok = (d: number) => p?.tokens[p.dot.get(d) as number];
    expect(tok(dots[0] as number)).toBe("--nw-data-5");
    expect(tok(dots[1] as number)).toBe("--nw-yellow");
    expect(tok(dots[2] as number)).toBe("--nw-risk");
    expect(tok(dots[3] as number)).toBe("--nw-grey-4");
  });

  it("Yaş: a topic by its newest fact, a dot by its own date", () => {
    const facts = new Map([
      [dots[0] as number, fact("draft", null, [], ago(5))],
      [dots[1] as number, fact("draft", null, [], ago(100))],
      [dots[2] as number, fact("draft", null, [], ago(400))],
    ]);
    const p = paint("yas", placed, byId, facts, NOW);
    expect(p?.tokens[p.dot.get(dots[0] as number) as number]).toBe("--nw-data-5");
    expect(p?.tokens[p.dot.get(dots[1] as number) as number]).toBe("--nw-data-1");
    expect(p?.tokens[p.dot.get(dots[2] as number) as number]).toBe("--nw-data-2");
    const thing = (latest: string | null) =>
      paint(
        "yas",
        placed,
        new Map(sampleMap.things.map((t) => [t.id, { ...t, latest_at: latest }])),
        new Map(),
        NOW,
      );
    expect(new Set(thing(ago(1))?.thing)).toEqual(new Set([0]));
    expect(new Set(thing(ago(90))?.thing)).toEqual(new Set([1]));
    expect(new Set(thing(ago(300))?.thing)).toEqual(new Set([2]));
    expect(new Set(thing(null)?.thing)).toEqual(new Set([3]));
  });

  it("Kaynak at rest is the quiet grey for every topic", () => {
    const p = paint("kaynak", placed, byId, new Map(), NOW);
    expect(new Set(p?.thing.map((i) => p.tokens[i]))).toEqual(new Set(["--nw-grey-4"]));
  });

  it("Kaynak: a fact with no source and no hand is hollow, so colour is never the only sign", () => {
    const facts = new Map([
      [dots[0] as number, fact("draft", null)],
      [dots[1] as number, fact("draft", { kind: "file", origin: "upload" })],
      [dots[2] as number, fact("draft", null, ["hand"])],
    ]);
    const p = paint("kaynak", placed, byId, facts, NOW);
    expect(p?.hollow.has(dots[0] as number)).toBe(true);
    expect(p?.hollow.has(dots[1] as number)).toBe(false);
    expect(p?.hollow.has(dots[2] as number)).toBe(false);
    expect(p?.tokens[p.dot.get(dots[1] as number) as number]).toBe("--nw-data-1");
    expect(p?.tokens[p.dot.get(dots[2] as number) as number]).toBe("--nw-paper");
  });
});

describe("YALNIZ GÖSTER: 6 aydan eski", () => {
  const placed = place(sampleMap);
  const things = new Map(
    sampleMap.things.map((t, i) => [t.id, { latest_at: i % 2 ? ago(300) : ago(10) }]),
  );

  it("takes away every topic that is not older than six months", () => {
    const gone = hiddenThings({ old: true }, placed, things, NOW);
    placed.things.forEach((t, i) => {
      const old = ageStep(things.get(t.id)?.latest_at, NOW) === 2;
      expect(gone.has(i)).toBe(!old);
    });
    expect(gone.size).toBeGreaterThan(0);
    expect(gone.size).toBeLessThan(placed.things.length);
  });

  it("takes nothing away when off, and a topic with no date is not old", () => {
    expect(hiddenThings(FILTERS, placed, things, NOW).size).toBe(0);
    const none = new Map(sampleMap.things.map((t) => [t.id, { latest_at: null }]));
    expect(hiddenThings({ old: true }, placed, none, NOW).size).toBe(placed.things.length);
  });
});

describe("the legend's counts", () => {
  const placed = place(sampleMap);
  const byId = new Map(sampleMap.things.map((t) => [t.id, t]));

  it("counts a topic each at rest, a rest ball for the topics it holds", () => {
    const p = paint("durum", placed, byId, new Map(), NOW);
    if (!p) throw new Error("no paint");
    const counts = legendCounts(p, placed, -1, []);
    const total = counts.reduce((n, c) => n + c.n, 0);
    expect(total).toBe(placed.things.reduce((n, t) => n + (t.rest > 0 ? t.rest : 1), 0));
    expect(counts.every((c) => c.n > 0)).toBe(true);
    expect(counts.map((c) => c.step)).toEqual([...counts.map((c) => c.step)].sort((a, b) => a - b));
  });

  it("leaves out what a filter took away", () => {
    const p = paint("durum", placed, byId, new Map(), NOW);
    if (!p) throw new Error("no paint");
    const all = legendCounts(p, placed, -1, []);
    const some = legendCounts(p, placed, -1, [], new Set([0]));
    expect(some.reduce((n, c) => n + c.n, 0)).toBe(all.reduce((n, c) => n + c.n, 0) - 1);
  });

  it("counts the dots of a chosen topic once its facts are read", () => {
    const ti = placed.things.findIndex((t) => t.rest === 0);
    const dots = factDots(placed, ti);
    const mk = (trust: MapFact["trust"]): MapFact => ({
      id: "00000000-0000-4000-8000-000000000001",
      kind: "fact",
      trust,
      source: null,
      learned_at: ago(3),
      flags: [],
    });
    const facts = new Map(dots.map((d, i) => [d, mk(i % 2 ? "draft" : "confirmed")]));
    const p = paint("durum", placed, byId, facts, NOW);
    if (!p) throw new Error("no paint");
    const counts = legendCounts(p, placed, ti, dots);
    expect(counts.reduce((n, c) => n + c.n, 0)).toBe(dots.length);
    expect(counts.map((c) => c.step).sort()).toEqual(dots.length > 1 ? [0, 2] : [0]);
  });
});
