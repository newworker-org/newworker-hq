// Katmanlar and Görünüm (W4.2): the choice survives a reload, an odd stored value falls back,
// and Tazelik puts each topic's newest fact in its step.

import { beforeEach, describe, expect, it } from "vitest";
import {
  freshness,
  LAYERS,
  saveColouring,
  savedColouring,
  savedLayers,
  saveLayers,
} from "./look.js";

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
  });

  it("fall back field by field on an odd stored value", () => {
    localStorage.setItem(
      "hq.map.layers",
      JSON.stringify({ names: "kimse", ties: "no", holes: false }),
    );
    expect(savedLayers()).toEqual({ ...LAYERS, holes: false });
    localStorage.setItem("hq.map.layers", "{not json");
    expect(savedLayers()).toEqual(LAYERS);
    localStorage.setItem("hq.map.colouring", JSON.stringify("güven"));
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
