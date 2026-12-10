// Katmanlar and Görünüm (W4.2): the choice survives a reload, an odd stored value falls back,
// and Tazelik puts each topic's newest fact in its step.

import type { MapFact } from "@hq/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import { factDots } from "./bind.js";
import {
  freshness,
  LAYERS,
  paint,
  saveColouring,
  savedColouring,
  savedLayers,
  saveLayers,
  sourceStep,
  trustStep,
} from "./look.js";
import { place } from "./place.js";
import { sampleMap } from "./sample.js";

const NOW = Date.parse("2026-12-10T12:00:00+03:00");

beforeEach(() => localStorage.clear());

describe("the Map's layers and colouring", () => {
  it("start from today's drawing", () => {
    expect(savedLayers()).toEqual(LAYERS);
    expect(savedColouring()).toBe("alan");
  });

  it("are kept in this browser", () => {
    saveLayers({ names: "hepsi", ties: false, holes: false, topicsOnly: true });
    saveColouring("tazelik");
    expect(savedLayers()).toEqual({ names: "hepsi", ties: false, holes: false, topicsOnly: true });
    expect(savedColouring()).toBe("tazelik");
    saveColouring("güven");
    expect(savedColouring()).toBe("güven");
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
});

describe("Tazelik", () => {
  it("steps by the age of the topic's newest fact", () => {
    expect(freshness("2026-12-08T10:00:00+03:00", NOW)).toBe(0);
    expect(freshness("2026-11-20T10:00:00+03:00", NOW)).toBe(1);
    expect(freshness("2026-08-01T10:00:00+03:00", NOW)).toBe(2);
    expect(freshness("2025-01-01T10:00:00+03:00", NOW)).toBe(3);
  });

  it("holds its edges: 7, 30 and 182 days still fall in the newer step", () => {
    const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
    expect(freshness(ago(7), NOW)).toBe(0);
    expect(freshness(ago(7.01), NOW)).toBe(1);
    expect(freshness(ago(30), NOW)).toBe(1);
    expect(freshness(ago(30.01), NOW)).toBe(2);
    expect(freshness(ago(182), NOW)).toBe(2);
    expect(freshness(ago(182.01), NOW)).toBe(3);
  });

  it("gives a topic with no dated fact its own step", () => {
    expect(freshness(null, NOW)).toBe(4);
    expect(freshness("dün", NOW)).toBe(4);
  });
});

describe("Güven", () => {
  it("steps by the share checked: two thirds or more, a third or more, less", () => {
    expect(trustStep(10, 10)).toBe(0);
    expect(trustStep(7, 10)).toBe(0);
    expect(trustStep(4, 10)).toBe(1);
    expect(trustStep(3, 10)).toBe(2);
    expect(trustStep(0, 10)).toBe(2);
  });

  it("gives a topic with no count, or no facts, its own step", () => {
    expect(trustStep(undefined, 10)).toBe(3);
    expect(trustStep(0, 0)).toBe(3);
  });
});

describe("Kaynak", () => {
  it("gives five kinds a colour each and the rest Diğer", () => {
    expect(
      ["web", "file", "note", "meeting", "registry"].map((kind) =>
        sourceStep({ kind, origin: "crawl" }),
      ),
    ).toEqual([0, 1, 2, 3, 4]);
    expect(sourceStep({ kind: "notice", origin: "lookup" })).toBe(5);
    expect(sourceStep({ kind: "own", origin: "typed" })).toBe(5);
    expect(sourceStep(null)).toBe(5);
  });
});

describe("the paint of a view", () => {
  const placed = place(sampleMap);
  const byId = new Map(sampleMap.things.map((t) => [t.id, t]));
  const ti = placed.things.findIndex((t) => t.rest === 0);
  const dots = factDots(placed, ti);
  const fact = (trust: MapFact["trust"], source: MapFact["source"]): MapFact => ({
    id: "00000000-0000-4000-8000-000000000001",
    kind: "fact",
    trust,
    source,
    learned_at: "2026-12-09T10:00:00+03:00",
    flags: [],
  });

  it("is none for Alan", () => {
    expect(paint("alan", placed, byId, new Map(), NOW)).toBeNull();
  });

  it("Güven: a dot of the selected topic takes its own fact's trust over its topic's step", () => {
    const facts = new Map([
      [dots[0] as number, fact("confirmed", null)],
      [dots[1] as number, fact("draft", null)],
      [dots[2] as number, fact("checked", null)],
    ]);
    const p = paint("güven", placed, byId, facts, NOW);
    expect(p?.tokens[p.dot.get(dots[0] as number) as number]).toBe("--nw-paper");
    expect(p?.tokens[p.dot.get(dots[1] as number) as number]).toBe("--nw-grey-3");
    expect(p?.tokens[p.dot.get(dots[2] as number) as number]).toBe("--nw-paper");
    // The no-count step stays visible on night.
    expect(p?.tokens[3]).toBe("--nw-grey-4");
    expect(p?.hollow.size).toBe(0);
  });

  it("Kaynak: a fact with no source is hollow, so colour is never the only sign", () => {
    const facts = new Map([
      [dots[0] as number, fact("draft", null)],
      [dots[1] as number, fact("draft", { kind: "file", origin: "upload" })],
    ]);
    const p = paint("kaynak", placed, byId, facts, NOW);
    expect(p?.hollow.has(dots[0] as number)).toBe(true);
    expect(p?.hollow.has(dots[1] as number)).toBe(false);
    expect(p?.tokens[p.dot.get(dots[1] as number) as number]).toBe("--nw-data-2");
  });
});
