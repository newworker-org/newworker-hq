// The sums behind the settings: what a change does, what counts as one, and what must be right before it is sent.

import { workPatch } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import {
  applied,
  askedCount,
  change,
  changesIn,
  isLine,
  isRead,
  isShut,
  pointsOf,
  problemOf,
  readList,
  shared,
  without,
} from "./patch.js";
import { settings } from "./sample.js";

const place = (key: string, s = settings) => s.places.find((one) => one.key === key) as never;

describe("a change", () => {
  it("lies over the settings and leaves the settings as they were", () => {
    const before = JSON.stringify(settings);
    const now = applied(settings, {
      depth: "deep",
      services: { film: false },
      ownQuestions: [{ key: "own_1", ask: "Yurt dışına satıyor mu?" }],
      gates: { yeterlik: { onFail: "ask", approver: "manager", checks: { oran: 90 } } },
      limits: { runUsd: 9 },
    });
    expect(askedCount(settings)).toBe(2);
    expect(askedCount(now)).toBe(4);
    expect(now.services.map((one) => one.on)).toEqual([false, true]);
    expect(now.gates[1]).toMatchObject({ onPass: "continue", onFail: "ask", approver: "manager" });
    expect(now.gates[1]?.checks[0]?.min).toBe(90);
    expect(now.limits).toEqual({ ...settings.limits, runUsd: 9 });
    expect(JSON.stringify(settings)).toBe(before);
  });

  it("that is put back is no change, and one gate keeps its other changes", () => {
    let patch = change(settings, {}, { places: { dergi: false } });
    patch = change(settings, patch, { gates: { yeterlik: { checks: { oran: 90 } } } });
    patch = change(settings, patch, { gates: { yeterlik: { onFail: "stop" } } });
    expect(patch).toEqual({
      places: { dergi: false },
      gates: { yeterlik: { onFail: "stop", checks: { oran: 90 } } },
    });
    expect(workPatch.safeParse(patch).success).toBe(true);
    patch = change(settings, patch, { places: { dergi: true } });
    patch = change(settings, patch, { gates: { yeterlik: { onFail: "repair" } } });
    patch = change(settings, patch, { gates: { yeterlik: { checks: { oran: 80 } } } });
    expect(patch).toEqual({});
  });

  it("is counted by section and taken back by section", () => {
    const patch = change(settings, change(settings, {}, { line: 70, points: { olay: 30 } }), {
      questions: { buyume: false },
      depth: "deep",
      never: [],
    });
    expect(changesIn(patch)).toBe(5);
    expect(changesIn(patch, "puanlama")).toBe(2);
    expect(changesIn(patch, "sorular")).toBe(2);
    expect(changesIn(patch, "kurallar")).toBe(1);
    expect(without(patch, "sorular")).toEqual({ line: 70, points: { olay: 30 }, never: [] });
  });
});

describe("the line and the points", () => {
  it("moves the gate that measures against the line, so the two never say two numbers", () => {
    const now = applied(settings, { line: 72 });
    const check = now.gates[2]?.checks[0];
    expect(check?.min).toBe(72);
    expect(check && isLine(check, now)).toBe(true);
    expect(now.gates[1]?.checks[0]?.min).toBe(80);
  });

  it("changes the part, the half and the levels with the full points", () => {
    const [part] = applied(settings, { points: { olay: 30 } }).score.parts;
    expect(part?.points).toBe(50);
    expect(part?.signals[0]).toMatchObject({ points: 30, half: 15 });
    expect(part?.signals[0]?.levels.map((level) => level.points)).toEqual([30, 15, 0]);
  });

  it("must be 100 together, and what is left can be shared among the untouched ones", () => {
    const patch = { points: { olay: 50 } };
    const now = applied(settings, patch);
    expect(pointsOf(now)).toBe(110);
    expect(problemOf(now)).toEqual({
      section: "puanlama",
      line: "Puanların toplamı 110. Toplam 100 olmalı.",
    });
    const rest = shared(settings, patch);
    expect(rest).toEqual({ fark: 17, kisi: 33 });
    const next = change(settings, patch, { points: rest ?? {} });
    expect(pointsOf(applied(settings, next))).toBe(100);
    expect(problemOf(applied(settings, next))).toBeNull();
    expect(shared(settings, { points: { olay: 90, fark: 20 } })).toBeNull();
  });
});

describe("what cannot be", () => {
  it("is a place that lets no program in, or that its terms close; one that is only off can be opened", () => {
    expect(isShut(place("olcum"))).toBe(true);
    expect(isShut(place("kapali"))).toBe(true);
    expect(isShut(place("eski"))).toBe(false);
    expect(isRead(place("olcum"))).toBe(false);
    expect(isRead(place("eski", applied(settings, { places: { eski: true } })))).toBe(true);
  });

  it("is a team without a service, a run without money or above its month", () => {
    const of = (patch: Parameters<typeof applied>[1]) =>
      problemOf(applied(settings, patch))?.section;
    expect(of({})).toBeUndefined();
    expect(of({ services: { film: false, yazi: false } })).toBe("hizmetler");
    expect(of({ limits: { runUsd: 0 } })).toBe("sinirlar");
    expect(of({ limits: { runUsd: 200 } })).toBe("sinirlar");
    expect(of({ limits: { runUsd: 200, monthUsd: null } })).toBeUndefined();
  });
});

describe("a pasted list", () => {
  it("is read a company a line, in any order of name and address, each once", () => {
    expect(
      readList(
        "Örnek Kahve, ornek-kahve.example\nhttps://ornek-otel.example\tÖrnek Otel\n\nÖrnek Bal ornek-bal.example\nÖrnek Süt\nörnek süt\nornek-un.example",
      ),
    ).toEqual([
      { name: "Örnek Kahve", address: "ornek-kahve.example" },
      { name: "Örnek Otel", address: "https://ornek-otel.example" },
      { name: "Örnek Bal", address: "ornek-bal.example" },
      { name: "Örnek Süt", address: null },
      { name: "ornek-un.example", address: "ornek-un.example" },
    ]);
  });
});
